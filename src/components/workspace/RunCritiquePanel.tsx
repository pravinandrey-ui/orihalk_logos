import React, { useEffect, useMemo, useState } from 'react';
import { Checkbox } from '../ui/checkbox';
import { Button } from '../ui/button';
import { selectableRowClass } from '../ui/selection';
import { cn } from '@/lib/utils';
import type { PendingCritique } from '../../hooks/useContinuousGeneration';
import {
  allCritiqueKeys,
  critiqueItemKey,
  critiquePauseSummary,
  pickCritiqueBrief,
} from '../../hooks/continuousCritiquePause';
import { capRevisionBrief, type RevisionBrief } from '../../types/revision';
import { briefItemCount } from '../../utils/revisionBrief';

/**
 * Пауза «замечания → ревизия»: тело карточки монитора.
 *
 * Замечания сгруппированы по источнику (Критик / Бета-читатель / Непрерывность),
 * по умолчанию отмечены все. Автор видит, что именно уйдёт в ревизию, может снять
 * лишнее — раньше замечания уходили в ревизию молча, без выбора и без чтения.
 */
export const RunCritiquePanel: React.FC<{
  pending: PendingCritique;
  onOpenChapterText: () => void;
  onSubmit: (brief: ReturnType<typeof pickCritiqueBrief>, passAll: boolean) => void;
  onSkip: () => void;
}> = ({ pending, onOpenChapterText, onSubmit, onSkip }) => {
  const allKeys = useMemo(() => allCritiqueKeys(pending), [pending]);
  const [selected, setSelected] = useState<string[]>(allKeys);
  const [passAll, setPassAll] = useState(false);

  // Новая пауза (другая глава) — снова «отмечено всё».
  useEffect(() => {
    setSelected(allKeys);
    setPassAll(false);
  }, [allKeys]);

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const toggle = (key: string) =>
    setSelected(prev => (prev.includes(key) ? prev.filter(item => item !== key) : [...prev, key]));

  const picked = pickCritiqueBrief(pending, selectedSet);
  const brief: RevisionBrief = capRevisionBrief(picked);
  // Кнопка говорит, сколько замечаний **реально** уйдёт, а не сколько отмечено.
  const count = briefItemCount(brief);
  const selectedCount = selected.length;

  return (
    <div data-testid="run-critique-panel" className="space-y-2.5">
      <p className="text-2xs leading-snug text-muted-foreground">
        Замечания собраны по тексту главы {pending.chapterNumber}. Отметьте, что Мастер ревизии
        обязан исправить.
      </p>

      {/* План-дыры: не выбор автора, а обязательство главы — поэтому здесь
          только чтение. Молча уезжают в ревизию, но автор обязан их видеть:
          `pickCritiqueBrief` добавляет их к любому набору галочек. */}
      {pending.planGaps.length > 0 && (
        <div
          data-testid="run-critique-plan-gaps"
          className="space-y-1 rounded-xl border border-info/25 bg-info/10 p-2.5 dark:border-info/30 dark:bg-info/15"
        >
          <div className="text-2xs font-bold uppercase tracking-wider text-info">
            План главы не выполнен
          </div>
          <ul className="list-disc space-y-1 pl-4 text-xs leading-snug text-zinc-700 dark:text-zinc-300">
            {pending.planGaps.map((gap, index) => (
              <li key={index}>{gap}</li>
            ))}
          </ul>
          <p className="text-2xs leading-snug text-info">
            Уйдёт в ревизию без выбора: это обязательство плана, а не оценка вкуса.
          </p>
        </div>
      )}

      {pending.groups.map((group, groupIndex) => (
        <div key={`${group.source}-${groupIndex}`} className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-2xs font-semibold text-zinc-700 dark:text-zinc-200">
              {group.source} · {group.items.length}
            </span>
          </div>
          {group.items.map((item, itemIndex) => {
            const key = critiqueItemKey(groupIndex, itemIndex);
            const checked = selectedSet.has(key);
            return (
              <label
                key={key}
                data-testid="run-critique-item"
                className={cn(selectableRowClass(checked), 'flex cursor-pointer items-start gap-2.5 p-2')}
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={() => toggle(key)}
                  className="mt-0.5 shrink-0"
                />
                <span className="min-w-0 flex-1 text-xs leading-snug text-zinc-700 dark:text-zinc-300">
                  {item.text}
                </span>
              </label>
            );
          })}
        </div>
      ))}

      <label
        data-testid="run-critique-pass-all"
        className="mt-2 flex cursor-pointer items-start gap-2.5 rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-800/40"
      >
        <Checkbox checked={passAll} onCheckedChange={v => setPassAll(v === true)} className="mt-0.5" />
        <span className="min-w-0 space-y-0.5">
          <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            Больше не спрашивать в этой генерации
          </span>
          <span className="block text-2xs leading-snug text-muted-foreground">
            дальше замечания будут передаваться автоматически — только на этот прогон
          </span>
        </span>
      </label>

      {selectedCount > count && (
        <p className="text-2xs leading-snug text-warning" data-testid="run-critique-limit-note">
          В паспорт уйдёт {count} из {selectedCount}: у групп есть лимит, чтобы модель не
          выполняла «в среднем нигде». Снимите лишние или укрупните формулировки.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          size="sm"
          variant="outline"
          className="h-8 rounded-xl text-2xs"
          onClick={onOpenChapterText}
        >
          Открыть текст главы
        </Button>
        <Button size="sm" variant="ghost" className="h-8 rounded-xl text-2xs" onClick={onSkip}>
          Пропустить без ревизии
        </Button>
        <Button
          size="sm"
          data-testid="run-critique-submit"
          className="ml-auto h-8 gap-1.5 rounded-xl bg-primary text-2xs font-semibold text-primary-foreground hover:bg-primary/90"
          onClick={() => onSubmit(brief, passAll)}
        >
          {critiquePauseSummary(count)}
        </Button>
      </div>
    </div>
  );
};
