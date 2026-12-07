import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chapter } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { Textarea } from '../ui/textarea';
import { Button } from '../ui/button';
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
  const [draft, setDraft] = useState(chapter.plan || '');
  const sectionRef = useRef<HTMLDivElement>(null);

  // Синхронизация при смене главы, генерации Архитектором или переносе задач.
  useEffect(() => {
    setDraft(chapter.plan || '');
  }, [chapter.id, chapter.plan]);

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

  const openDialog = () => {
    setDraft(plan);
    setIsDialogOpen(true);
  };

  const handleSave = () => {
    updateChapterPlan(chapter.id, draft);
    setIsDialogOpen(false);
  };

  return (
    <>
      <div ref={sectionRef} data-testid="chapter-plan-section" className="space-y-2.5">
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
      </ModalShell>
    </>
  );
};
