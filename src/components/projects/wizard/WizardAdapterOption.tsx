/**
 * Карточка «Адаптировать промпты под книгу» на шаге «Запуск».
 *
 * Вынесена из `WizardStepLaunch`: у служебного агента появился второй канал
 * (внешний чат), и карточка перестала быть парой строк. Правило канала то же,
 * что у этапов и у диалога адаптации в книге: API или чат, выбор автора, в книгу
 * канал не пишется.
 */
import type { Dispatch, FC, SetStateAction } from 'react';
import { Loader2 } from 'lucide-react';
import type { Book } from '../../../types/book';
import type { AgentConfig } from '../../../types/agent';
import { Checkbox } from '../../ui/checkbox';
import { selectableCardClass } from '../../ui/selection';
import { SegmentedControl } from '../../ui/segmented-control';
import { Note } from '../../ui/note';
import type { PromptAdapterResult } from '../../workspace/PromptAdapterDiff';
import { PromptAdapterChatAssist } from '../../workspace/PromptAdapterChatAssist';
import { filterAdaptableAgents, isAdaptableAgent } from '../../../agents/runner';
import { PROMPT_SET_LABELS } from '../../../agents/prompts/sets/types';
import { resolvePromptSetId } from '../../../data/workTypes';

export interface WizardAdapterOptionProps {
  adaptPrompts: boolean;
  setAdaptPrompts: Dispatch<SetStateAction<boolean>>;
  isAdapting: boolean;
  hasKey: boolean;
  /** Книга-заготовка: из неё собирается промпт Адаптера. */
  book: Book;
  /** Агенты выбранных этапов — ровно те, кого адаптируем. */
  agents: AgentConfig[];
  /** Промпты, разобранные из ответа чата. */
  chatResult: PromptAdapterResult | null;
  onChatResult: (result: PromptAdapterResult) => void;
  /** Канал адаптации: `api` или `external`. */
  channel: 'api' | 'external';
  onChannelChange: (channel: 'api' | 'external') => void;
}

export const WizardAdapterOption: FC<WizardAdapterOptionProps> = ({
  adaptPrompts,
  setAdaptPrompts,
  isAdapting,
  hasKey,
  book,
  agents,
  chatResult,
  onChatResult,
  channel,
  onChannelChange,
}) => {
  // Набор назван явно, а число агентов — из фактического состава этапов:
  // адаптер переписывает тексты **набора книги**, и подпись должна это
  // подтверждать, а не обещать «промпты вообще».
  const adaptableCount = filterAdaptableAgents(agents).length;
  // Имена неадаптируемых — в подписи: «4 из 5, «Мир» не адаптируется» читается
  // как состав, а отсутствие одного агента не выглядит сбоем.
  const blockedNames = agents.filter(agent => !isAdaptableAgent(agent.id)).map(agent => agent.name);
  const promptSetLabel = PROMPT_SET_LABELS[resolvePromptSetId(book)];

  return (
  <div className="space-y-2">
    <label
      className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors ${selectableCardClass(adaptPrompts)}`}
    >
      <Checkbox
        checked={adaptPrompts}
        onCheckedChange={v => setAdaptPrompts(v === true)}
        className="mt-0.5"
      />
      <span className="text-xs text-zinc-700 dark:text-zinc-300">
        Адаптировать промпты под книгу
        <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
          {isAdapting ? (
            <span className="flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Мета-агент переписывает промпты…
            </span>
          ) : (
            <>
              Мета-агент перепишет системные промпты набора «{promptSetLabel}» с учётом жанра,
              тона, манеры и брифа: {adaptableCount} из {agents.length}
              {blockedNames.length > 0
                ? ` — ${blockedNames.map(name => `«${name}»`).join(', ')} не адаптируется`
                : ''}
              . Результат сохранится в книге, глобальные дефолты не изменятся.
            </>
          )}
        </span>
      </span>
    </label>

    {adaptPrompts && (
      <div className="space-y-2 pl-1">
        <SegmentedControl
          value={channel}
          onChange={onChannelChange}
          ariaLabel="Канал адаптации промптов"
          size="sm"
          options={[
            { id: 'api' as const, label: 'API', testId: 'wizard-adapter-channel-api' },
            {
              id: 'external' as const,
              label: 'Внешний чат',
              testId: 'wizard-adapter-channel-external',
            },
          ]}
        />

        {channel === 'external' ? (
          <PromptAdapterChatAssist
            book={book}
            agents={agents}
            result={chatResult}
            onResult={onChatResult}
          />
        ) : (
          !hasKey && (
            <Note tone="attention">
              Потребуется API-ключ — иначе адаптация будет пропущена.
            </Note>
          )
        )}
      </div>
    )}
  </div>
  );
};
