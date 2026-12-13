import React, { useEffect, useMemo, useState } from 'react';
import { CritiqueResult } from '../../types/agent';
import type { RevisionImpact } from '../../types/revision';
import type { RevisionBudgetReport } from '../../utils/revisionBudget';
import type { ProseQualityDelta } from '../../utils/proseQuality/compare';
import type { RevisionIntegrityReport } from '../../utils/revisionIntegrity';
import type { RevisionPatch } from '../../utils/patchApplier';
import {
  defaultPatchSelection,
  triageRevisionPatches,
} from '../../utils/revisionTriage';
import { qualityBreakdown, qualityDelta, QUALITY_DROP_THRESHOLD } from '../../utils/quality';
import { wordsLabel } from '../../utils/pluralize';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { SELECTABLE_ROW, selectableRowClass } from '../ui/selection';
import { cn } from '@/lib/utils';
import {
  Wand2,
  ArrowRight,
  TrendingUp,
  Minus,
  AlertTriangle,
  Check,
  Undo2,
  FileText,
  ChevronDown,
  Info,
  RefreshCcw,
  ListChecks,
  ShieldAlert,
} from 'lucide-react';

interface RevisionComparisonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentName: string;
  chapterTitle: string;
  originalText: string;
  revisedText: string;
  /** Оценки критика до/после. Отсутствуют, если гейт качества ревизии выключен. */
  beforeQuality?: CritiqueResult;
  afterQuality?: CritiqueResult;
  /** Принять ревизию: текст заменяется, оригинал уходит в архив версий. */
  onAccept: () => void;
  /** Оставить оригинал: текст не меняется. */
  onKeep: () => void;
  /**
   * Счётчики правок: «правки: N · применено N · не найдено M». Отсутствуют у
   * старых входов — тогда плашка не рисуется.
   */
  stats?: {
    patches: number;
    applied: number;
    failed: number;
    truncated: boolean;
    fullRewrite: boolean;
  };
  /**
   * «Переписать целиком» — единственный явный вход в полную регенерацию. Без
   * него кнопка не показывается: сам по себе этот вызов больше нигде не случается.
   */
  onFullRewrite?: () => void;
  /** Применённые патчи: из них собирается вариант C — выборочное применение. */
  patches?: RevisionPatch[];
  /** Проверка целостности: P1-предупреждения, которые не блокируют запись. */
  integrity?: RevisionIntegrityReport;
  /** P0-нарушение: принятие требует явного подтверждения. */
  integrityBlocked?: boolean;
  /** Бюджет ревизии: объясняет, почему ответ стал предложением. */
  budget?: RevisionBudgetReport;
  /** Детерминированные симптомы прозы «до/после». */
  prose?: ProseQualityDelta;
  /** Вариант C: применить только выбранные патчи (индексы исходного списка). */
  onApplyPatches?: (indexes: number[]) => void;
}

const IMPACT_TONE: Record<RevisionImpact, string> = {
  P0: 'bg-danger/15 text-danger',
  P1: 'bg-warning/15 text-warning',
  P2: 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400',
  P3: 'bg-zinc-100 text-zinc-400 dark:bg-zinc-800 dark:text-zinc-500',
};

const ImpactBadge: React.FC<{ impact: RevisionImpact }> = ({ impact }) => (
  <span
    className={cn(
      'inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-2xs font-bold tabular-nums',
      IMPACT_TONE[impact]
    )}
    title={
      impact === 'P0'
        ? 'Факт или непрерывность'
        : impact === 'P1'
          ? 'Смысл или логика сцены'
          : impact === 'P2'
            ? 'Стиль и темп'
            : 'Вкус, на смысл не влияет'
    }
  >
    {impact}
  </span>
);

function clip(value: string, max = 96): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function wordCount(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

const METRICS: Array<{
  key: 'pacing' | 'dialogue' | 'emotional';
  label: string;
  score: (c: CritiqueResult) => number;
}> = [
  { key: 'pacing', label: 'Динамика и темп', score: c => c.pacingScore },
  { key: 'dialogue', label: 'Диалоги и речь', score: c => c.dialogueScore },
  { key: 'emotional', label: 'Эмоции и накал', score: c => c.emotionalImpactScore },
];

export const RevisionComparisonDialog: React.FC<RevisionComparisonDialogProps> = ({
  open,
  onOpenChange,
  agentName,
  chapterTitle,
  originalText,
  revisedText,
  beforeQuality,
  afterQuality,
  onAccept,
  onKeep,
  stats,
  onFullRewrite,
  patches,
  integrity,
  integrityBlocked,
  budget,
  prose,
  onApplyPatches,
}) => {
  const [showText, setShowText] = useState(false);
  const [showPatches, setShowPatches] = useState(false);
  const [patchSel, setPatchSel] = useState<Set<number>>(new Set());

  const triagedPatches = useMemo(() => triageRevisionPatches(patches ?? []), [patches]);

  // По умолчанию отмечены только P0/P1: вариант C не должен превращаться во
  // второе «принять всё», иначе режим 20/80 снова станет переписыванием.
  useEffect(() => {
    if (!open) return;
    setPatchSel(new Set(defaultPatchSelection(triagedPatches)));
  }, [open, triagedPatches]);

  const togglePatch = (index: number) => {
    setPatchSel(previous => {
      const next = new Set(previous);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const hasQuality = !!beforeQuality && !!afterQuality;

  const delta = useMemo(
    () => (hasQuality ? qualityDelta(beforeQuality!, afterQuality!) : null),
    [hasQuality, beforeQuality, afterQuality]
  );
  const before = useMemo(() => (beforeQuality ? qualityBreakdown(beforeQuality) : null), [beforeQuality]);
  const after = useMemo(() => (afterQuality ? qualityBreakdown(afterQuality) : null), [afterQuality]);

  const originalWords = wordCount(originalText);
  const revisedWords = wordCount(revisedText);
  const wordDiff = revisedWords - originalWords;
  const wordPercent = originalWords > 0 ? Math.round((wordDiff / originalWords) * 100) : 0;

  const isWorse = delta?.verdict === 'worse';
  const isBetter = delta?.verdict === 'better';

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="3xl"
      bodyClassName="scrollbar-soft"
      icon={<Wand2 className="h-5 w-5" />}
      title="Сравнение ревизии"
      description={
        <>
          {agentName} · Глава:{' '}
          <strong className="text-zinc-700 dark:text-zinc-300">{chapterTitle}</strong>
        </>
      }
    >

        {/* Вердикт гейта качества (только когда гейт включён) */}
        {hasQuality && delta && (
          <div
            className={cn(
              'flex items-start gap-2.5 rounded-2xl border p-3.5 text-xs leading-relaxed',
              isWorse
                ? 'border-warning/25 bg-warning/10 text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning'
                : isBetter
                ? 'border-success/25 bg-success/10 text-success dark:border-success/30 dark:bg-success/15 dark:text-success'
                : 'border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300'
            )}
          >
            {isWorse ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            ) : isBetter ? (
              <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            ) : (
              <Minus className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            )}
            <span>
              {isWorse ? (
                <>
                  Сводный индекс просел на{' '}
                  <strong className="tabular-nums">{Math.abs(delta.delta)}</strong> из 100 (порог {QUALITY_DROP_THRESHOLD}).
                  Рекомендуем оставить оригинал — ревизия ухудшила текст.
                </>
              ) : isBetter ? (
                <>
                  Сводный индекс вырос на{' '}
                  <strong className="tabular-nums">+{delta.delta}</strong> из 100. Ревизию стоит принять.
                </>
              ) : (
                <>
                  Качество в пределах погрешности (Δ {delta.delta > 0 ? '+' : ''}
                  {delta.delta} из 100). Обе версии сопоставимы — выбирайте по вкусу.
                </>
              )}
            </span>
          </div>
        )}

        {!hasQuality && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span>
              Проверка качества ревизии выключена — оценки критика не сравнивались. Сравните текст
              вручную и решите, принять ли ревизию. Включить гейт можно в «Настройках API».
            </span>
          </div>
        )}

        {/*
          Что именно сделала ревизия. Без этой строки диалог не отличал «семь
          точечных правок» от «модель переписала главу целиком», а это разные
          риски для текста.
        */}
        {stats && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span>
              {stats.fullRewrite ? (
                <>Глава переписана целиком по вашему выбору — проверьте её перед принятием.</>
              ) : (
                <>
                  Правки: <strong className="tabular-nums">{stats.patches}</strong> · применено{' '}
                  <strong className="tabular-nums">{stats.applied}</strong>
                  {stats.failed > 0 && (
                    <>
                      {' '}
                      · не найдено <strong className="tabular-nums">{stats.failed}</strong>
                    </>
                  )}
                  . Полная перегенерация не выполнялась.
                </>
              )}
              {stats.truncated && ' Правок было больше лимита — применены первые 40.'}
            </span>
          </div>
        )}

        {/* Целостность: P1-предупреждения видны до принятия. P0 сюда не доходит —
            решение «писать ли» отклоняет его до открытия диалога. */}
        {integrity && integrity.issues.length > 0 && (
          <div
            className={cn(
              'rounded-2xl border p-3.5 text-xs leading-relaxed',
              integrityBlocked
                ? 'border-danger/25 bg-danger/10 text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger'
                : 'border-warning/25 bg-warning/10 text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning'
            )}
          >
            <div className="mb-1 flex items-center gap-1.5 text-2xs font-bold uppercase tracking-wider">
              <ShieldAlert className="h-3.5 w-3.5" /> Целостность
            </div>
            <ul className="space-y-1.5">
              {integrity.issues.map((issue, index) => (
                <li key={index} className="flex items-start gap-2">
                  <ImpactBadge impact={issue.severity} />
                  <span>
                    {issue.message}
                    {issue.quote && (
                      <span className="mt-0.5 block text-2xs italic opacity-80">
                        «{clip(issue.quote, 160)}»
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {integrityBlocked && (
              <p className="mt-2 text-2xs font-semibold">
                Обычное принятие заблокировано: подтвердите «применить всё равно» — причина уйдёт в
                журнал прогона.
              </p>
            )}
          </div>
        )}

        {/* Бюджет: превышение не запрет, а причина, по которой автор видит предложение. */}
        {budget?.overBudget && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span>
              Бюджет ревизии превышен: {budget.reasons.join('; ')}. Это не запрет — сравните
              объём и примите решение.
            </span>
          </div>
        )}

        {/* Детерминированная проверка прозы: даже при хорошей оценке критика
            ревизия могла добавить сравнений и клише. Это предупреждение. */}
        {prose && (
          <div
            className={cn(
              'flex items-start gap-2.5 rounded-2xl border p-3.5 text-xs leading-relaxed',
              prose.worse
                ? 'border-warning/25 bg-warning/10 text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning'
                : 'border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300'
            )}
          >
            {prose.worse ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            )}
            <span>
              Проза: замечаний {prose.beforeIssues} → {prose.afterIssues} · сравнений{' '}
              {prose.beforeSimilesPer1000Words} → {prose.afterSimilesPer1000Words} на 1 000 слов.
              {prose.worse
                ? ' Ревизия добавила симптомов — проверьте, не перекручен ли текст.'
                : prose.improved
                  ? ' Симптомов стало меньше.'
                  : ''}
            </span>
          </div>
        )}

        <div className="space-y-4">
          {hasQuality && delta && before && after ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Сводный индекс */}
              <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-3 text-center dark:border-zinc-800 dark:bg-zinc-900/50">
                <div className="text-2xs text-muted-foreground">Сводный индекс</div>
                <div className="mt-1 flex items-center justify-center gap-2 text-2xl font-black tabular-nums text-zinc-800 dark:text-zinc-100">
                  <span className="text-base font-semibold text-muted-foreground">{delta.before}</span>
                  <ArrowRight className="h-4 w-4 text-zinc-300" />
                  <span>{delta.after}</span>
                </div>
              </div>
              {/* Объём текста */}
              <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-3 text-center dark:border-zinc-800 dark:bg-zinc-900/50">
                <div className="text-2xs text-muted-foreground">Объём текста</div>
                <div className="mt-1 flex items-center justify-center gap-2 text-2xl font-black tabular-nums text-zinc-800 dark:text-zinc-100">
                  <span className="text-base font-semibold text-muted-foreground">{originalWords}</span>
                  <ArrowRight className="h-4 w-4 text-zinc-300" />
                  <span>{revisedWords}</span>
                </div>
                <div
                  className={cn(
                    'mt-0.5 text-2xs font-semibold tabular-nums',
                    wordDiff > 0 ? 'text-success' : wordDiff < 0 ? 'text-danger' : 'text-muted-foreground'
                  )}
                >
                  {wordDiff >= 0 ? '+' : ''}
                  {wordsLabel(wordDiff)} ({wordPercent >= 0 ? '+' : ''}
                  {wordPercent}%)
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-4 text-center dark:border-zinc-800 dark:bg-zinc-900/50">
              <div className="text-2xs text-muted-foreground">Объём текста</div>
              <div className="mt-1 flex items-center justify-center gap-2 text-2xl font-black tabular-nums text-zinc-800 dark:text-zinc-100">
                <span className="text-base font-semibold text-muted-foreground">{originalWords}</span>
                <ArrowRight className="h-4 w-4 text-zinc-300" />
                <span>{revisedWords}</span>
              </div>
              <div
                className={cn(
                  'mt-0.5 text-2xs font-semibold tabular-nums',
                  wordDiff > 0 ? 'text-success' : wordDiff < 0 ? 'text-danger' : 'text-muted-foreground'
                )}
              >
                {wordDiff >= 0 ? '+' : ''}
                {wordsLabel(wordDiff)} ({wordPercent >= 0 ? '+' : ''}
                {wordPercent}%)
              </div>
            </div>
          )}

          {/* Подшкалы (только при наличии оценок) */}
          {hasQuality && beforeQuality && afterQuality && before && after && (
            <div className="space-y-3 rounded-2xl border border-zinc-200/80 p-4 dark:border-zinc-800">
              {METRICS.map(metric => {
                const beforeScore = metric.score(beforeQuality);
                const afterScore = metric.score(afterQuality);
                const beforeIdx = before[metric.key];
                const afterIdx = after[metric.key];
                const better = afterScore > beforeScore;
                const worse = afterScore < beforeScore;
                return (
                  <div key={metric.key} className="space-y-1.5">
                    <div className="flex items-center justify-between text-2xs">
                      <span className="font-medium text-zinc-600 dark:text-zinc-300">{metric.label}</span>
                      <span className="flex items-center gap-1.5 tabular-nums text-muted-foreground">
                        <span className="text-muted-foreground">{beforeScore}/10</span>
                        <ArrowRight className="h-3.5 w-3.5 text-zinc-300" />
                        <span
                          className={cn(
                            'font-semibold',
                            better ? 'text-success' : worse ? 'text-danger' : 'text-zinc-600 dark:text-zinc-300'
                          )}
                        >
                          {afterScore}/10
                        </span>
                      </span>
                    </div>
                    <div className="relative h-2 rounded-full bg-zinc-100 dark:bg-zinc-800">
                      <div
                        className={cn(
                          'absolute inset-y-0 left-0 rounded-full',
                          better ? 'bg-success' : worse ? 'bg-danger' : 'bg-primary'
                        )}
                        style={{ width: `${afterIdx}%` }}
                      />
                      <div
                        className="absolute -inset-y-0.5 w-0.5 rounded bg-zinc-400 dark:bg-zinc-500"
                        style={{ left: `${beforeIdx}%` }}
                        title="Уровень до ревизии"
                      />
                    </div>
                  </div>
                );
              })}
              <div className="pt-0.5 text-2xs text-muted-foreground">
                Столбик — уровень после ревизии, серая метка — исходный уровень.
              </div>
            </div>
          )}

          {/* Сравнение текста */}
          <div>
            <button
              onClick={() => setShowText(v => !v)}
              className="flex w-full items-center justify-between rounded-2xl border border-zinc-200/80 px-3.5 py-2.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900/50"
            >
              <span className="flex items-center gap-2">
                <FileText className="h-3.5 w-3.5 text-primary" />
                {showText ? 'Скрыть сравнение текста' : 'Открыть сравнение текста'}
              </span>
              <ChevronDown className={cn('h-4 w-4 transition-transform', showText && 'rotate-180')} />
            </button>

            {showText && (
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/50 p-3 dark:border-zinc-800 dark:bg-zinc-900/40">
                  <div className="mb-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Оригинал ({originalWords} сл.)
                  </div>
                  <div className="max-h-64 overflow-y-auto whitespace-pre-wrap font-serif text-xs leading-relaxed text-zinc-700 scrollbar-soft dark:text-zinc-300">
                    {originalText}
                  </div>
                </div>
                <div className="rounded-2xl border border-primary/25 bg-primary/10 p-3 dark:border-primary/30 dark:bg-primary/15">
                  <div className="mb-1.5 text-2xs font-semibold uppercase tracking-wider text-primary">
                    Ревизия ({revisedWords} сл.)
                  </div>
                  <div className="max-h-64 overflow-y-auto whitespace-pre-wrap font-serif text-xs leading-relaxed text-zinc-700 scrollbar-soft dark:text-zinc-300">
                    {revisedText}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Вариант C: патчи по отдельности. Это не «принять всё с фильтром», а
            осознанный выбор автора — поэтому по умолчанию отмечены только P0/P1. */}
        {showPatches && triagedPatches.length > 0 && onApplyPatches && (
          <div className="space-y-2 rounded-2xl border border-zinc-200/80 p-3.5 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-700 dark:text-zinc-300">
                <ListChecks className="h-3.5 w-3.5 text-primary" /> Выборочное применение
              </div>
              <span className="text-2xs tabular-nums text-muted-foreground">
                выбрано {patchSel.size} из {triagedPatches.length}
              </span>
            </div>
            <p className="text-2xs leading-snug text-muted-foreground">
              По умолчанию отмечены только P0/P1. P2/P3 — стиль и вкус: включайте, если
              правка действительно нужна.
            </p>
            <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1 scrollbar-soft">
              {triagedPatches.map(item => {
                const checked = patchSel.has(item.index);
                return (
                  <label
                    key={item.index}
                    className={cn(
                      'flex cursor-pointer items-start gap-2 p-2.5',
                      SELECTABLE_ROW,
                      selectableRowClass(checked)
                    )}
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => togglePatch(item.index)}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="min-w-0 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <ImpactBadge impact={item.impact} />
                        <span className="font-medium">{item.patch.reason ?? 'Без причины'}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-2xs text-muted-foreground line-through">
                        {clip(item.patch.find)}
                      </span>
                      <span className="mt-0.5 block text-2xs text-zinc-600 dark:text-zinc-300">
                        {clip(item.patch.replace)}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPatchSel(new Set(defaultPatchSelection(triagedPatches)))}
                className="rounded-xl text-xs"
              >
                Только P0/P1
              </Button>
              <Button
                size="sm"
                onClick={() => onApplyPatches([...patchSel])}
                disabled={patchSel.size === 0}
                className="rounded-xl text-xs font-semibold text-primary-foreground"
              >
                Применить выбранные ({patchSel.size})
              </Button>
            </div>
          </div>
        )}

        {/* Действия */}
        <div className="flex flex-col-reverse items-stretch gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between [&>button]:shrink-0">
          <Button
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="rounded-xl text-xs text-muted-foreground hover:text-zinc-800 dark:hover:text-zinc-100"
          >
            Закрыть без изменений
          </Button>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end [&>button]:shrink-0">
            {triagedPatches.length > 0 && onApplyPatches && (
              <Button
                variant="outline"
                onClick={() => setShowPatches(value => !value)}
                className="gap-1.5 rounded-xl text-xs"
              >
                <ListChecks className="h-3.5 w-3.5" />
                {showPatches ? 'Скрыть правки' : `Выборочно (${patchSel.size})`}
              </Button>
            )}
            {/*
              Явный вход в полную регенерацию: раньше она происходила сама при
              промахе якорей, за спиной автора и без сравнения.
            */}
            {onFullRewrite && !stats?.fullRewrite && (
              <Button
                variant="outline"
                onClick={onFullRewrite}
                className="gap-1.5 rounded-xl text-xs"
              >
                <RefreshCcw className="h-3.5 w-3.5" />
                Переписать целиком
              </Button>
            )}
            <Button
              variant="outline"
              onClick={onKeep}
              className={cn(
                'gap-1.5 rounded-xl text-xs',
                isWorse && 'border-warning/25 bg-warning/10 text-warning hover:bg-warning/90 hover:text-warning-foreground dark:hover:text-warning-foreground dark:border-warning/30 dark:bg-warning/15 dark:text-warning dark:hover:bg-warning/90 dark:hover:text-warning-foreground'
              )}
            >
              <Undo2 className="h-3.5 w-3.5" />
              Оставить оригинал
            </Button>
            <Button
              onClick={onAccept}
              className={cn(
                'gap-1.5 rounded-xl text-xs font-semibold text-primary-foreground',
                integrityBlocked
                  ? // design-allow: подтверждение разрушающего действия — danger, не состояние
                    'bg-danger hover:bg-danger/90'
                  : isWorse
                    ? 'bg-zinc-500 hover:bg-zinc-600'
                    : 'bg-primary hover:bg-primary/90'
              )}
            >
              <Check className="h-4 w-4" />
              {integrityBlocked ? 'Применить всё равно' : 'Принять ревизию'}
            </Button>
          </div>
        </div>
    </ModalShell>
  );
};
