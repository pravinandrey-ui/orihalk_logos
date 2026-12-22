// icon-allow-file: чат-иконка в шапке и в свёрнутом рейле — один и тот же смысл
import React, { useEffect, useRef, useState } from 'react';
import {
  ARROW_LEFT,
  ARROW_RIGHT,
  CLOSE,
  COPY,
  EXTERNAL_CHAT,
  REFRESH,
  SETTINGS,
  STOP,
} from '../icons/semantics';
import { Button } from '../ui/button';
import { cn } from '@/lib/utils';
import { CUSTOM_CHAT_ID, getExternalChat } from '../../data/externalChats';
import { ChatBrowserSelect } from './ChatBrowserSelect';
import { ChatAddressBar } from './ChatAddressBar';
import { useEmbeddedChatStore } from '../../stores/useEmbeddedChatStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useChatDockLayout } from '../../hooks/useChatDockLayout';
import { useChatDockSuppressed } from '../../utils/dialogPresence';
import { useOverlayPresence } from '../../utils/overlayPresence';
import { useChatBrowserSettingsStore } from '../../stores/useChatBrowserSettingsStore';
import { WORKSPACE_BOTTOM_ROW } from '../workspace/workspaceChrome';
import { getDesktopChatBridge } from '../../utils/desktopChat';
import { getErrorMessage } from '../../utils/errors';
import { showError, showSuccess } from '../../utils/toast';
import {
  CHAT_DOCK_MAX_WIDTH,
  CHAT_DOCK_MIN_WIDTH,
  clampChatDockWidth,
} from '../../utils/chatOpenMode';
import type { DesktopChatAction, DesktopChatState } from '../../types/desktop';

/**
 * Встроенный чат как колонка раскладки: React рисует шапку, main ставит
 * `WebContentsView` точно в плейсхолдер под ней. На узком окне — полноэкранная
 * панель внутри приложения, не отдельное окно ОС.
 */
export const EmbeddedChatPanel: React.FC = () => {
  const chatId = useEmbeddedChatStore(state => state.chatId);
  const prompt = useEmbeddedChatStore(state => state.prompt);
  const expanded = useEmbeddedChatStore(state => state.expanded);
  const close = useEmbeddedChatStore(state => state.close);
  const expand = useEmbeddedChatStore(state => state.expand);
  const openChat = useEmbeddedChatStore(state => state.open);
  const openCustomChat = useEmbeddedChatStore(state => state.openCustom);
  const customUrl = useEmbeddedChatStore(state => state.customUrl);
  const widthSetting = useSettingsStore(state => state.chatDockWidth);
  const setWidthSetting = useSettingsStore(state => state.setChatDockWidth);
  const { docked } = useChatDockLayout();
  // Скрываем нативный чат под любым модалом (включая палитру), кроме тех, что
  // явно помечены `keepChatDock`: пикер чата живёт поверх панели.
  const suppressed = useChatDockSuppressed();
  // Меню/селект поверх панели: native view прячем, но React-панель оставляем —
  // иначе триггер размонтируется вместе с открытым меню.
  const overlayOpen = useOverlayPresence();

  const [chatState, setChatState] = useState<DesktopChatState | null>(null);
  const [draftUrl, setDraftUrl] = useState<string | null>(null);
  const [width, setWidth] = useState(widthSetting);
  const [viewportWidth, setViewportWidth] = useState(
    () => (typeof window === 'undefined' ? 1920 : window.innerWidth)
  );
  const bodyRef = useRef<HTMLDivElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const isCustom = chatId === CUSTOM_CHAT_ID;
  const draftMode = draftUrl !== null;
  // chat-state от предыдущего чата может дойти уже после смены chatId: такой
  // пакет не должен подменять адрес и кнопки нового view.
  const activeState = chatState?.chatId === chatId ? chatState : null;
  const chat = chatId && !isCustom ? getExternalChat(chatId) : null;
  const customHost = (() => {
    const raw = activeState?.url || customUrl;
    if (!raw) return 'Свой адрес';
    try {
      return new URL(raw).hostname;
    } catch {
      return 'Свой адрес';
    }
  })();
  const chatName = isCustom ? customHost : chat?.name ?? 'Чат';
  const chatStatus =
    activeState?.status ??
    (activeState?.error ? 'error' : activeState?.loading ? 'loading' : 'loaded');
  const statusMessage =
    chatStatus === 'region-ban'
      ? 'Сервис недоступен в вашем регионе или заблокирован. Откройте его в браузере либо через прокси.'
      : chatStatus === 'login'
        ? 'Открылся экран входа. Войдите в сервис — профиль сохранится между запусками.'
        : chatStatus === 'network'
          ? 'Нет связи с сервисом. Проверьте сеть или прокси и повторите.'
          : activeState?.error
            ? `Чат не загрузился: ${activeState.error}`
            : null;

  useEffect(() => {
    setWidth(widthSetting);
  }, [widthSetting]);

  useEffect(() => {
    const update = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Оставляем редактору минимум места: на узком окне ширина чата ужимается,
  // даже если в настройке сохранена большая.
  const effectiveWidth = Math.min(
    width,
    Math.max(CHAT_DOCK_MIN_WIDTH, viewportWidth - 340)
  );

  // Черновик относится только к текущему чату: при переключении адрес снова
  // read-only (или берётся из состояния нового чата).
  useEffect(() => {
    setDraftUrl(null);
  }, [chatId]);

  useEffect(() => {
    if (draftMode) addressRef.current?.focus();
  }, [draftMode]);

  useEffect(() => {
    const bridge = getDesktopChatBridge()?.chat;
    if (!bridge || !chatId) return;
    bridge.onState(next => {
      if (next.chatId === chatId) setChatState(next);
    });
    return () => bridge.onState(null);
  }, [chatId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape сначала закрывает меню/диалог. Если сейчас открыт попап, чат
      // оставляем: иначе одно нажатие закрывало и меню, и панель.
      if (event.key !== 'Escape' || overlayOpen || suppressed) return;
      close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [close, overlayOpen, suppressed]);

  // Ширина дока для dock-aware диалогов: диалог этапа сдвигается влево.
  useEffect(() => {
    const root = document.documentElement;
    const active = Boolean(chatId && expanded && docked && !suppressed);
    root.style.setProperty('--chat-dock-width', active ? `${effectiveWidth}px` : '0px');
    return () => root.style.setProperty('--chat-dock-width', '0px');
  }, [chatId, expanded, docked, suppressed, effectiveWidth]);

  useEffect(() => {
    const element = bodyRef.current;
    const bridge = getDesktopChatBridge()?.chat;
    if (!element || !bridge || !chatId || !expanded || suppressed || overlayOpen) return;

    let frame = 0;
    let stopped = false;
    const update = () => {
      if (stopped || !bodyRef.current) return;
      const rect = bodyRef.current.getBoundingClientRect();
      bridge.setBounds(chatId, {
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
      });
    };

    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    const started = performance.now();
    const tick = () => {
      update();
      if (performance.now() - started < 800) frame = requestAnimationFrame(tick);
    };
    update();
    frame = requestAnimationFrame(tick);

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      bridge.hide(chatId);
    };
  }, [chatId, expanded, suppressed, docked, overlayOpen]);

  if (!chatId || (!chat && !isCustom) || !getDesktopChatBridge() || suppressed) return null;

  const bridge = getDesktopChatBridge()!;
  const act = (action: DesktopChatAction) => bridge.chat.action(chatId, action);

  const copyPrompt = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      showSuccess('Промпт скопирован — вставьте его в чат');
    } catch (error) {
      showError(getErrorMessage(error) || 'Не удалось скопировать промпт');
    }
  };

  const commitWidth = (next: number) => {
    const clamped = clampChatDockWidth(next);
    setWidth(clamped);
    setWidthSetting(clamped);
    return clamped;
  };

  const onSplitterPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { startX: event.clientX, startWidth: effectiveWidth };
  };

  const onSplitterPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setWidth(clampChatDockWidth(drag.startWidth + drag.startX - event.clientX));
  };

  const onSplitterPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    commitWidth(drag.startWidth + drag.startX - event.clientX);
  };

  const onSplitterKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 64 : 16;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      commitWidth(width + step);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      commitWidth(width - step);
    } else if (event.key === 'Home') {
      event.preventDefault();
      commitWidth(CHAT_DOCK_MAX_WIDTH);
    } else if (event.key === 'End') {
      event.preventDefault();
      commitWidth(CHAT_DOCK_MIN_WIDTH);
    }
  };

  const loading = Boolean(activeState?.loading);

  if (!expanded) {
    return (
      <aside
        className={cn(
          'relative z-30 flex w-14 shrink-0 flex-col items-center gap-2 border-l border-border bg-background py-2',
          !docked && 'fixed inset-y-0 right-0'
        )}
        data-testid="embedded-chat-rail"
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-9 w-9 rounded-lg p-0"
          title={`Развернуть ${chatName}`}
          aria-label={`Развернуть ${chatName}`}
          onClick={expand}
        >
          <EXTERNAL_CHAT className="h-4 w-4" />
        </Button>
        <span
          className="max-h-[240px] truncate text-2xs text-muted-foreground"
          style={{ writingMode: 'vertical-rl' }}
        >
          {chatName}
        </span>
      </aside>
    );
  }

  return (
    <div
      className={cn(
        'flex min-h-0 bg-background text-foreground',
        docked
          ? 'relative z-30 h-full shrink-0 border-l border-border'
          : 'fixed inset-0 z-[45] w-full'
      )}
      style={docked ? { width: effectiveWidth } : undefined}
      data-testid="embedded-chat-panel"
      role="dialog"
      aria-label={`Встроенный чат: ${chatName}`}
    >
      {docked && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Изменить ширину панели чата"
          aria-valuemin={CHAT_DOCK_MIN_WIDTH}
          aria-valuemax={CHAT_DOCK_MAX_WIDTH}
          aria-valuenow={effectiveWidth}
          tabIndex={0}
          className="w-1.5 shrink-0 cursor-col-resize touch-none bg-transparent transition-colors hover:bg-primary/25 focus:outline-none focus-visible:bg-primary/30"
          onPointerDown={onSplitterPointerDown}
          onPointerMove={onSplitterPointerMove}
          onPointerUp={onSplitterPointerUp}
          onPointerCancel={onSplitterPointerUp}
          onKeyDown={onSplitterKeyDown}
        />
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-muted/40 px-3">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 w-8 rounded-lg p-0"
              title="Назад"
              aria-label="Назад"
              disabled={!activeState?.canGoBack}
              onClick={() => act('back')}
            >
              <ARROW_LEFT className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 w-8 rounded-lg p-0"
              title="Вперёд"
              aria-label="Вперёд"
              disabled={!activeState?.canGoForward}
              onClick={() => act('forward')}
            >
              <ARROW_RIGHT className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 w-8 rounded-lg p-0"
              title={loading ? 'Остановить' : 'Обновить'}
              aria-label={loading ? 'Остановить' : 'Обновить'}
              onClick={() => act('reload')}
            >
              {loading ? <STOP className="h-4 w-4" /> : <REFRESH className="h-4 w-4" />}
            </Button>
          </div>

          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <ChatBrowserSelect
              currentId={chatId}
              isCustom={isCustom}
              currentLabel={chatName}
              onSelect={next => {
                setDraftUrl(null);
                if (next !== chatId) void openChat(next, prompt);
              }}
              onCustom={() => setDraftUrl('')}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-8 rounded-lg p-0"
            title="Настройки браузера"
            aria-label="Настройки браузера"
            data-testid="chat-browser-settings"
            onClick={() => useChatBrowserSettingsStore.getState().openSettings()}
          >
            <SETTINGS className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 rounded-lg text-2xs"
            onClick={close}
            data-testid="embedded-chat-close"
          >
            <CLOSE className="h-3.5 w-3.5" />
            Закрыть
          </Button>
        </header>

        <ChatAddressBar
          url={activeState?.url || customUrl || ''}
          isCustom={isCustom}
          draft={draftUrl}
          onDraftChange={setDraftUrl}
          inputRef={addressRef}
          onNavigate={next => {
            const bridge = getDesktopChatBridge()?.chat;
            const done = () => setDraftUrl(null);
            if (!bridge) {
              window.open(next, '_blank', 'noopener,noreferrer');
              done();
              return;
            }
            const currentHost = (() => {
              try {
                return new URL(activeState?.url || customUrl || '').hostname;
              } catch {
                return null;
              }
            })();
            const nextHost = (() => {
              try {
                return new URL(next).hostname;
              } catch {
                return null;
              }
            })();
            if (chatId && chatId !== CUSTOM_CHAT_ID && currentHost === nextHost) {
              void bridge.navigate(chatId, next).then(result => {
                if (result.ok) done();
              });
              return;
            }
            void openCustomChat(next).then(ok => {
              if (ok) done();
            });
          }}
        />

        {statusMessage ? (
          <div
            data-testid="embedded-chat-error"
            data-chat-status={chatStatus}
            className="flex flex-wrap items-center gap-2 border-b border-warning/30 bg-warning/10 px-3 py-2 text-2xs text-warning"
          >
            <span className="min-w-0 flex-1">{statusMessage}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 rounded-lg text-2xs"
              onClick={() => act('reload')}
            >
              Повторить
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 rounded-lg text-2xs"
              onClick={() => act('external')}
            >
              В браузере
            </Button>
          </div>
        ) : null}

        <div ref={bodyRef} className="min-h-0 flex-1 bg-white dark:bg-zinc-950" />

        <footer
          data-testid="embedded-chat-footer"
          className={cn(
            'flex shrink-0 items-center justify-between gap-3 border-t border-border px-4 text-2xs text-muted-foreground',
            WORKSPACE_BOTTOM_ROW
          )}
        >
          <span className="min-w-0 truncate">{chatName}</span>
          {prompt ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 gap-1.5 rounded-lg px-2 text-2xs"
              onClick={() => void copyPrompt()}
              data-testid="embedded-chat-copy-prompt"
            >
              <COPY className="h-3.5 w-3.5" />
              Скопировать промпт
            </Button>
          ) : (
            <span className="shrink-0">Встроенный чат</span>
          )}
        </footer>
      </div>
    </div>
  );
};
