import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chapter } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { SCENE_PLAN_FIELDS } from '../../types/scenePlan';
import { BEATS } from '../../types/story';
import {
  POWER_SHIFTS,
  SCENE_PLAN_FIELD_MAX,
  type PowerShift,
  type RawScenePlan,
  normalizeScenePlan,
  scenePlanExtraFilled,
  scenePlanFilled,
  validateScenePlan,
} from '../../utils/scenePlan';
import { Textarea } from '../ui/textarea';
import { Button } from '../ui/button';
import { NOTES } from '../icons/semantics';
import { ReviewCommentsDialog } from './ReviewCommentsDialog';
import { openReviewComments } from '../../utils/reviewComments';
import { ModalShell } from '../ui/modal-shell';
import { cn } from '@/lib/utils';
import { countLabel } from '../../utils/pluralize';
import {
  PlanBlockIcon,
  PlanBlockSegment,
  PlanBlockTone,
  countCarriedPlanItems,
  countPlanItems,
  parseChapterPlan,
  planBlockStyle,
} from '../../utils/chapterPlan';
import {
  CircleDot,
  Compass,
  Flag,
  Lightbulb,
  ListChecks,
  Pencil,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';

interface ChapterPlanEditorProps {
  chapter: Chapter;
  /**
   * Сигнал «показать план»: после переноса идей раздел подкручивается в видимую
   * область. Значение — счётчик нажатий, чтобы повторный перенос снова
   * привлекал внимание.
   */
  focusSignal?: number;
}

const BLOCK_ICONS: Record<PlanBlockIcon, LucideIcon> = {
  flag: Flag,
  compass: Compass,
  'list-checks': ListChecks,
  lightbulb: Lightbulb,
  dot: CircleDot,
};

const POWER_SHIFT_LABELS: Record<PowerShift, string> = {
  power: 'Власть',
  trust: 'Доверие',
  knowledge: 'Знание',
};

/** Акценты блоков. Фиолетовый не используем — он закреплён за primary CTA. */
const TONE_STYLES: Record<PlanBlockTone, { card: string; chip: string; marker: string }> = {
  amber: {
    card: 'border-warning/25 bg-warning/10 dark:border-warning/30 dark:bg-warning/15',
    chip: 'bg-warning/10 text-warning dark:bg-warning/15 dark:text-warning',
    marker: 'text-warning dark:text-warning',
  },
  sky: {
    card: 'border-info/25 bg-info/10 dark:border-info/30 dark:bg-info/15',
    chip: 'bg-info/10 text-info dark:bg-info/15 dark:text-info',
    marker: 'text-info dark:text-info',
  },
  emerald: {
    card: 'border-success/25 bg-success/10 dark:border-success/30 dark:bg-success/15',
    chip: 'bg-success/10 text-success dark:bg-success/15 dark:text-success',
    marker: 'text-success dark:text-success',
  },
  indigo: {
    card: 'border-primary/25 bg-primary/10 dark:border-primary/30 dark:bg-primary/15',
    chip: 'bg-primary/10 text-primary dark:bg-primary/15 dark:text-primary',
    marker: 'text-primary dark:text-primary',
  },
  neutral: {
    card: 'border-zinc-200/80 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-900/50',
    chip: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
    marker: 'text-muted-foreground dark:text-muted-foreground',
  },
};

/** Карточка структурного блока плана: чип-заголовок, нумерованные пункты, текст. */
const PlanBlockCard: React.FC<{ segment: PlanBlockSegment }> = ({ segment }) => {
  const style = planBlockStyle(segment.labelKey);
  const tone = TONE_STYLES[style.tone];
  const Icon = BLOCK_ICONS[style.icon];

  return (
    <div data-testid="plan-block" className={cn('space-y-2 rounded-2xl border p-3.5', tone.card)}>
      <div
        className={cn(
          'inline-flex max-w-full items-center gap-1.5 rounded-lg px-2 py-1 text-2xs font-semibold',
          tone.chip
        )}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{segment.label}</span>
      </div>

      {segment.items.length > 0 && (
        <ol className="space-y-1.5">
          {segment.items.map((item, index) => (
            <li
              key={index}
              className="flex gap-2 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300"
            >
              <span className={cn('shrink-0 font-semibold tabular-nums', tone.marker)}>
                {index + 1}.
              </span>
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">{item}</span>
            </li>
          ))}
        </ol>
      )}

      {segment.body && (
        <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-700 [overflow-wrap:anywhere] dark:text-zinc-300">
          {segment.body}
        </p>
      )}
    </div>
  );
};

/**
 * План и ориентиры текущей главы — раздел правой области.
 *
 * Сам план разбирается на элементы: структурные блоки, которые добавляет
 * приложение, показываются отдельными карточками, свободный сгенерированный
 * план — единым текстом. «Править» открывает правку как есть, без разбора —
 * чтобы правка была предсказуемой.
 */
export const ChapterPlanEditor: React.FC<ChapterPlanEditorProps> = ({ chapter, focusSignal = 0 }) => {
  const updateChapterPlan = useBookStore(state => state.updateChapterPlan);

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [draft, setDraft] = useState(chapter.plan || '');
  const [sceneDraft, setSceneDraft] = useState<RawScenePlan>({});
  const sectionRef = useRef<HTMLDivElement>(null);
  /** Какая глава открыта в диалоге: чужие записи её черновик не перетирают. */
  const dialogChapterRef = useRef<string | null>(null);

  // Синхронизация при смене главы, генерации Архитектором или переносе задач.
  // Пока диалог открыт на этой же главе, внешние записи не трогают черновик:
  // иначе фоновая генерация затирала бы набранное, и «Отмена» не помогала.
  useEffect(() => {
    if (isDialogOpen && dialogChapterRef.current === chapter.id) return;
    setDraft(chapter.plan || '');
    setSceneDraft(chapter.scenePlan ? { ...chapter.scenePlan } : {});
  }, [chapter.id, chapter.plan, chapter.scenePlan, isDialogOpen]);

  // Сигнал «показать план» приходит после переноса идей: раздел уже открыт
  // панелью, поэтому остаётся подкрутить его в видимую область.
  useEffect(() => {
    if (focusSignal <= 0) return;
    sectionRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [focusSignal]);

  const plan = chapter.plan || '';
  const segments = useMemo(() => parseChapterPlan(plan), [plan]);
  // Чип считает пункты, а не блоки: кнопка переноса обещает N идей, и число
  // в шапке секции должно совпадать с ним.
  const itemCount = useMemo(() => countPlanItems(segments), [segments]);
  const carriedCount = useMemo(() => countCarriedPlanItems(segments), [segments]);
  const scenePreview = useMemo(() => normalizeScenePlan(sceneDraft), [sceneDraft]);
  const sceneGaps = useMemo(() => validateScenePlan(scenePreview), [scenePreview]);
  const sceneFilled = scenePlanFilled(scenePreview);
  const sceneExtraFilled = scenePlanExtraFilled(chapter.scenePlan);
  const sceneHasP0 = sceneGaps.some(issue => issue.severity === 'P0');
  const openComments = openReviewComments(chapter.reviewComments).length;

  const openDialog = () => {
    setDraft(plan);
    // Карточка тоже сбрасывается к книге: «Отмена» не пишет в стор, и без
    // этого повторное открытие сохраняло бы отменённые правки сцены.
    setSceneDraft(chapter.scenePlan ? { ...chapter.scenePlan } : {});
    dialogChapterRef.current = chapter.id;
    setIsDialogOpen(true);
  };

  const handleSave = () => {
    updateChapterPlan(chapter.id, draft, normalizeScenePlan(sceneDraft));
    setIsDialogOpen(false);
  };

  return (
    <>
      <div ref={sectionRef} data-testid="chapter-plan-section" className="space-y-2.5">
        {chapter.planStale && (
          <p
            data-testid="chapter-plan-stale"
            className="rounded-lg border border-warning/30 bg-warning/10 p-2.5 text-2xs leading-relaxed text-warning"
          >
            План устарел после разделения главы — проверьте и обновите его.
          </p>
        )}
        {/* Строка действий раздела: счётчик ориентиров и правка плана. Раньше это
            была шапка сворачиваемой секции — теперь раздел один на панель, и
            счётчик живёт рядом с действием, а не над пустым местом. */}
        <div className="flex items-center justify-between gap-2">
          {itemCount > 0 ? (
            <span
              data-testid="chapter-plan-item-count"
              title={
                carriedCount > 0
                  ? `${countLabel(itemCount, ['ориентир', 'ориентира', 'ориентиров'])} всего, из них ${carriedCount} перенесено из идей`
                  : `${countLabel(itemCount, ['ориентир', 'ориентира', 'ориентиров'])} в плане`
              }
              className="min-w-0 truncate text-2xs tabular-nums text-muted-foreground"
            >
              {countLabel(itemCount, ['ориентир', 'ориентира', 'ориентиров'])}
            </span>
          ) : (
            <span className="text-2xs text-muted-foreground">План пока не задан</span>
          )}
          <div className="flex shrink-0 items-center gap-1">
            {(openComments > 0 || (chapter.content || '').trim().length > 0) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setCommentsOpen(true)}
                title="Открыть комментарии"
                aria-label="Открыть комментарии"
                data-testid="chapter-plan-comments"
                className="h-7 gap-1 rounded-lg px-2 text-2xs text-muted-foreground hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <NOTES className="h-3.5 w-3.5" />
                {openComments}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={openDialog}
              title="Редактировать план"
              aria-label="Редактировать план"
              data-testid="chapter-plan-edit"
              className="h-7 shrink-0 gap-1 rounded-lg px-2 text-2xs text-muted-foreground hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <Pencil className="h-3.5 w-3.5" />
              Править
            </Button>
          </div>
        </div>

        {plan.trim() ? (
          <div className="space-y-2.5">
            {segments.map(segment =>
              segment.kind === 'body' ? (
                <p
                  key={segment.id}
                  className="whitespace-pre-wrap break-words rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-3.5 text-xs leading-relaxed text-zinc-600 [overflow-wrap:anywhere] dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300"
                >
                  {segment.text}
                </p>
              ) : (
                <PlanBlockCard key={segment.id} segment={segment} />
              )
            )}
          </div>
        ) : (
          <blockquote className="rounded-2xl bg-zinc-50 p-3.5 text-xs leading-relaxed text-muted-foreground dark:bg-zinc-800/40">
            Плана пока нет — нажмите «Править» или запустите «Архитектора сюжета».
          </blockquote>
        )}

        {chapter.scenePlan && (scenePlanFilled(chapter.scenePlan) > 0 || sceneExtraFilled > 0) && (
          <div
            data-testid="scene-plan-summary"
            className="rounded-2xl border border-primary/25 bg-zinc-50 p-3.5 text-xs dark:border-primary/30 dark:bg-zinc-900/50"
          >
            <div className="mb-1 text-2xs font-semibold uppercase tracking-wider text-primary">
              Карточка сцены · {scenePlanFilled(chapter.scenePlan)} из {SCENE_PLAN_FIELDS.length}
              {sceneExtraFilled > 0 ? ` · разнообразие ${sceneExtraFilled}/3` : ''}
            </div>
            <ul className="space-y-1">
              {SCENE_PLAN_FIELDS.filter(field => (chapter.scenePlan?.[field.key] || '').trim()).map(
                field => (
                  <li key={field.key} className="leading-relaxed text-zinc-700 dark:text-zinc-300">
                    <span className="font-semibold">{field.label}:</span>{' '}
                    {chapter.scenePlan?.[field.key]}
                  </li>
                )
              )}
              {chapter.scenePlan.beat && (
                <li
                  data-testid="scene-plan-summary-beat"
                  className="leading-relaxed text-zinc-700 dark:text-zinc-300"
                >
                  <span className="font-semibold">Тип сцены:</span> {chapter.scenePlan.beat}
                </li>
              )}
              {chapter.scenePlan.uniqueAction && (
                <li
                  data-testid="scene-plan-summary-unique-action"
                  className="leading-relaxed text-zinc-700 dark:text-zinc-300"
                >
                  <span className="font-semibold">Уникальное действие:</span>{' '}
                  {chapter.scenePlan.uniqueAction}
                </li>
              )}
              {chapter.scenePlan.powerShift && (
                <li
                  data-testid="scene-plan-summary-power-shift"
                  className="leading-relaxed text-zinc-700 dark:text-zinc-300"
                >
                  <span className="font-semibold">Что меняется:</span>{' '}
                  {POWER_SHIFT_LABELS[chapter.scenePlan.powerShift]}
                </li>
              )}
            </ul>
          </div>
        )}
      </div>

      <ModalShell
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        size="lg"
        title={
          <span className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            План и ориентиры главы {chapter.number}
          </span>
        }
        description="Ключевые события, конфликт и результат главы. Сюда же попадают перенесённые идеи и итоги прошлой главы."
        footer={
          <>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)} className="rounded-xl text-xs">
              Отмена
            </Button>
            <Button
              onClick={handleSave}
              className="rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Сохранить
            </Button>
          </>
        }
      >
        <Textarea
          value={draft}
          onChange={e => setDraft(e.target.value)}
          rows={10}
          autoFocus
          placeholder="Ключевые события, конфликт и результат главы…"
          className="rounded-2xl border-zinc-200/80 bg-zinc-50/70 text-xs leading-relaxed dark:border-zinc-800 dark:bg-zinc-900/50"
        />

        <p className="text-2xs leading-snug text-muted-foreground">
          Сохраняются абзацы и структура записей («Итог прошлой главы:», нумерованные ориентиры).
        </p>

        <div className="space-y-2 border-t border-zinc-200/80 pt-3 dark:border-zinc-800">
          <div>
            <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Карточка сцены
            </div>
            <p className="text-2xs leading-snug text-muted-foreground">
              Цель, препятствие, поворот, решение и цена. Пустые поля не сохраняются;
              заполненная карточка остаётся вместе с планом главы. Тип сцены, уникальное
              действие и «что меняется» тоже правятся здесь.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="block text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
                Тип сцены (beat)
              </span>
              <select
                value={sceneDraft.beat || ''}
                onChange={event =>
                  setSceneDraft(previous => ({ ...previous, beat: event.target.value }))
                }
                data-testid="scene-plan-beat"
                className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/70 px-2 py-1.5 text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300"
              >
                <option value="">Не задан</option>
                {BEATS.map(beat => (
                  <option key={beat} value={beat}>
                    {beat}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
                Уникальное действие
              </span>
              <Textarea
                value={sceneDraft.uniqueAction || ''}
                onChange={event =>
                  setSceneDraft(previous => ({ ...previous, uniqueAction: event.target.value }))
                }
                rows={2}
                maxLength={SCENE_PLAN_FIELD_MAX}
                placeholder="Что герой делает впервые в этой книге"
                title={`Чего ещё не было в книге. До ${SCENE_PLAN_FIELD_MAX} знаков.`}
                data-testid="scene-plan-unique-action"
                className="resize-y rounded-xl border-zinc-200/80 bg-zinc-50/70 text-2xs leading-relaxed dark:border-zinc-800 dark:bg-zinc-900/50"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
                Что меняется
              </span>
              <select
                value={sceneDraft.powerShift || ''}
                onChange={event =>
                  setSceneDraft(previous => ({ ...previous, powerShift: event.target.value }))
                }
                data-testid="scene-plan-power-shift"
                className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/70 px-2 py-1.5 text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300"
              >
                <option value="">Не задано</option>
                {POWER_SHIFTS.map(value => (
                  <option key={value} value={value}>
                    {POWER_SHIFT_LABELS[value]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p
            data-testid="scene-plan-status"
            className={cn(
              'text-2xs leading-snug',
              sceneHasP0 ? 'text-warning dark:text-warning' : 'text-muted-foreground'
            )}
          >
            {sceneFilled === 0
              ? 'Карточка пока пуста: сцена без цели, поворота и цены не проверяется — это не блокер.'
              : `${sceneFilled} из ${SCENE_PLAN_FIELDS.length}${
                  sceneHasP0
                    ? ` · без P0-полей план-гейт не пропустит: ${sceneGaps
                        .filter(issue => issue.severity === 'P0')
                        .map(
                          issue =>
                            SCENE_PLAN_FIELDS.find(field => field.key === issue.key)?.label ??
                            issue.key
                        )
                        .join(', ')}`
                    : ' · карточка проходит план-гейт'
                }`}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {SCENE_PLAN_FIELDS.map(field => (
              <label key={field.key} className="space-y-1">
                <span className="block text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
                  {field.label}
                </span>
                <Textarea
                  value={sceneDraft[field.key] || ''}
                  onChange={event =>
                    setSceneDraft(previous => ({ ...previous, [field.key]: event.target.value }))
                  }
                  rows={2}
                  maxLength={SCENE_PLAN_FIELD_MAX}
                  placeholder={field.placeholder}
                  title={`${field.hint} До ${SCENE_PLAN_FIELD_MAX} знаков.`}
                  data-testid={`scene-plan-${field.key}`}
                  className="resize-y rounded-xl border-zinc-200/80 bg-zinc-50/70 text-2xs leading-relaxed dark:border-zinc-800 dark:bg-zinc-900/50"
                />
              </label>
            ))}
          </div>
        </div>
      </ModalShell>

      <ReviewCommentsDialog
        open={commentsOpen}
        onOpenChange={setCommentsOpen}
        chapter={chapter}
      />
    </>
  );
};
