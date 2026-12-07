import React from 'react';
import { MessageSquare, Wand2 } from 'lucide-react';
import { Checkbox } from '../ui/checkbox';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';

interface StageChannelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Название этапа — чтобы было понятно, о чём спрашивают. */
  stageLabel: string;
  dontAsk: boolean;
  onDontAskChange: (value: boolean) => void;
  /** Открыть внешний чат (primary). */
  onOpenChat: () => void;
  /** Выполнить через API (outline). */
  onRunViaApi: () => void;
}

/**
 * Выбор канала для главного CTA, когда этап «проза» настроен на внешний чат.
 *
 * Раньше кнопка «Написать текст» шла мимо пайплайна и всегда тратила API, даже
 * если этап работал в режиме «Чат». Теперь канал виден до клика, а этот диалог
 * даёт выбор — с памятью на пару «книга + этап».
 */
export const StageChannelDialog: React.FC<StageChannelDialogProps> = ({
  open,
  onOpenChange,
  stageLabel,
  dontAsk,
  onDontAskChange,
  onOpenChat,
  onRunViaApi,
}) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent data-testid="stage-channel-dialog" className="rounded-2xl">
      <AlertDialogHeader>
        <AlertDialogTitle>Этап «{stageLabel}» работает через чат</AlertDialogTitle>
        <AlertDialogDescription>
          Промпт этапа копируется в выбранный внешний чат — запрос к API не тратится.
          Можно выполнить этап и через API, если так удобнее.
        </AlertDialogDescription>
      </AlertDialogHeader>

      <label className="flex cursor-pointer items-start gap-2 rounded-xl px-1 py-1 text-2xs leading-snug text-zinc-600 dark:text-zinc-300">
        <Checkbox
          checked={dontAsk}
          onCheckedChange={value => onDontAskChange(value === true)}
          className="mt-0.5 h-3.5 w-3.5"
        />
        <span>Больше не спрашивать для этой книги</span>
      </label>

      <AlertDialogFooter className="gap-2 sm:gap-2">
        <AlertDialogCancel
          onClick={onRunViaApi}
          data-testid="stage-channel-api"
          className="gap-1.5 rounded-xl"
        >
          <Wand2 className="h-3.5 w-3.5 text-muted-foreground" />
          Запустить через API
        </AlertDialogCancel>
        <AlertDialogAction
          onClick={onOpenChat}
          data-testid="stage-channel-chat"
          className="gap-1.5 rounded-xl"
        >
          <MessageSquare className="h-3.5 w-3.5" />
          Открыть чат
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);
