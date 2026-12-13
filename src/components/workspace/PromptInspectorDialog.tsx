import React, { useMemo, useState } from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { CopyButton } from '../ui/copy-button';
import { estimateTokens } from '../../utils/llmClient';
import { resolveRunStages } from '../../utils/pipelineResolve';
import { buildStagePromptParts } from '../../agents/runner';
import type { Book } from '../../types/book';
import { cn } from '@/lib/utils';

interface PromptInspectorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: Book;
  stageId: string | null;
  chapterNumber: number;
}

/**
 * Инспектор промпта этапа: system / stable / volatile с оценкой токенов.
 *
 * Блоки — ровно те, что уходят модели: `buildStagePromptParts` раскладывает
 * user-промпт на кэшируемый префикс и изменчивую часть. Оценка токенов — та же,
 * что в журнале и смете; это ориентир, а не биллинг.
 */
export const PromptInspectorDialog: React.FC<PromptInspectorDialogProps> = ({
  open,
  onOpenChange,
  book,
  stageId,
  chapterNumber,
}) => {
  const [expanded, setExpanded] = useState<'system' | 'stable' | 'volatile' | null>('stable');

  const parts = useMemo(() => {
    const stage = resolveRunStages(book).find(item => item.id === stageId);
    if (!stage) return null;
    try {
      const built = buildStagePromptParts(book, stage, chapterNumber);
      return { stage, ...built };
    } catch {
      return null;
    }
  }, [book, stageId, chapterNumber]);

  const blocks = useMemo(
    () =>
      parts
        ? [
            {
              id: 'system' as const,
              label: 'System',
              hint: 'Роль и правила агента. Стабильно для книги.',
              text: parts.system,
            },
            {
              id: 'stable' as const,
              label: 'Stable',
              hint: 'Контекст и стиль: кэшируемый префикс задания.',
              text: parts.stablePrefix,
            },
            {
              id: 'volatile' as const,
              label: 'Volatile',
              hint: 'План, текст главы и задача: меняется от главы к главе.',
              text: parts.body,
            },
          ]
        : [],
    [parts]
  );

  const tokenCounts = useMemo(
    () => blocks.map(block => estimateTokens(block.text)),
    [blocks]
  );
  const totalTokens = useMemo(
    () => (parts ? estimateTokens(parts.system + '\n' + parts.user) : 0),
    [parts]
  );

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      title={parts ? `Промпт этапа «${parts.stage.label}»` : 'Инспектор промпта'}
      description={`Глава ${chapterNumber} · оценка токенов, не биллинг`}
      testId="prompt-inspector-dialog"
    >
      {!parts ? (
        <p className="rounded-2xl bg-zinc-50 p-3 text-xs text-muted-foreground dark:bg-zinc-900/50">
          Промпт не собрался: этап выключен или его сборщик вернул ошибку.
        </p>
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/40">
            <div className="text-2xs text-muted-foreground">
              Всего:{' '}
              <strong className="text-xs text-zinc-800 dark:text-zinc-100">
                {totalTokens} токенов
              </strong>
            </div>
            <CopyButton
              text={[parts.system, parts.user].filter(Boolean).join('\n\n')}
              label="Скопировать промпт"
              testId="prompt-inspector-copy"
              className="h-8 rounded-xl text-xs"
            />
          </div>

          {blocks.map((block, index) => {
            const tokens = tokenCounts[index] ?? 0;
            const isOpen = expanded === block.id;
            const preview = block.text.slice(0, 20000);
            const clipped = block.text.length > preview.length;
            return (
              <div
                key={block.id}
                data-testid={`prompt-inspector-${block.id}`}
                className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800"
              >
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : block.id)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
                >
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                      {block.label}
                    </span>
                    <span className="block text-2xs text-muted-foreground">{block.hint}</span>
                  </span>
                  <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                    {tokens} токенов
                  </span>
                </button>
                {isOpen && (
                  <pre
                    className={cn(
                      'max-h-72 overflow-auto whitespace-pre-wrap break-words border-t border-zinc-200/80 px-3 py-2 text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:text-zinc-300',
                      !block.text.trim() && 'italic text-muted-foreground'
                    )}
                  >
                    {preview.trim() || 'Блок пуст: у этого этапа его нет.'}
                    {clipped && '\n\n…[предпросмотр обрезан: показаны первые 20 000 знаков]'}
                  </pre>
                )}
              </div>
            );
          })}

          <p className="text-2xs leading-snug text-muted-foreground">
            System и Stable кэшируются провайдером; Volatile меняется каждую главу. Инспектор
            показывает собранный промпт, но не отправляет его.
          </p>
        </div>
      )}
      <div className="mt-3 flex justify-end">
        <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
          Закрыть
        </Button>
      </div>
    </ModalShell>
  );
};
