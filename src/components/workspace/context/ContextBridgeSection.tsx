import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Plus } from 'lucide-react';
import type { Chapter } from '../../../types/book';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { cn } from '@/lib/utils';
import { normalizeMetaText } from '../../../utils/proseCleaner';
import { bridgeCandidates, ideaKey, normalizeIdeas } from '../../../utils/chapterIdeas';

interface ContextBridgeSectionProps {
  prevChapter: Chapter;
  /** Ориентиры прошлой главы, уже переданные в работу (`Chapter.ideasInWork`). */
  inWork: Set<string>;
  /** Записать собранный текст в план следующей главы (путь записи знает панель). */
  onCarry: (text: string) => void;
}

/**
 * «Мостик из главы N» — итог прошлой главы и её ориентиры в план следующей.
 *
 * Раздел остаётся ради «своих» ориентиров, которых нет среди идей главы, но
 * дублировать провенанс он не должен:
 *
 *  - ориентиры, уже переданные в работу (`Chapter.ideasInWork`), приезжают
 *    планировщику блоком `[ИДЕИ В РАБОТУ]` — здесь они не отмечены и несут
 *    бейдж «в работе · глава N+1»;
 *  - «итог прошлой главы» по умолчанию не отмечен: он и так в контексте
 *    планировщика (`chapterExcerpt` из `summary`), третья копия не нужна.
 *
 * Состояние выбора живёт здесь, а запись плана остаётся в панели (`onCarry`,
 * тот же путь, что у идей).
 */
export const ContextBridgeSection: React.FC<ContextBridgeSectionProps> = ({
  prevChapter,
  inWork,
  onCarry,
}) => {
  const inWorkKey = Array.from(inWork)
    .map(ideaKey)
    .sort()
    .join('|');

  // `inWork` — производная от `prevChapter.ideasInWork`; ключ сравниваем
  // строкой, чтобы новый `Set` на каждый рендер не сбрасывал выбор. Кэш
  // хранит тот же `bridge` по ключу главы, ориентиров и «в работе».
  const bridgeKey = JSON.stringify([
    prevChapter.id,
    prevChapter.continuationSuggestions ?? null,
    inWorkKey,
  ]);
  const bridgeCacheRef = useRef<{
    key: string;
    bridge: ReturnType<typeof bridgeCandidates>;
  } | null>(null);
  if (bridgeCacheRef.current?.key !== bridgeKey) {
    bridgeCacheRef.current = { key: bridgeKey, bridge: bridgeCandidates(prevChapter, inWork) };
  }
  const bridge = bridgeCacheRef.current.bridge;

  /** Все ориентиры главы в исходном порядке: переданные показываем с бейджем. */
  const allIdeas = useMemo(
    () => normalizeIdeas(prevChapter.continuationSuggestions),
    [prevChapter.continuationSuggestions]
  );
  const carriedKeys = useMemo(
    () => new Set(bridge.carried.map(ideaKey)),
    [bridge.carried]
  );

  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(bridge.ideas.map(ideaKey))
  );
  const [summaryIncluded, setSummaryIncluded] = useState(false);

  // Идеи и их судьба пересобрались (паспорт главы, перенос в работу) — выбор
  // возвращается к «только то, что ещё не в работе». Итог не возвращаем: его
  // отметка — решение автора, а не следствие перегенерации паспорта.
  useEffect(() => {
    setSelected(new Set(bridge.ideas.map(ideaKey)));
    setSummaryIncluded(false);
  }, [bridge]);

  const toggle = (text: string) => {
    const key = ideaKey(text);
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const chosen = allIdeas.filter(idea => selected.has(ideaKey(idea)));
  const summaryFresh = Boolean(prevChapter.summary && !prevChapter.summaryStale);
  const canCarry = chosen.length > 0 || (summaryIncluded && summaryFresh && bridge.summaryAvailable);

  const carry = () => {
    const parts: string[] = [];
    if (summaryIncluded && summaryFresh && bridge.summaryAvailable && prevChapter.summary) {
      parts.push(`Итог прошлой главы: ${normalizeMetaText(prevChapter.summary)}`);
    }
    if (chosen.length > 0) {
      parts.push(`Ориентиры из предыдущей главы:\n${chosen.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
    }
    onCarry(parts.join('\n\n'));
  };

  return (
    <div className="space-y-2.5 border-t border-zinc-200/80 pt-3 dark:border-zinc-800/80">
      <h3 className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
        <Compass className="h-3.5 w-3.5 shrink-0" />
        Мостик из главы {prevChapter.number}
      </h3>
      <div className="space-y-2.5">
        {prevChapter.summary && !prevChapter.summaryStale && (
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border-l-4 border-l-primary bg-zinc-50 p-3 text-xs leading-relaxed text-zinc-600 dark:bg-zinc-800/40 dark:text-zinc-300">
            <Checkbox
              checked={summaryIncluded}
              onCheckedChange={v => setSummaryIncluded(v === true)}
              className="mt-0.5 shrink-0"
            />
            <span className="min-w-0 break-words [overflow-wrap:anywhere]">
              <span className="font-semibold text-zinc-800 dark:text-zinc-100">Итог прошлой главы: </span>
              {normalizeMetaText(prevChapter.summary)}
            </span>
          </label>
        )}
        {prevChapter.summary && prevChapter.summaryStale && (
          <p className="rounded-lg border border-warning/30 bg-warning/10 p-2.5 text-2xs leading-relaxed text-warning">
            Итог главы {prevChapter.number} устарел после разделения — обновите его, чтобы переносить в план.
          </p>
        )}

        {allIdeas.length > 0 && (
          <div className="space-y-1.5">
            {allIdeas.map((idea, i) => {
              const key = ideaKey(idea);
              const carried = carriedKeys.has(key);
              return (
                <label
                  key={key}
                  data-testid="bridge-idea-row"
                  className={cn(
                    'flex items-start gap-2 rounded-lg p-2.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300',
                    carried
                      ? 'cursor-default bg-zinc-100/70 dark:bg-zinc-800/60'
                      : 'cursor-pointer bg-zinc-50 dark:bg-zinc-800/40'
                  )}
                >
                  <Checkbox
                    checked={selected.has(key)}
                    disabled={carried}
                    onCheckedChange={() => toggle(idea)}
                    className="mt-0.5 shrink-0"
                  />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block break-words [overflow-wrap:anywhere]">
                      <span className="mr-1 font-bold text-primary">#{i + 1}</span>
                      {idea}
                    </span>
                    {carried && (
                      <span
                        data-testid="bridge-idea-in-work-badge"
                        className="inline-block w-fit rounded-full bg-zinc-200/80 px-1.5 py-0.5 text-2xs font-semibold text-zinc-600 dark:bg-zinc-700/60 dark:text-zinc-300"
                      >
                        в работе · глава {prevChapter.number + 1}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        )}

        <p className="text-2xs leading-snug text-muted-foreground">
          «В работу» — блок [ИДЕИ В РАБОТУ]: он переживает перегенерацию плана. Этот перенос —
          текст плана, разовая копия.
        </p>

        <Button
          size="sm"
          variant="outline"
          disabled={!canCarry}
          onClick={carry}
          className="h-8 w-full gap-1.5 rounded-xl border-zinc-200 text-xs dark:border-zinc-800"
        >
          <Plus className="h-3.5 w-3.5 text-primary" />
          Перенести в план ({chosen.length + (summaryIncluded && bridge.summaryAvailable ? 1 : 0)})
        </Button>
      </div>
    </div>
  );
};
