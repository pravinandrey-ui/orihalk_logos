/**
 * IPC экспериментального Qwen-канала.
 *
 * `run` отвечает сразу `{ ok, requestId }`, а ответ приходит событиями
 * `orihalk:qwen:event`. Открыть канал может только главное окно; отмена
 * принимается только от того же webContents.
 */
import { ipcMain, type BrowserWindow, type WebContents } from 'electron';
import { runQwenPrompt, type QwenRunEvent } from './qwenRunner';

interface ActiveRun {
  sender: WebContents;
  controller: AbortController;
}

const active = new Map<string, ActiveRun>();
let registered = false;

export interface QwenRunResult {
  ok: boolean;
  requestId?: string;
  reason?: string;
}

export function registerQwenIpc(getMainWindow: () => BrowserWindow | null): void {
  if (registered) return;
  registered = true;

  ipcMain.handle('orihalk:qwen:run', (event, prompt: unknown, requestId: unknown): QwenRunResult => {
    const main = getMainWindow();
    if (!main || event.sender !== main.webContents) {
      return { ok: false, reason: 'Автоматический Qwen доступен только из окна приложения.' };
    }
    if (typeof prompt !== 'string' || !prompt.trim()) {
      return { ok: false, reason: 'Промпт пуст.' };
    }
    if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 100) {
      return { ok: false, reason: 'Не удалось создать запрос к Qwen.' };
    }
    if (active.has(requestId)) {
      return { ok: false, reason: 'Запрос к Qwen уже выполняется.' };
    }

    const controller = new AbortController();
    const sender = event.sender;
    active.set(requestId, { sender, controller });

    const emit = (payload: QwenRunEvent) => {
      if (sender.isDestroyed()) return;
      sender.send('orihalk:qwen:event', payload);
    };

    const onDestroyed = () => controller.abort();
    sender.once('destroyed', onDestroyed);
    void runQwenPrompt({
      requestId,
      prompt,
      parent: main,
      signal: controller.signal,
      emit,
    }).finally(() => {
      active.delete(requestId);
      sender.off('destroyed', onDestroyed);
    });

    return { ok: true, requestId };
  });

  ipcMain.on('orihalk:qwen:cancel', (event, requestId: unknown) => {
    if (typeof requestId !== 'string') return;
    const run = active.get(requestId);
    if (run && run.sender.id === event.sender.id) run.controller.abort();
  });
}

/** Отменить все Qwen-запросы (выход из приложения). */
export function abortAllQwenRuns(): void {
  for (const run of active.values()) run.controller.abort();
  active.clear();
}
