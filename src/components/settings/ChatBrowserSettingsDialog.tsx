import React from 'react';
import { SETTINGS } from '../icons/semantics';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { ChatBrowserSettingsCard } from './ChatBrowserSettingsCard';
import { useChatBrowserSettingsStore } from '../../stores/useChatBrowserSettingsStore';

/**
 * Настройки браузера из шестерёнки в шапке чата.
 *
 * Диалог живёт в каркасе страницы, а не внутри панели: обычная модалка прячет
 * нативный view, и панель чата размонтировалась бы вместе со своим диалогом.
 */
export const ChatBrowserSettingsDialog: React.FC = () => {
  const open = useChatBrowserSettingsStore(state => state.open);
  const setOpen = useChatBrowserSettingsStore(state => state.setOpen);
  return (
    <ModalShell
      open={open}
      onOpenChange={setOpen}
      size="2xl"
      icon={<SETTINGS className="h-5 w-5" />}
      title="Браузер чатов"
      description="Представление встроенного браузера, входы и сохранённые данные"
      testId="chat-browser-settings-dialog"
      footer={
        <Button variant="ghost" className="rounded-xl" onClick={() => setOpen(false)}>
          Закрыть
        </Button>
      }
    >
      <ChatBrowserSettingsCard compact showHeading={false} />
    </ModalShell>
  );
};
