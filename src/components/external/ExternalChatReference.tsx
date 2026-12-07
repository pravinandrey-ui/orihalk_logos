import React from 'react';
import { BookOpenText } from 'lucide-react';
import { PROMPT } from '../icons/semantics';
import { Badge } from '../ui/badge';
import { CollapsibleSection } from '../ui/collapsible-section';
import { ExternalChatCards } from './ExternalChatCards';

export interface ExternalChatReferenceProps {
  agentId: string;
  agentName: string;
  selectedChatId: string;
  onSelect: (chatId: string) => void;
  /** Заметка выбранного чата: чем он хорош и чего ждать от лимита. */
  chatNote: string;
  /** Обёртка этапа отличается от встроенного шаблона. */
  hasCustomTemplate: boolean;
  /** Deep-link в «Промпт-мастерскую»: обёртка этапа для текущего чата. */
  onConfigureTemplate: () => void;
}

/**
 * Справочник чатов внешнего этапа — внизу диалога и **свёрнут по умолчанию**.
 *
 * Раньше это был отдельный шаг воронки («Откройте «DeepSeek»»), и автор дважды
 * прокручивал список чатов, чтобы дойти до поля ответа. Справочник остался, но
 * переехал под шаги и перестал быть шагом: шаги сами говорят, что делать, а
 * выбор чата и кнопка «Открыть» живут в шапке модала.
 */
export const ExternalChatReference: React.FC<ExternalChatReferenceProps> = ({
  agentId,
  agentName,
  selectedChatId,
  onSelect,
  chatNote,
  hasCustomTemplate,
  onConfigureTemplate,
}) => (
  <CollapsibleSection
    className="border-t border-zinc-100 pt-4 dark:border-zinc-800"
    header={
      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
        <BookOpenText className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
          Справочник чатов для «{agentName}»
        </span>
        {hasCustomTemplate && (
          <Badge className="gap-1 rounded-lg bg-primary/10 text-2xs text-primary dark:bg-primary/15 dark:text-primary">
            <PROMPT className="h-3.5 w-3.5" /> Кастомный шаблон
          </Badge>
        )}
      </span>
    }
  >
    <div className="space-y-2 pl-1 pt-2">
      {chatNote && <p className="text-2xs text-muted-foreground dark:text-muted-foreground">{chatNote}</p>}

      <button
        type="button"
        data-testid="external-prompt-configure-template"
        onClick={onConfigureTemplate}
        className="text-2xs font-medium text-primary transition-colors hover:text-primary dark:text-primary"
      >
        Настроить шаблон
      </button>

      <ExternalChatCards
        agentId={agentId}
        selectedChatId={selectedChatId}
        onSelect={onSelect}
        title={`Рекомендованные чаты для «${agentName}»`}
      />
    </div>
  </CollapsibleSection>
);
