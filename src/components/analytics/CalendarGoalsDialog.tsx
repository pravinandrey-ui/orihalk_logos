// icon-allow-file: CALENDAR — иконка входа в окно и шапки самого окна, один смысл «календарь»
import React, { useEffect, useMemo, useState } from 'react';
import { CALENDAR, STREAK, GOAL } from '../icons/semantics';
import { useBookStore } from '../../stores/useBookStore';
import { useVolumePrefsStore } from '../../stores/useVolumePrefsStore';
import {
  bookVolume,
  formatCounterValue,
  type CounterFormat,
} from '../../utils/volumeCounters';
import {
  calendarDayDelta,
  calendarMonthDays,
  dailyProgress,
  goalCharsFromUnit,
  goalValueInUnit,
  localDayKey,
  periodDelta,
  writingStreak,
} from '../../utils/dailyProgress';
import {
  dailyTargetForDay,
  dailyTargetsForDays,
  goalSummary,
  isWorkingDay,
} from '../../utils/writingGoals';
import type { CalendarDayMark } from '../../types/book';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { GoalPlanEditor } from './GoalPlanEditor';
import { cn } from '@/lib/utils';

const WEEKDAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MONTH_NAMES = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];

const MARK_OPTIONS: Array<{
  id: CalendarDayMark;
  label: string;
  activeClass: string;
}> = [
  {
    id: 'weekend',
    label: 'Выходной',
    activeClass: 'border-zinc-400 bg-zinc-100 text-zinc-800 dark:border-zinc-500 dark:bg-zinc-800 dark:text-zinc-100',
  },
  {
    id: 'vacation',
    label: 'Отпуск',
    activeClass: 'border-info/50 bg-info/15 text-info dark:bg-info/20',
  },
  {
    id: 'holiday',
    label: 'Праздник',
    activeClass: 'border-warning/50 bg-warning/15 text-warning dark:bg-warning/20',
  },
];

const MARK_LABELS: Record<CalendarDayMark, string> = {
  weekend: 'выходной',
  vacation: 'отпуск',
  holiday: 'праздник',
};

function formatVolumeText(chars: number, format: CounterFormat): string {
  return formatCounterValue({ words: Math.round(chars / 6.2), chars }, format);
}

function signedVolume(chars: number, format: CounterFormat): string {
  const sign = chars > 0 ? '+' : chars < 0 ? '−' : '';
  return `${sign}${formatVolumeText(Math.abs(chars), format)}`;
}

function formatDayTitle(day: string): string {
  const parts = day.split('-');
  if (parts.length !== 3) return day;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function isNaturalWeekend(day: string): boolean {
  const date = new Date(`${day}T12:00:00`);
  const weekday = date.getDay();
  return weekday === 0 || weekday === 6;
}

function dayToneClass(
  mark: CalendarDayMark | undefined,
  naturalWeekend: boolean,
  delta: number | null,
  inMonth: boolean,
  isFuture: boolean
): string {
  if (mark === 'weekend' || (!mark && naturalWeekend)) {
    return 'border-zinc-200 bg-zinc-100/80 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-300';
  }
  if (mark === 'vacation') return 'border-info/40 bg-info/15 text-info dark:bg-info/20';
  if (mark === 'holiday') return 'border-warning/50 bg-warning/15 text-warning dark:bg-warning/20';
  if (!inMonth) return 'border-transparent text-muted-foreground/60';
  if (isFuture || delta === null || delta <= 0) return 'border-transparent text-foreground';
  if (delta >= 20_000) return 'border-primary/40 bg-primary/30 text-foreground';
  if (delta >= 8_000) return 'border-primary/35 bg-primary/20 text-foreground';
  if (delta >= 2_000) return 'border-primary/25 bg-primary/10 text-foreground';
  return 'border-transparent bg-primary/5 text-foreground';
}

/**
 * «Календарь и цели»: сегодняшний результат, серия дней, помесячный календарь
 * планирования и цели в понятных форматах. Каждый день кликабелен: можно
 * отметить выходной, отпуск или праздник и скорректировать цель на день.
 */
export const CalendarGoalsDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
}> = ({ open, onOpenChange }) => {
  const book = useBookStore(state => state.currentBook);
  const setBookGoal = useBookStore(state => state.setBookGoal);
  const setCalendarMark = useBookStore(state => state.setCalendarMark);
  const primaryFormat = useVolumePrefsStore(state => state.formats[0] ?? 'authorSheets');
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [selectedDay, setSelectedDay] = useState(() => localDayKey());
  const [dayTargetDraft, setDayTargetDraft] = useState('');
  const [dayError, setDayError] = useState<string | null>(null);
  const [goalKind, setGoalKind] = useState<'writing' | 'publication'>('writing');

  useEffect(() => {
    if (!open) return;
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setSelectedDay(localDayKey(now.getTime()));
    setDayError(null);
    setGoalKind('writing');
  }, [open]);

  const volume = useMemo(
    () => (book ? bookVolume(book.chapters) : { words: 0, chars: 0 }),
    [book]
  );
  const monthDays = useMemo(
    () => calendarMonthDays(book, viewYear, viewMonth),
    [book, viewYear, viewMonth]
  );
  const writingSummary = useMemo(
    () => (book ? goalSummary(book, book.writingGoal) : null),
    [book]
  );
  const activeGoal = book
    ? goalKind === 'writing'
      ? book.writingGoal
      : book.publicationGoal
    : undefined;
  const targetMap = useMemo(
    () => dailyTargetsForDays(book, activeGoal, monthDays.map(day => day.day)),
    [book, activeGoal, monthDays]
  );

  const selectedTarget = book
    ? targetMap[selectedDay] ?? dailyTargetForDay(book, activeGoal, selectedDay)
    : null;
  const selectedOverride = activeGoal?.dailyOverrides?.[selectedDay];

  useEffect(() => {
    if (!book || !activeGoal) {
      setDayTargetDraft('');
      return;
    }
    if (selectedTarget === null) {
      setDayTargetDraft('');
      return;
    }
    setDayTargetDraft(String(goalValueInUnit(selectedTarget, primaryFormat)).replace('.', ','));
  }, [book, activeGoal, selectedDay, selectedTarget, primaryFormat]);

  if (!book) {
    return (
      <ModalShell
        open={open}
        onOpenChange={onOpenChange}
        size="lg"
        icon={<CALENDAR className="h-5 w-5" />}
        title="Календарь и цели"
        description="Выберите книгу, чтобы увидеть её дневной прогресс."
      >
        <p className="text-xs text-muted-foreground">
          Откройте книгу в разделе «Книги» или создайте новую — календарь и цели считаются
          по выбранной книге.
        </p>
      </ModalShell>
    );
  }

  const progress = dailyProgress(book);
  const streak = writingStreak(book);
  const monthDelta = periodDelta(book, 30, Date.now());
  const selectedDelta =
    monthDays.find(day => day.day === selectedDay)?.delta ??
    calendarDayDelta(book, selectedDay);
  const selectedMark = book.calendarMarks?.[selectedDay];
  const selectedNaturalWeekend = isNaturalWeekend(selectedDay);
  const canEditDayTarget =
    Boolean(activeGoal) &&
    (activeGoal?.mode ?? 'total') !== 'total' &&
    selectedTarget !== null;
  const activeGoalKind = goalKind === 'writing' ? 'writingGoal' : 'publicationGoal';

  const goToMonth = (year: number, monthIndex: number) => {
    const normalized = new Date(year, monthIndex, 1, 12, 0, 0, 0);
    setViewYear(normalized.getFullYear());
    setViewMonth(normalized.getMonth());
    setSelectedDay(localDayKey(normalized.getTime()));
    setDayError(null);
  };

  const shiftMonth = (delta: number) => goToMonth(viewYear, viewMonth + delta);
  const shiftYear = (delta: number) => goToMonth(viewYear + delta, viewMonth);
  const goToday = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setSelectedDay(localDayKey(now.getTime()));
    setDayError(null);
  };

  const pickDay = (day: string) => {
    setSelectedDay(day);
    setDayError(null);
    const year = Number(day.slice(0, 4));
    const month = Number(day.slice(5, 7)) - 1;
    if (Number.isFinite(year) && Number.isFinite(month)) {
      if (year !== viewYear || month !== viewMonth) {
        setViewYear(year);
        setViewMonth(month);
      }
    }
  };

  const saveDayTarget = () => {
    if (!activeGoal) return;
    const numeric = Number(dayTargetDraft.replace(',', '.').replace(/\s/g, ''));
    if (!Number.isFinite(numeric) || numeric < 0) {
      setDayError('Введите неотрицательное число.');
      return;
    }
    const chars = goalCharsFromUnit(numeric, primaryFormat);
    if (!Number.isFinite(chars)) {
      setDayError('Введите число.');
      return;
    }
    setDayError(null);
    setBookGoal(activeGoalKind, {
      ...activeGoal,
      dailyOverrides: {
        ...(activeGoal.dailyOverrides ?? {}),
        [selectedDay]: chars,
      },
    });
  };

  const clearDayOverride = () => {
    if (!activeGoal) return;
    const overrides = { ...(activeGoal.dailyOverrides ?? {}) };
    delete overrides[selectedDay];
    setDayError(null);
    setBookGoal(activeGoalKind, { ...activeGoal, dailyOverrides: overrides });
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="4xl"
      icon={<CALENDAR className="h-5 w-5" />}
      title="Календарь и цели"
      description={`Прогресс книги «${book.title}»: сегодняшний результат, серия дней, календарь планирования и цели.`}
      footer={
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Готово
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/50">
            <div className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
              Сегодня
            </div>
            <div
              data-testid="goals-today"
              className="mt-1 text-base font-bold tabular-nums text-foreground"
            >
              {signedVolume(progress.delta, primaryFormat)}
            </div>
            <div className="text-2xs text-muted-foreground">чистый прирост за день</div>
          </div>
          <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/50">
            <div className="flex items-center gap-1 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
              <STREAK className="h-3 w-3" /> Серия
            </div>
            <div
              data-testid="goals-streak"
              className="mt-1 text-base font-bold tabular-nums text-foreground"
            >
              {streak} {streak === 1 ? 'день' : streak >= 2 && streak <= 4 ? 'дня' : 'дней'}
            </div>
            <div className="text-2xs text-muted-foreground">дней подряд с приростом</div>
          </div>
          <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/50">
            <div className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
              За 30 дней
            </div>
            <div
              data-testid="goals-month"
              className="mt-1 text-base font-bold tabular-nums text-foreground"
            >
              {signedVolume(monthDelta, primaryFormat)}
            </div>
            <div className="text-2xs text-muted-foreground">суммарный чистый прирост</div>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <section
            className="rounded-2xl border border-border bg-card p-4"
            data-testid="goals-calendar"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Календарь планирования</h3>
                <p className="text-2xs text-muted-foreground">
                  Нажмите на день: можно отметить выходной, отпуск или праздник и поправить цель.
                </p>
              </div>
              <button
                type="button"
                onClick={goToday}
                data-testid="calendar-today"
                className="h-7 rounded-lg border border-border bg-background px-2 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                Сегодня
              </button>
            </div>

            <div
              role="tablist"
              aria-label="Цель для календаря"
              className="mb-3 flex flex-wrap gap-1.5"
            >
              {(
                [
                  { id: 'writing' as const, label: 'Книга' },
                  { id: 'publication' as const, label: 'Публикационный фрагмент' },
                ]
              ).map(option => {
                const active = goalKind === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`calendar-goal-${option.id}`}
                    onClick={() => {
                      setGoalKind(option.id);
                      setDayError(null);
                    }}
                    className={cn(
                      'rounded-lg border px-2.5 py-1 text-2xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                      active
                        ? 'border-primary/45 bg-primary/10 text-primary'
                        : 'border-border bg-background text-muted-foreground hover:border-primary/30 hover:text-foreground'
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Предыдущий год"
                  data-testid="calendar-prev-year"
                  onClick={() => shiftYear(-1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  «
                </button>
                <button
                  type="button"
                  aria-label="Предыдущий месяц"
                  data-testid="calendar-prev-month"
                  onClick={() => shiftMonth(-1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  ‹
                </button>
              </div>
              <div
                data-testid="calendar-month-label"
                className="min-w-0 flex-1 text-center text-xs font-semibold tabular-nums text-foreground"
              >
                {MONTH_NAMES[viewMonth]} {viewYear}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Следующий месяц"
                  data-testid="calendar-next-month"
                  onClick={() => shiftMonth(1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  ›
                </button>
                <button
                  type="button"
                  aria-label="Следующий год"
                  data-testid="calendar-next-year"
                  onClick={() => shiftYear(1)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  »
                </button>
              </div>
            </div>

            <div
              aria-hidden
              className="mb-1 grid grid-cols-7 gap-1 text-center text-2xs font-medium text-muted-foreground"
            >
              {WEEKDAY_LABELS.map(label => (
                <span key={label}>{label}</span>
              ))}
            </div>
            <div
              role="group"
              aria-label={`Календарь на ${MONTH_NAMES[viewMonth]} ${viewYear}`}
              data-testid="calendar-grid"
              className="grid grid-cols-7 gap-1"
            >
              {monthDays.map(day => {
                const mark = book.calendarMarks?.[day.day];
                const naturalWeekend = isNaturalWeekend(day.day);
                const selected = selectedDay === day.day;
                const target = targetMap[day.day] ?? null;
                return (
                  <button
                    key={day.day}
                    type="button"
                    data-testid={`calendar-day-${day.day}`}
                    data-delta={day.delta ?? ''}
                    data-mark={mark ?? ''}
                    data-target={target ?? ''}
                    aria-pressed={selected}
                    aria-label={`${formatDayTitle(day.day)}${
                      mark ? ` — ${MARK_LABELS[mark]}` : ''
                    }${
                      day.delta === null
                        ? ''
                        : ` — ${signedVolume(day.delta, primaryFormat)}`
                    }${target ? ` — план ${formatVolumeText(target, primaryFormat)}` : ''}`}
                    title={`${formatDayTitle(day.day)}${
                      mark ? ` — ${MARK_LABELS[mark]}` : ''
                    }${target ? ` · план ${formatVolumeText(target, primaryFormat)}` : ''}`}
                    onClick={() => pickDay(day.day)}
                    className={cn(
                      'relative flex h-10 w-full items-center justify-center rounded-lg border text-xs transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                      dayToneClass(mark, naturalWeekend, day.delta, day.inMonth, day.isFuture),
                      !day.inMonth && !mark && 'opacity-60',
                      day.isToday && 'font-bold',
                      selected && 'ring-2 ring-primary ring-offset-1 ring-offset-card'
                    )}
                  >
                    <span>{Number(day.day.slice(8, 10))}</span>
                    {target !== null && target > 0 && (
                      <span
                        aria-hidden
                        data-testid={`calendar-day-target-mark-${day.day}`}
                        className="absolute bottom-0.5 left-1/2 h-0.5 w-5 -translate-x-1/2 rounded-full bg-primary/60"
                      />
                    )}
                    {day.delta !== null && day.delta > 0 && (
                      <span
                        aria-hidden
                        className="absolute bottom-1 right-1 h-1 w-1 rounded-full bg-primary"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {selectedDelta !== null && (
              <div
                data-testid="calendar-hover-info"
                className="mt-2 text-2xs text-muted-foreground"
              >
                {formatDayTitle(selectedDay)}: {signedVolume(selectedDelta, primaryFormat)}
                {selectedMark ? ` · ${MARK_LABELS[selectedMark]}` : ''}
                {!isWorkingDay(book, selectedDay) ? ' · нерабочий день' : ''}
              </div>
            )}

            <div
              data-testid="calendar-day-panel"
              className="mt-3 space-y-2 rounded-xl border border-border bg-background p-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  {formatDayTitle(selectedDay)}
                </span>
                <span className="text-2xs text-muted-foreground">
                  {selectedDelta === null
                    ? 'нет данных о приросте'
                    : `прирост: ${signedVolume(selectedDelta, primaryFormat)}`}
                  {selectedNaturalWeekend && !selectedMark ? ' · календарный выходной' : ''}
                </span>
              </div>

              {!activeGoal && (
                <p className="text-2xs text-muted-foreground">
                  {goalKind === 'writing'
                    ? 'Цель книги не задана — её можно поставить справа в этом окне.'
                    : 'Публикационная цель не задана — её можно поставить справа в этом окне.'}
                </p>
              )}

              {canEditDayTarget && (
                <div className="flex flex-wrap items-end gap-2 rounded-lg bg-zinc-50 p-2 dark:bg-zinc-800/40">
                  <label className="flex min-w-[min(10rem,100%)] flex-1 flex-col gap-0.5 text-2xs text-muted-foreground">
                    <span className="font-medium">
                      Цель на день{selectedOverride !== undefined ? ' (своя)' : ''}
                    </span>
                    <input
                      value={dayTargetDraft}
                      onChange={event => {
                        setDayTargetDraft(event.target.value);
                        setDayError(null);
                      }}
                      inputMode="decimal"
                      aria-label="Цель на день"
                      data-testid="calendar-day-target-input"
                      className="h-7 w-full min-w-0 rounded-lg border border-border bg-background px-2 text-xs text-foreground outline-none focus:border-primary/50"
                    />
                  </label>
                  <button
                    type="button"
                    data-testid="calendar-day-target-save"
                    onClick={saveDayTarget}
                    className="h-7 shrink-0 rounded-lg bg-primary px-2 text-2xs font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    Сохранить
                  </button>
                  {selectedOverride !== undefined && (
                    <button
                      type="button"
                      data-testid="calendar-day-target-clear"
                      onClick={clearDayOverride}
                      className="h-7 shrink-0 rounded-lg px-2 text-2xs font-medium text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground"
                    >
                      Как в плане
                    </button>
                  )}
                  {dayError && (
                    <p role="alert" className="w-full text-2xs font-medium text-danger">
                      {dayError}
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                {MARK_OPTIONS.map(option => {
                  const active = selectedMark === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`calendar-mark-${option.id}`}
                      onClick={() => setCalendarMark(selectedDay, active ? null : option.id)}
                      className={cn(
                        'rounded-lg border px-2.5 py-1 text-2xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                        active
                          ? option.activeClass
                          : 'border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground'
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
                {selectedMark && (
                  <button
                    type="button"
                    onClick={() => setCalendarMark(selectedDay, null)}
                    data-testid="calendar-mark-clear"
                    className="rounded-lg px-2 py-1 text-2xs font-medium text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground"
                  >
                    Снять отметку
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3 text-2xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded border border-zinc-300 bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800" />
                выходной
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded border border-info/40 bg-info/15" />
                отпуск
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded border border-warning/50 bg-warning/15" />
                праздник
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-5 rounded-full bg-primary/60" />
                план на день
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                был прирост
              </span>
            </div>
          </section>

          <section className="space-y-3 rounded-2xl bg-zinc-50 p-4 dark:bg-zinc-800/40">
            <div
              className="flex flex-wrap items-center justify-between gap-2 text-xs"
              data-testid="goals-book-volume"
            >
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <GOAL className="h-3.5 w-3.5 text-primary" /> Объём книги
              </span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatVolumeText(volume.chars, primaryFormat)}
              </span>
            </div>

            <GoalPlanEditor
              kind="writing"
              book={book}
              goal={book.writingGoal}
              primaryFormat={primaryFormat}
              onSave={plan => setBookGoal('writingGoal', plan)}
              onClear={() => setBookGoal('writingGoal', null)}
            />
            <GoalPlanEditor
              kind="publication"
              book={book}
              goal={book.publicationGoal}
              primaryFormat={primaryFormat}
              onSave={plan => setBookGoal('publicationGoal', plan)}
              onClear={() => setBookGoal('publicationGoal', null)}
            />
            {writingSummary && (
              <p className="text-2xs leading-relaxed text-muted-foreground">
                План пересчитывается сам: пропущенные дни распределяются на оставшиеся рабочие,
                а отмеченные отпуска, праздники и выходные не учитываются.
              </p>
            )}
          </section>
        </div>
      </div>
    </ModalShell>
  );
};
