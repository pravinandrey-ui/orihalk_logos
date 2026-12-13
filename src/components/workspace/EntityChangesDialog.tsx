import React, { useEffect, useMemo, useState } from 'react';
import { ExtractedEntityDiff } from '../../types/agent';
import {
  RejectedDiffRecord,
  allDiffKeys,
  countDiffItems,
  filterEntityDiff,
  mergeEntityDiffs,
  rejectedDiffKey,
  rejectedToDiff,
} from '../../types/revision';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Sparkles, Check, TrendingUp, ArrowRight, Copy } from 'lucide-react';
import { EntityDiffSections, EntityRejectedSection } from './EntityDiffSections';
import { copyTextToClipboard } from '../../utils/clipboard';
import { buildQuoteRepairPrompt } from '../../agents/runner/quoteRepair';

interface EntityChangesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  diff: ExtractedEntityDiff | null;
  chapterTitle: string;
  /**
   * Подпись главы результата, если активная глава уже другая («5 · Название»).
   * Поясняет, куда уйдут правки: дифф применяется к главе результата, а не к
   * открытой сейчас.
   */
  targetChapterLabel?: string;
  /**
   * Записи, отброшенные проверкой цитат: в дифф они не попали. Автор видит их
   * отдельным блоком и может применить вручную — это осознанное решение, а не
   * автоматическое доверие модели.
   */
  rejected?: RejectedDiffRecord[];
  /** Текст главы: нужен для промпта ремонта цитат в чате. */
  chapterContent?: string;
  /** Применить выбранные изменения и закрыть диалог. Не нужен в `readOnly`. */
  onApply?: (diff: ExtractedEntityDiff) => void;
  /**
   * Просмотр без применения: дифф уже применён по главам (сводка «что изменилось
   * за прогон»). Второй путь записи Библии не появляется — только чтение.
   */
  readOnly?: boolean;
  /**
   * Применить выбранные изменения и сразу запустить следующий этап пайплайна.
   * Не передан — вторая CTA не рисуется (диалог остаётся «однокнопочным»).
   */
  onApplyAndContinue?: (diff: ExtractedEntityDiff) => void;
}

/**
 * Диалог «Обновление мира»: показывает разобранный ответ Хранителя мира и
 * применяет выбранные пункты в Библию.
 *
 * Пустой дифф — валидный успешный ответ («изменений нет»). Выбирать в нём нечего,
 * но применить его нужно: провенанс Библии двигает именно применение, иначе шаг
 * «Мир» остаётся незакрытым навсегда.
 *
 * Запись без дословной цитаты в дифф не попадает. Она показывается в блоке
 * «Не подтверждено цитатой» и применяется только по отдельной галочке автора.
 */
export const EntityChangesDialog: React.FC<EntityChangesDialogProps> = ({
  open,
  onOpenChange,
  diff,
  chapterTitle,
  targetChapterLabel,
  rejected = [],
  chapterContent = '',
  onApply,
  readOnly = false,
  onApplyAndContinue,
}) => {
  const allKeys = useMemo(() => (diff ? allDiffKeys(diff) : []), [diff]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [manual, setManual] = useState<Set<string>>(new Set());
  const [repairCopied, setRepairCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelected(new Set(allKeys));
    // Ручные подтверждения сбрасываются при каждом открытии: чужой прогон не
    // должен молча приехать в Библию галочкой прошлого раза.
    setManual(new Set());
    setRepairCopied(false);
  }, [open, allKeys]);

  if (!diff) return null;

  const empty = countDiffItems(diff) === 0;
  const nothingConfirmed = allKeys.length > 0 && selected.size === 0;
  const applyDisabled = nothingConfirmed && manual.size === 0 && allKeys.length > 0;

  const toggle = (key: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleManual = (item: RejectedDiffRecord, index: number) => {
    const key = rejectedDiffKey(item, index);
    setManual(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  /**
   * Применяемый дифф: подтверждённые цитатой пункты + вручную одобренные записи
   * без цитаты. Ничего другого в Библию не уходит.
   */
  const buildAppliedDiff = (): ExtractedEntityDiff => {
    const confirmed = filterEntityDiff(diff, selected);
    if (manual.size === 0) return confirmed;
    return mergeEntityDiffs(confirmed, rejectedToDiff(rejected, manual));
  };

  const totalCount = selected.size + manual.size;

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      icon={<Sparkles className="h-5 w-5" />}
      title="Обновление мира («Хранитель мира»)"
      description={
        <>
          {readOnly
            ? `Что изменилось в Библии за прогон (${chapterTitle}). Записи уже применены по главам — здесь только сводка.`
            : empty && rejected.length === 0
              ? `В этой главе изменений для Библии не найдено — «${chapterTitle}» можно учесть как есть`
              : `Отметьте, что применить в Библию книги из анализа «${chapterTitle}». Закрытия арок применяются всегда — их нельзя снять.`}
          {!readOnly && targetChapterLabel ? (
            <span
              className="mt-0.5 block text-2xs font-normal text-muted-foreground"
              data-testid="entity-diff-target-chapter"
            >
              Изменения относятся к главе {targetChapterLabel}
            </span>
          ) : null}
        </>
      }
      footer={
        readOnly ? (
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="rounded-xl"
          >
            Закрыть
          </Button>
        ) : (
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl">
            Отклонить
          </Button>
          <Button
            disabled={applyDisabled}
            data-testid="entity-diff-apply"
            onClick={() => {
              onApply?.(buildAppliedDiff());
              onOpenChange(false);
            }}
            className="bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl gap-2 font-medium"
          >
            <Check className="w-4 h-4" />
            {empty && rejected.length === 0
              ? 'Учесть главу в Библии'
              : `Применить выбранное (${totalCount})`}
          </Button>
          {onApplyAndContinue ? (
            <Button
              type="button"
              disabled={applyDisabled}
              onClick={() => {
                onApplyAndContinue(buildAppliedDiff());
                onOpenChange(false);
              }}
              title="Применить выбранные изменения и запустить следующий этап пайплайна"
              className="gap-2 rounded-xl bg-primary font-medium text-primary-foreground hover:bg-primary/90"
            >
              <ArrowRight className="w-4 h-4" /> Применить и продолжить пайплайн
            </Button>
          ) : null}
        </>
        )
      }
    >
      <div className="space-y-4 my-2">
        {/* Резюме событий и эмоциональный накал */}
        <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-zinc-700 dark:text-zinc-300">
              События главы:
            </span>
            {typeof diff.emotionalScore === 'number' && (
              <Badge
                className={`text-2xs rounded-lg gap-1 ${
                  diff.emotionalScore > 0
                    ? 'bg-success/10 text-success dark:bg-success/15 dark:text-success'
                    : diff.emotionalScore < 0
                    ? 'bg-danger/10 text-danger dark:bg-danger/15 dark:text-danger'
                    : 'bg-zinc-200 text-zinc-700'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                Эмоциональный накал: {diff.emotionalScore > 0 ? `+${diff.emotionalScore}` : diff.emotionalScore}
              </Badge>
            )}
          </div>
          <p className="text-xs text-zinc-600 dark:text-muted-foreground leading-relaxed">
            {diff.summaryOfEvents || 'Резюме не сформировано.'}
          </p>
        </div>

        {/* Обнаруженные сущности: пустой дифф показывает пояснение, а не пустые категории */}
        <EntityDiffSections diff={diff} selected={selected} onToggle={toggle} />

        {/* Записи без дословной цитаты — только по галочке автора */}
        <EntityRejectedSection
          rejected={rejected}
          checked={index => {
            const item = rejected[index];
            return manual.has(`${item.category}:${index}`);
          }}
          onToggle={toggleManual}
        />

        {!readOnly && rejected.length > 0 && chapterContent.trim() ? (
          <div className="rounded-xl border border-border bg-card p-3">
            <p className="text-2xs leading-snug text-muted-foreground">
              В чат-режиме можно не подтверждать записи вручную: скопируйте промпт ремонта,
              вставьте его в тот же чат и верните точные цитаты.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-2 rounded-xl"
              data-testid="entity-quote-repair-copy"
              onClick={async () => {
                const ok = await copyTextToClipboard(
                  buildQuoteRepairPrompt(chapterContent, rejected)
                );
                setRepairCopied(ok);
              }}
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" />
              {repairCopied ? 'Промпт скопирован' : 'Скопировать промпт ремонта'}
            </Button>
          </div>
        ) : null}
      </div>
    </ModalShell>
  );
};
