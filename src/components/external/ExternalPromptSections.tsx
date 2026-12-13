import React from 'react';
import { Badge } from '../ui/badge';
import { CopyButton } from '../ui/copy-button';
import { CollapsibleSection } from '../ui/collapsible-section';
import { SOURCE_LABELS } from './externalDialogText';
import type { PromptSystemSource } from '../../utils/promptAudit';
import { cn } from '@/lib/utils';

/** Единый вид текста промпта: те же классы у обеих секций и у превью. */
const PRE_CLASS =
  'max-h-56 overflow-auto whitespace-pre-wrap rounded-xl bg-zinc-50 p-2.5 font-mono text-2xs leading-relaxed text-zinc-700 scrollbar-soft dark:bg-zinc-950/50 dark:text-zinc-300';

/**
 * Режим «По частям»: тот же промпт, но разобранный на инструкцию агента и задачу
 * с контекстом. Это отдельное **представление** промпта, а не шаг воронки —
 * поэтому живёт отдельным компонентом, а не внутри диалога.
 */
export const ExternalPromptSections: React.FC<{
  systemPrompt: string;
  userPrompt: string;
  /** Служебные блоки, найденные в задаче: показываются бейджем в шапке секции. */
  userBlocks: string[];
  systemSource: PromptSystemSource;
}> = ({ systemPrompt, userPrompt, userBlocks, systemSource }) => (
  <div className="space-y-2" data-testid="external-prompt-sections">
    <CollapsibleSection
      header={
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
            Инструкция агента
          </span>
          <Badge
            variant="secondary"
            className={cn(
              'rounded-lg text-2xs',
              systemSource === 'override'
                ? 'bg-info/10 text-info dark:bg-info/15 dark:text-info'
                : 'text-muted-foreground'
            )}
          >
            {SOURCE_LABELS[systemSource]}
          </Badge>
        </span>
      }
      actions={<CopyButton text={systemPrompt} variant="ghost" className="text-primary" />}
    >
      <pre className={PRE_CLASS}>{systemPrompt || '—'}</pre>
    </CollapsibleSection>

    <CollapsibleSection
      header={
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
            Задача и контекст
          </span>
          <Badge variant="secondary" className="rounded-lg text-muted-foreground text-2xs">
            {userBlocks.length > 0
              ? userBlocks.map(block => `[${block}]`).join(' · ')
              : 'без служебных блоков'}
          </Badge>
        </span>
      }
      actions={<CopyButton text={userPrompt} variant="ghost" className="text-primary" />}
    >
      <pre className={PRE_CLASS}>{userPrompt || '—'}</pre>
    </CollapsibleSection>
  </div>
);
