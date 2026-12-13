import React from 'react';
import { SegmentedControl } from '../ui/segmented-control';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { ChatOpenMode } from '../../types/chat';
import { isDesktopChatRuntime } from '../../utils/chatOpenMode';

/**
 * Карточка «Внешние чаты»: одна настройка на все сервисы. Внутренний режим
 * доступен только в настольной сборке; в браузере остаётся внешний.
 */
export const ChatOpenSettingsCard: React.FC = () => {
  const mode = useSettingsStore(state => state.chatOpenMode);
  const setMode = useSettingsStore(state => state.setChatOpenMode);
  const desktop = isDesktopChatRuntime();
  const value: ChatOpenMode = desktop ? mode : 'external';

  return (
    <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Внешние чаты</h3>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        Как открывать Qwen, DeepSeek, Kimi и другие бесплатные чаты. Настройка общая
        для всех сервисов; разово можно выбрать другой способ в меню кнопки
        «Открыть».
      </p>

      <div className="mt-3">
        <SegmentedControl<ChatOpenMode>
          value={value}
          onChange={setMode}
          ariaLabel="Как открывать внешние чаты"
          size="sm"
          options={[
            {
              id: 'internal',
              label: 'В панели приложения',
              disabled: !desktop,
              title: desktop ? undefined : 'Только в настольной версии',
            },
            { id: 'external', label: 'В системном браузере' },
          ]}
        />
      </div>

      <p className="mt-3 text-2xs leading-relaxed text-muted-foreground">
        {desktop
          ? 'В панели приложения логин сохраняется, а промпт можно скопировать прямо из чата. Ответ через Qwen работает только в этом режиме; нужен вход в Qwen.'
          : 'В браузере внутренняя панель недоступна: чаты открываются в новой вкладке.'}
      </p>
    </div>
  );
};
