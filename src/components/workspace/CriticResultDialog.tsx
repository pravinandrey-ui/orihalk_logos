import React, { useEffect, useMemo, useState } from 'react';
import { CritiqueResult } from '../../types/agent';
import { RevisionBrief } from '../../types/revision';
import type { ChapterRevisionOutcome } from '../../types/analysis';
import {
  parseBetaRemarks,
  parseBetaStrengths,
  parseEmotionalCurve,
  stripEmotionalCurve,
} from '../../utils/betaFeedback';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Checkbox } from '../ui/checkbox';
import { cn } from '@/lib/utils';
import {
  Star,
  CheckCircle,
  AlertCircle,
  Wand2,
  MessageSquare,
  ThumbsUp,
  Quote,
  Waves,
  Activity,
  Flag,
  Palette,
} from 'lucide-react';

interface CriticResultDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  critique: CritiqueResult | null;
  betaFeedback: string | null;
  /**
   * Подпись главы результата, если активная глава уже другая («5 · Название»):
   * «Переписать по выбранным» уходит в главу замечаний, а не в открытую.
   */
  chapterNote?: string;
  /**
   * Замечания автора к стилю этой главы («плохие» метки и заметки) — **справка**,
   * а не выбор. Они приходят из книги и уезжают ревизору блоком
   * `[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]` независимо от этого диалога, поэтому
   * чекбоксы здесь не влияли на промпт и только обещали выбор, которого нет.
   * Убрать или пометить пункт можно в разделе «Замечания и правки».
   */
  styleNotes?: string[];
  /**
   * Итог прошлой ревизии этой главы. Если он есть, оценки Критика относятся уже
   * к **переписанному** тексту — диалог говорит это прямо и показывает «до/после»,
   * а не делает вид, что оценка про исходный текст.
   */
  revisionOutcome?: ChapterRevisionOutcome | null;
  onApplyRevision?: (brief: RevisionBrief) => void;
  isRevising?: boolean;
}

function toggleIndex(set: Set<number>, index: number): Set<number> {
  const next = new Set(set);
  if (next.has(index)) next.delete(index);
  else next.add(index);
  return next;
}

export const CriticResultDialog: React.FC<CriticResultDialogProps> = ({
  open,
  onOpenChange,
  critique,
  betaFeedback,
  chapterNote,
  styleNotes,
  revisionOutcome,
  onApplyRevision,
  isRevising,
}) => {
  const weaknesses = useMemo(() => critique?.weaknesses || [], [critique]);
  const suggestions = useMemo(() => critique?.concreteSuggestions || [], [critique]);
  const stylePoints = useMemo(() => styleNotes || [], [styleNotes]);
  // Служебная эмоциональная кривая — отдельный блок для чтения; в «паспорт правок»
  // (нумерованные пункты) она попадать не должна.
  const betaText = useMemo(() => stripEmotionalCurve(betaFeedback), [betaFeedback]);
  const curve = useMemo(() => parseEmotionalCurve(betaFeedback), [betaFeedback]);
  // В чекбоксы идут ТОЛЬКО замечания: похвала не дефект и не пункт правки.
  const betaPoints = useMemo(() => parseBetaRemarks(betaFeedback), [betaFeedback]);
  const betaStrengths = useMemo(() => parseBetaStrengths(betaFeedback), [betaFeedback]);
  const planGaps = useMemo(() => critique?.planCompliance || [], [critique]);

  const curveSteps = curve
    ? [
        {
          label: 'Начало',
          text: curve.beginning,
          Icon: Waves,
          tone: 'border-primary/25 text-primary dark:border-primary/30 dark:text-primary',
        },
        {
          label: 'Середина',
          text: curve.middle,
          Icon: Activity,
          tone: 'border-primary/25 text-primary dark:border-primary/30 dark:text-primary',
        },
        {
          label: 'Конец',
          text: curve.end,
          Icon: Flag,
          tone: 'border-danger/25 text-danger dark:border-danger/30 dark:text-danger',
        },
      ]
    : [];

  const [weakSel, setWeakSel] = useState<Set<number>>(new Set());
  const [sugSel, setSugSel] = useState<Set<number>>(new Set());
  const [betaSel, setBetaSel] = useState<Set<number>>(new Set());

  // По умолчанию отмечено всё.
  useEffect(() => {
    if (!open) return;
    setWeakSel(new Set(weaknesses.map((_, i) => i)));
    setSugSel(new Set(suggestions.map((_, i) => i)));
    setBetaSel(new Set(betaPoints.map((_, i) => i)));
  }, [open, weaknesses, suggestions, betaPoints]);

  if (!critique && !betaFeedback && stylePoints.length === 0) return null;

  const selectedCount = weakSel.size + sugSel.size + betaSel.size;

  const handleRunReviser = () => {
    if (!onApplyRevision) return;
    const brief: RevisionBrief = {
      weaknesses: weaknesses.filter((_, i) => weakSel.has(i)),
      suggestions: suggestions.filter((_, i) => sugSel.has(i)),
      continuityIssues: [],
      // План-дыры не выбираются галочками: «глава не сделала своего» — не вкус
      // автора, а факт. Они едут в паспорт отдельной группой приоритета.
      planGaps,
      betaPoints: betaPoints.filter((_, i) => betaSel.has(i)),
      // Авторские цитаты в паспорт не идут: их несёт блок
      // `[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]` — один факт, одно место.
      styleNotes: [],
    };
    onApplyRevision(brief);
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      icon={<Star className="h-5 w-5" />}
      iconTone="warning"
      title={critique ? 'Литературная критика и оценка' : 'Отзыв бета-читателя'}
      description={
        <>
          Отметьте замечания, которые должны попасть в ревизию текста
          {chapterNote ? (
            <span
              className="mt-0.5 block text-2xs font-normal text-muted-foreground"
              data-testid="critic-target-chapter"
            >
              Замечания относятся к главе {chapterNote}
            </span>
          ) : null}
        </>
      }
    >
        {/* Оценки ниже сняты уже с переписанного текста: говорим это прямо и
            показываем «до/после», вместо того чтобы молча выдавать их за исходные. */}
        {critique && revisionOutcome?.after !== undefined && (
          <p
            data-testid="critic-score-after-revision"
            className="my-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-2xs leading-snug text-primary dark:border-primary/30 dark:bg-primary/10 dark:text-primary"
          >
            Оценка по итоговому тексту: {revisionOutcome.after.toFixed(1)}
            {revisionOutcome.before !== undefined
              ? ` (до ревизии — ${revisionOutcome.before.toFixed(1)})`
              : ''}
          </p>
        )}

        {/* Замечания к стилю — справка, а не выбор: они уже привязаны к главе и
            уходят ревизору блоком `[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]`. Чекбоксы
            убраны: они не влияли на промпт (блок всегда содержал все цитаты). */}
        {stylePoints.length > 0 && (
          <div
            data-testid="critic-style-reference"
            className="space-y-2 p-3.5 rounded-2xl bg-info/10 dark:bg-info/15 border border-info/25 dark:border-info/30 my-2"
          >
            <div className="flex items-center gap-1.5 text-xs font-bold text-info dark:text-info">
              <Palette className="w-3.5 h-3.5" /> Замечания к стилю
            </div>
            <ul className="space-y-1.5">
              {stylePoints.map((point, i) => (
                <li key={i} className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                  <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-info" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
            <p className="text-2xs leading-snug text-info dark:text-info">
              Уйдут в ревизию из главы — убрать или пометить можно в разделе «Замечания и правки».
            </p>
          </div>
        )}

        {critique && (
          <div className="space-y-4 my-2">
            {/* Логика выставления оценок (видимая часть скрытого рассуждения) */}
            {critique.analysisSummary?.trim() && (
              <div className="p-3.5 rounded-2xl border border-warning/25 bg-warning/10 dark:border-warning/30 dark:bg-warning/15">
                <div className="mb-1 flex items-center gap-1.5 text-2xs font-bold uppercase tracking-wider text-warning dark:text-warning">
                  <Quote className="h-3.5 w-3.5" /> Логика оценки
                </div>
                <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                  {critique.analysisSummary}
                </p>
              </div>
            )}

            {/* План главы: что глава обязана была сделать по плану и не сделала.
                Без этой строки автор видел оценки, но не видел обязательств —
                и «план ↔ текст» не сверял никто. */}
            {planGaps.length > 0 && (
              <div
                data-testid="critic-plan-compliance"
                className="p-3.5 rounded-2xl border border-info/25 bg-info/10 dark:border-info/30 dark:bg-info/15"
              >
                <div className="mb-1 flex items-center gap-1.5 text-2xs font-bold uppercase tracking-wider text-info dark:text-info">
                  План главы
                </div>
                <ul className="space-y-1 pl-4 list-disc text-xs text-zinc-700 dark:text-zinc-300">
                  {planGaps.map((gap, i) => (
                    <li key={i}>{gap}</li>
                  ))}
                </ul>
                <p className="mt-1.5 text-2xs leading-snug text-info dark:text-info">
                  Обязательство плана, а не оценка вкуса: уйдёт в ревизию без выбора.
                </p>
              </div>
            )}

            {/* Оценки по 10-балльной шкале */}
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 text-center">
                <div className="text-2xs text-muted-foreground mb-1">Динамика и темп</div>
                <div className="text-2xl font-black text-primary">{critique.pacingScore}/10</div>
              </div>
              <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 text-center">
                <div className="text-2xs text-muted-foreground mb-1">Диалоги и речь</div>
                <div className="text-2xl font-black text-info">{critique.dialogueScore}/10</div>
              </div>
              <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 text-center">
                <div className="text-2xs text-muted-foreground mb-1">Эмоции и накал</div>
                <div className="text-2xl font-black text-primary">
                  {critique.emotionalImpactScore}/10
                </div>
              </div>
            </div>

            {/* Сильные стороны */}
            {critique.strengths && critique.strengths.length > 0 && (
              <div className="space-y-1.5 p-3.5 rounded-2xl bg-success/10 dark:bg-success/15 border border-success/25 dark:border-success/30">
                <div className="flex items-center gap-1.5 text-xs font-bold text-success dark:text-success">
                  <ThumbsUp className="w-3.5 h-3.5" /> Сильные стороны
                </div>
                <ul className="space-y-1 pl-4 list-disc text-xs text-zinc-600 dark:text-muted-foreground">
                  {critique.strengths.map((str, i) => (
                    <li key={i}>{str}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Слабые стороны с чекбоксами */}
            {weaknesses.length > 0 && (
              <div className="space-y-2 p-3.5 rounded-2xl bg-warning/10 dark:bg-warning/15 border border-warning/25 dark:border-warning/30">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-warning dark:text-warning">
                    <AlertCircle className="w-3.5 h-3.5" /> Зоны роста и недочёты
                  </div>
                  <button
                    onClick={() => setWeakSel(weakSel.size === weaknesses.length ? new Set() : new Set(weaknesses.map((_, i) => i)))}
                    className="text-2xs text-warning dark:text-warning underline"
                  >
                    {weakSel.size === weaknesses.length ? 'Снять все' : 'Отметить все'}
                  </button>
                </div>
                <div className="space-y-1.5">
                  {weaknesses.map((w, i) => (
                    <label
                      key={i}
                      className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer"
                    >
                      <Checkbox
                        checked={weakSel.has(i)}
                        onCheckedChange={() => setWeakSel(prev => toggleIndex(prev, i))}
                        className="mt-0.5 shrink-0"
                      />
                      <span>{w}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Конкретные советы с чекбоксами */}
            {suggestions.length > 0 && (
              <div className="space-y-2 p-3.5 rounded-2xl bg-primary/10 dark:bg-primary/15 border border-primary/25 dark:border-primary/30">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-primary dark:text-primary">
                    <CheckCircle className="w-3.5 h-3.5" /> Практические советы
                  </div>
                  <button
                    onClick={() => setSugSel(sugSel.size === suggestions.length ? new Set() : new Set(suggestions.map((_, i) => i)))}
                    className="text-2xs text-primary dark:text-primary underline"
                  >
                    {sugSel.size === suggestions.length ? 'Снять все' : 'Отметить все'}
                  </button>
                </div>
                <div className="space-y-1.5">
                  {suggestions.map((sug, i) => (
                    <label
                      key={i}
                      className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer"
                    >
                      <Checkbox
                        checked={sugSel.has(i)}
                        onCheckedChange={() => setSugSel(prev => toggleIndex(prev, i))}
                        className="mt-0.5 shrink-0"
                      />
                      <span>{sug}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {betaFeedback && (
          <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 my-2">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200">
                <MessageSquare className="w-4 h-4 text-primary" /> Отзыв бета-читателя
              </div>
              {betaPoints.length > 0 && (
                <Badge variant="outline" className="text-2xs rounded-lg">
                  Отмечено: {betaSel.size}/{betaPoints.length}
                </Badge>
              )}
            </div>

            {/* Эмоциональная кривая главы: только для чтения, без чекбоксов */}
            {curveSteps.length > 0 && (
              <div className="mb-3 rounded-2xl border border-primary/25 bg-white p-3.5 dark:border-primary/30 dark:bg-zinc-900">
                <div className="mb-3 flex items-center gap-1.5 text-2xs font-bold uppercase tracking-wider text-primary dark:text-primary">
                  <Waves className="h-3.5 w-3.5" /> Эмоциональная кривая главы
                </div>
                <div className="relative">
                  <span className="pointer-events-none absolute left-8 right-8 top-3.5 h-px bg-border" />
                  <div className="relative grid grid-cols-3 gap-3">
                    {curveSteps.map(({ label, text, Icon, tone }) => (
                      <div key={label} className="flex flex-col items-center gap-1.5 text-center">
                        <span
                          className={cn(
                            'flex h-7 w-7 items-center justify-center rounded-full border bg-white dark:bg-zinc-900',
                            tone
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                          {label}
                        </span>
                        <span className="text-2xs leading-snug text-zinc-600 dark:text-muted-foreground">
                          {text}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* «Что работает» — для чтения, без чекбоксов: похвала не дефект и в
                паспорт правок не едет. Раньше она приходила нумерованным пунктом
                отзыва и ревизия правила то, что читателю понравилось. */}
            {betaStrengths.length > 0 && (
              <div
                data-testid="beta-works"
                className="mb-2 space-y-1.5 rounded-xl border border-success/25 bg-success/10 p-2.5 dark:border-success/30 dark:bg-success/15"
              >
                <div className="text-2xs font-bold uppercase tracking-wider text-success dark:text-success">
                  Что работает
                </div>
                <ul className="space-y-1 pl-4 list-disc text-xs text-zinc-700 dark:text-zinc-300">
                  {betaStrengths.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {betaPoints.length > 0 ? (
              <div className="space-y-2">
                <div className="text-2xs font-bold uppercase tracking-wider text-warning dark:text-warning">
                  Замечания
                </div>
                {betaPoints.map((point, i) => (
                  <label
                    key={i}
                    className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 cursor-pointer"
                  >
                    <Checkbox
                      checked={betaSel.has(i)}
                      onCheckedChange={() => setBetaSel(prev => toggleIndex(prev, i))}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                      <span className="font-bold text-primary mr-1.5">#{i + 1}</span>
                      {point}
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap">
                {betaText}
              </p>
            )}
          </div>
        )}

        <div className="pt-3 flex flex-wrap items-center justify-between gap-2 [&>button]:shrink-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
            Закрыть
          </Button>

          {onApplyRevision && (
            <Button
              onClick={handleRunReviser}
              disabled={isRevising || selectedCount === 0}
              className="bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs gap-2 font-medium"
            >
              <Wand2 className="w-4 h-4" />
              {isRevising
                ? 'Переработка текста...'
                : `Переписать по выбранным (${selectedCount})`}
            </Button>
          )}
        </div>
    </ModalShell>
  );
};
