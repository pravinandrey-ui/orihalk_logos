/**
 * Экспериментальный канал Qwen: отправка промпта в уже открытый чат Qwen.
 *
 * Почему не DOM-парсинг ответа: Qwen рендерит сообщения React-ом, а классы
 * меняются между сборками. Надёжнее перехватить поток `/chat/completions`,
 * который страница получает сама: авторизация, chat_id и анти-бот остаются
 * штатными, а мы читаем только SSE.
 *
 * Канал не является основным: он доступен по кнопке, требует ручного входа в
 * Qwen и умеет деградировать в ручной режим при капче или смене API.
 */
import type { BrowserWindow, WebContents } from 'electron';
import { focusChatView, getChatView, openChatView } from './chatWindows';
import { logLine } from './log';
import { parseQwenSseBuffer } from './qwenProtocol';

export type QwenRunEvent =
  | { requestId: string; type: 'chunk'; text: string }
  | { requestId: string; type: 'done' }
  | { requestId: string; type: 'error'; message: string };

export interface QwenRunOptions {
  requestId: string;
  prompt: string;
  parent: BrowserWindow;
  signal: AbortSignal;
  emit: (event: QwenRunEvent) => void;
}

const POLL_MS = 400;
const READY_TIMEOUT_MS = 30_000;
const START_TIMEOUT_MS = 20_000;
const IDLE_TIMEOUT_MS = 3 * 60_000;
const TOTAL_TIMEOUT_MS = 15 * 60_000;

const INSTALL_SCRIPT = `(() => {
  if (window.__orihalkQwenInstalled) return true;
  const originalFetch = window.fetch;
  if (typeof originalFetch !== 'function') return false;
  const state = window.__orihalkQwen = {
    raw: '',
    done: false,
    error: null,
    started: false,
  };
  window.__orihalkQwenInstalled = true;
  window.fetch = function (...args) {
    return originalFetch.apply(this, args).then((response) => {
      try {
        const method = String((args[1] && args[1].method) || 'GET').toUpperCase();
        const url = String(response.url || '');
        if (method === 'POST' && url.includes('/chat/completions') && !url.includes('/stop')) {
          state.started = true;
          const clone = response.clone();
          if (!clone.body) {
            clone.text()
              .then(text => { state.raw += text; state.done = true; })
              .catch(error => { state.error = String(error); state.done = true; });
          } else {
            const reader = clone.body.getReader();
            const decoder = new TextDecoder();
            (async () => {
              try {
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  state.raw += decoder.decode(value, { stream: true });
                }
                state.raw += decoder.decode();
              } catch (error) {
                state.error = String(error);
              } finally {
                state.done = true;
              }
            })();
          }
        }
      } catch (error) {
        // Не наш поток: не мешаем странице.
      }
      return response;
    });
  };
  return true;
})()`;

const STATE_SCRIPT = `(() => {
  const state = window.__orihalkQwen;
  if (!state) return null;
  return {
    raw: typeof state.raw === 'string' ? state.raw : '',
    done: !!state.done,
    error: typeof state.error === 'string' ? state.error : null,
    started: !!state.started,
  };
})()`;

const RESET_SCRIPT = `(() => {
  const state = window.__orihalkQwen;
  if (!state) return false;
  state.raw = '';
  state.done = false;
  state.error = null;
  state.started = false;
  return true;
})()`;

const DETECT_SCRIPT = `(async () => {
  const visible = (element) => !!(element && (element.offsetWidth || element.offsetHeight || element.getClientRects().length));
  const captchaNode = [...document.querySelectorAll('[class*="baxia"], iframe[src*="baxia"], #baxia-captcha')].some(visible);
  const captcha = captchaNode
    || /Подтвердите, что вы человек|verify you are human/i.test(document.body ? document.body.innerText : '');
  try {
    const response = await fetch('/api/v2/auths/', { credentials: 'include', headers: { Accept: 'application/json' } });
    const payload = await response.json();
    if (payload && payload.success === true) return { login: false, captcha };
    const code = payload && payload.data && payload.data.code;
    if (code === 'Unauthorized' || code === '401') return { login: true, captcha };
  } catch (error) {
    // Если проверка авторизации недоступна, решаем по интерфейсу.
  }
  const text = document.body ? document.body.innerText : '';
  const loginButton = [...document.querySelectorAll('button')].some(button =>
    visible(button) && /^(Войти|Sign in|登录)$/i.test((button.textContent || '').trim())
  );
  const loginModal = /Войдите, чтобы открыть доступ|Sign in to unlock/i.test(text);
  return { login: loginButton || loginModal, captcha };
})()`;

const CANCEL_SCRIPT = `(() => {
  const state = window.__orihalkQwen;
  if (state) state.done = true;
  const stop = document.querySelector('button.stop-button');
  if (stop) stop.click();
  return true;
})()`;

function fillScript(prompt: string): string {
  return `(() => {
    const textarea = document.querySelector('textarea.message-input-textarea') || document.querySelector('textarea');
    if (!textarea) return { ok: false, reason: 'Поле ввода Qwen не найдено. Откройте новый чат Qwen и повторите.' };
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
    if (!setter) return { ok: false, reason: 'Не удалось записать промпт в Qwen.' };
    setter.call(textarea, ${JSON.stringify(prompt)});
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));
    textarea.focus();
    return { ok: true };
  })()`;
}

const CLICK_SCRIPT = `(async () => {
  const findSend = () => {
    const byClass = document.querySelector('button.send-button');
    if (byClass) return byClass;
    return [...document.querySelectorAll('button')].find(button =>
      /^(Отправить|Send|发送)$/i.test((button.getAttribute('aria-label') || '').trim())
    );
  };
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const button = findSend();
    if (button && !button.disabled) {
      button.click();
      return { ok: true };
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return { ok: false, reason: 'Кнопка отправки Qwen не появилась. Проверьте, что вы вошли в Qwen.' };
})()`;

interface QwenDomState {
  login: boolean;
  captcha: boolean;
}

interface QwenStateSnapshot {
  raw: string;
  done: boolean;
  error: string | null;
  started: boolean;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function waitForReady(contents: WebContents, signal: AbortSignal): Promise<void> {
  if (!contents.isLoading()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Qwen не загрузился за 30 секунд.'));
    }, READY_TIMEOUT_MS);
    const done = () => {
      cleanup();
      resolve();
    };
    const fail = (_event: unknown, _code: number, description: string) => {
      cleanup();
      reject(new Error(`Qwen не загрузился: ${description}`));
    };
    const aborted = () => {
      cleanup();
      reject(new Error('aborted'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      contents.off('did-finish-load', done);
      contents.off('did-fail-load', fail);
      signal.removeEventListener('abort', aborted);
    };
    contents.once('did-finish-load', done);
    contents.once('did-fail-load', fail);
    signal.addEventListener('abort', aborted, { once: true });
  });
}

async function detectDom(contents: WebContents): Promise<QwenDomState> {
  try {
    return (await contents.executeJavaScript(DETECT_SCRIPT)) as QwenDomState;
  } catch {
    return { login: false, captcha: false };
  }
}

/** Отправить промпт в Qwen и транслировать ответ событиями. */
export async function runQwenPrompt(options: QwenRunOptions): Promise<void> {
  const { requestId, prompt, parent, signal, emit } = options;
  const fail = (message: string) => {
    logLine(`qwen: error ${requestId}: ${message}`);
    emit({ requestId, type: 'error', message });
  };
  logLine(`qwen: start ${requestId} chars=${prompt.length}`);

  const opened = openChatView('qwen', parent);
  if (!opened.ok) {
    fail(opened.reason ?? 'Не удалось открыть Qwen.');
    return;
  }
  focusChatView('qwen');
  const contents = getChatView('qwen');
  if (!contents) {
    fail('Окно Qwen не открылось. Попробуйте ещё раз.');
    return;
  }

  try {
    await waitForReady(contents, signal);
    const before = await detectDom(contents);
    logLine(`qwen: auth ${requestId} login=${before.login} captcha=${before.captcha}`);
    if (before.captcha) {
      fail('Qwen просит подтверждение (капчу). Пройдите его в окне Qwen и повторите.');
      return;
    }
    if (before.login) {
      fail('Войдите в Qwen в открытом окне приложения и нажмите кнопку ещё раз.');
      return;
    }

    const installed = await contents.executeJavaScript(INSTALL_SCRIPT);
    if (!installed) {
      fail('Не удалось подключиться к потоку ответа Qwen. Откройте Qwen вручную.');
      return;
    }
    const reset = await contents.executeJavaScript(RESET_SCRIPT);
    if (!reset) {
      fail('Не удалось подготовить Qwen к отправке. Перезагрузите окно Qwen.');
      return;
    }

    const filled = (await contents.executeJavaScript(fillScript(prompt))) as {
      ok: boolean;
      reason?: string;
    };
    if (!filled.ok) {
      fail(filled.reason ?? 'Не удалось вставить промпт в Qwen.');
      return;
    }
    logLine(`qwen: filled ${requestId}`);

    // React обновляет кнопку отправки после input; скрипт сам ждёт её появления.
    const clicked = (await contents.executeJavaScript(CLICK_SCRIPT)) as {
      ok: boolean;
      reason?: string;
    };
    if (!clicked.ok) {
      fail(clicked.reason ?? 'Не удалось отправить промпт в Qwen.');
      return;
    }
    logLine(`qwen: clicked ${requestId}`);

    const startedAt = Date.now();
    let lastActivity = startedAt;
    let consumed = 0;
    let pending = '';
    let gotText = false;

    while (!signal.aborted) {
      await sleep(POLL_MS, signal);
      const snapshot = (await contents.executeJavaScript(STATE_SCRIPT)) as QwenStateSnapshot | null;
      if (!snapshot) {
        fail('Qwen потерял соединение. Перезагрузите окно чата.');
        return;
      }
      if (snapshot.error) {
        fail(`Qwen вернул ошибку: ${snapshot.error}`);
        return;
      }

      if (snapshot.raw.length > consumed) {
        lastActivity = Date.now();
        pending += snapshot.raw.slice(consumed);
        consumed = snapshot.raw.length;
        const parsed = parseQwenSseBuffer(pending);
        pending = parsed.rest;
        if (parsed.text) {
          if (!gotText) logLine(`qwen: first chunk ${requestId}`);
          gotText = true;
          emit({ requestId, type: 'chunk', text: parsed.text });
        }
        if (parsed.done) {
          logLine(`qwen: done ${requestId}`);
          emit({ requestId, type: 'done' });
          return;
        }
      }

      if (snapshot.done) {
        if (pending) {
          const tail = parseQwenSseBuffer(`${pending}\n\n`);
          if (tail.text) {
            gotText = true;
            emit({ requestId, type: 'chunk', text: tail.text });
          }
        }
        if (!gotText) {
          fail('Qwen вернул пустой ответ. Проверьте окно чата.');
          return;
        }
        logLine(`qwen: done ${requestId} (stream closed)`);
        emit({ requestId, type: 'done' });
        return;
      }

      if (!snapshot.started && Date.now() - startedAt > START_TIMEOUT_MS) {
        const dom = await detectDom(contents);
        if (dom.captcha) {
          fail('Qwen просит подтверждение (капчу). Пройдите его в окне Qwen и повторите.');
          return;
        }
        if (dom.login) {
          fail('Войдите в Qwen в открытом окне приложения и нажмите кнопку ещё раз.');
          return;
        }
        fail('Qwen не начал отвечать. Проверьте окно чата и повторите.');
        return;
      }

      if (Date.now() - lastActivity > IDLE_TIMEOUT_MS) {
        fail('Qwen перестал отвечать. Ответ можно получить вручную в окне чата.');
        return;
      }

      if (Date.now() - startedAt > TOTAL_TIMEOUT_MS) {
        fail('Qwen не ответил за 15 минут. Ответ можно получить вручную в окне чата.');
        return;
      }
    }

    fail('Запрос к Qwen отменён.');
  } catch (error) {
    if (signal.aborted) {
      fail('Запрос к Qwen отменён.');
      return;
    }
    fail(error instanceof Error ? error.message : 'Не удалось получить ответ Qwen.');
  } finally {
    if (signal.aborted && !contents.isDestroyed()) {
      void contents.executeJavaScript(CANCEL_SCRIPT).catch(() => undefined);
    }
  }
}
