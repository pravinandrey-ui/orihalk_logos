import React, { useEffect, useMemo, useState } from 'react';
import type { Book, GoalMode, GoalPlan } from '../../types/book';
import type { CounterFormat } from '../../utils/volumeCounters';
import { bookVolume, formatCounterValue } from '../../utils/volumeCounters';
import {
  goalCharsFromUnit,
  goalValueInUnit,
  localDayKey,
} from '../../utils/dailyProgress';
import {
  goalSummary,
  normalizeGoalPlan,
} from '../../utils/writingGoals';
import { Button } from '../ui/button';
import { cn } from '@/lib/utils';

const UNIT_HINTS: Record<CounterFormat, string> = {
  authorSheets: 'в авторских листах',
  charsWithSpaces: 'в знаках с пробелами',
  words: 'в словах',
};

const MODE_OPTIONS: Array<{ id: GoalMode; label: string; hint: string }> = [
  { id: 'total', label: 'Объём', hint: 'Общая цель по объёму' },
  { id: 'daily', label: 'В день', hint: 'Писать определённый объём в рабочий день' },
  { id: 'weekly', label: 'В неделю', hint: 'Писать определённый объём за неделю' },
  { id: 'deadline', label: 'К дате', hint: 'Закончить книгу к выбранной дате' },
];

function defaultDeadline(): string {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  return localDayKey(date.getTime());
}

function amountPlaceholder(mode: GoalMode, format: CounterFormat): string {
  if (mode === 'daily' || mode === 'weekly') {
    return format === 'authorSheets' ? '1' : format === 'words' ? '4 000' : '40 000';
  }
  return format === 'authorSheets' ? '10' : format === 'words' ? '40 000' : '400 000';
}

function volumeText(chars: number, format: CounterFormat): string {
  return formatCounterValue({ words: Math.round(chars / 6.2), chars }, format);
}

function scopeText(plan: GoalPlan, format: CounterFormat): string {
  const mode = plan.mode ?? 'total';
  const amount = plan.targetChars ?? 0;
  if (mode === 'daily') return `${volumeText(amount, format)} в рабочий день`;
  if (mode === 'weekly') return `${volumeText(amount, format)} в неделю`;
  if (mode === 'deadline') {
    return `${volumeText(amount, format)}${plan.deadline ? ` к ${plan.deadline.split('-').reverse().join('.')}` : ''}`;
  }
  return volumeText(amount, format);
}

const ERROR_CLASS = 'text-2xs font-medium text-danger';

/**
 * Редактор цели в понятных автору форматах: общий объём, темп в день/неделю
 * или срок с календарным расчётом. Один компонент обслуживает цель книги и
 * публикационный фрагмент; все проверки и подписи — здесь, без выпадающих
 * списков и с переносом строк на узкой ширине.
 */
export const GoalPlanEditor: React.FC<{
  kind: 'writing' | 'publication';
  book: Book;
  goal?: GoalPlan;
  primaryFormat: CounterFormat;
  onSave: (plan: GoalPlan) => void;
  onClear: () => void;
}> = ({ kind, book, goal, primaryFormat, onSave, onClear }) => {
  const [mode, setMode] = useState<GoalMode>(goal?.mode ?? 'total');
  const [amountDraft, setAmountDraft] = useState('');
  const [deadline, setDeadline] = useState(goal?.deadline ?? defaultDeadline());
  const [scope, setScope] = useState<'book' | 'selected'>(() => (
    goal?.scope === 'selected' || ((goal?.chapterIds?.length ?? 0) > 0 && goal?.scope !== 'book')
      ? 'selected'
      : 'book'
  ));
  const [chapterIds, setChapterIds] = useState<string[]>(goal?.chapterIds ?? []);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMode(goal?.mode ?? 'total');
    setAmountDraft(
      goal?.targetChars ? String(goalValueInUnit(goal.targetChars, primaryFormat)) : ''
    );
    setDeadline(goal?.deadline ?? defaultDeadline());
    setScope(
      goal?.scope === 'selected' || ((goal?.chapterIds?.length ?? 0) > 0 && goal?.scope !== 'book')
        ? 'selected'
        : 'book'
    );
    setChapterIds(goal?.chapterIds ?? []);
    setError(null);
    // Синхронизация с сохранённой целью; набор в поле не должен затираться.
  }, [goal, primaryFormat]);

  const title = kind === 'writing' ? 'Цель книги' : 'Публикационный фрагмент';
  const amountLabel =
    mode === 'daily'
      ? `В день ${UNIT_HINTS[primaryFormat]}`
      : mode === 'weekly'
        ? `В неделю ${UNIT_HINTS[primaryFormat]}`
        : mode === 'deadline'
          ? `Объём к дате ${UNIT_HINTS[primaryFormat]}`
          : `Цель ${UNIT_HINTS[primaryFormat]}`;

  const scopeChars = useMemo(() => {
    if (kind === 'publication' && scope === 'selected') {
      return bookVolume(book.chapters.filter(chapter => chapterIds.includes(chapter.id))).chars;
    }
    return bookVolume(book.chapters).chars;
  }, [book, kind, scope, chapterIds]);

  const summary = useMemo(
    () => (goal ? goalSummary(book, goal) : null),
    [book, goal]
  );

  const draftPlan = (): GoalPlan | null => {
    const numeric = Number(amountDraft.replace(',', '.').replace(/\s/g, ''));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setError('Введите положительное число.');
      return null;
    }
    const chars = goalCharsFromUnit(numeric, primaryFormat);
    if (!chars) {
      setError('Введите положительное число.');
      return null;
    }
    if (mode === 'deadline' && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
      setError('Выберите дату, к которой хотите закончить.');
      return null;
    }
    if (kind === 'publication' && scope === 'selected' && chapterIds.length === 0) {
      setError('Выберите хотя бы одну главу для публикационного фрагмента.');
      return null;
    }
    return normalizeGoalPlan(
      {
        mode,
        targetChars: chars,
        ...(mode === 'deadline' ? { deadline } : {}),
        ...(goal?.dailyOverrides ? { dailyOverrides: goal.dailyOverrides } : {}),
        ...(kind === 'publication'
          ? scope === 'selected'
            ? { scope: 'selected' as const, chapterIds }
            : { scope: 'book' as const }
          : {}),
      },
      book
    );
  };

  const save = () => {
    setError(null);
    const plan = draftPlan();
    if (!plan) return;
    onSave(plan);
  };

  const toggleChapter = (id: string) => {
    setChapterIds(previous =>
      previous.includes(id) ? previous.filter(item => item !== id) : [...previous, id]
    );
  };

  return (
    <div
      data-testid={`goal-editor-${kind}`}
      className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-xs font-semibold text-foreground">{title}</div>
        {summary && (
          <span data-testid={`goal-summary-${kind}`} className="min-w-0 truncate text-2xs text-muted-foreground">
            {scopeText(goal!, primaryFormat)}
          </span>
        )}
      </div>

      {summary && kind === 'writing' && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-2xs text-muted-foreground">
            {summary.mode === 'daily' ? (
              <>
                <span>
                  Сегодня:{' '}
                  <span className="font-semibold text-foreground">
                    {volumeText(summary.periodActualChars ?? 0, primaryFormat)}
                  </span>{' '}
                  из {volumeText(summary.todayTargetChars ?? 0, primaryFormat)}
                </span>
                <span>{summary.percent === null ? 'цель на сегодня не задана' : `${summary.percent}%`}</span>
              </>
            ) : summary.mode === 'weekly' ? (
              <>
                <span>
                  За неделю:{' '}
                  <span className="font-semibold text-foreground">
                    {volumeText(summary.periodActualChars ?? 0, primaryFormat)}
                  </span>{' '}
                  из {volumeText(summary.targetChars, primaryFormat)}
                </span>
                <span>{summary.percent === null ? 'цель не задана' : `${summary.percent}%`}</span>
              </>
            ) : (
              <>
                <span>
                  Написано:{' '}
                  <span className="font-semibold text-foreground">
                    {volumeText(summary.currentChars, primaryFormat)}
                  </span>{' '}
                  из {volumeText(summary.targetChars, primaryFormat)}
                </span>
                <span>
                  осталось {volumeText(summary.remainingChars ?? 0, primaryFormat)} ·{' '}
                  {summary.percent ?? 0}%
                </span>
              </>
            )}
          </div>
          {summary.remainingChars !== null && (
            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${summary.percent ?? 0}%` }}
              />
            </div>
          )}
          {summary.mode === 'deadline' && summary.deadline && (
            <p data-testid="goal-deadline-summary" className="text-2xs leading-relaxed text-muted-foreground">
              Рабочих дней до срока: {summary.workingDaysLeft ?? 0}
              {summary.todayTargetChars !== null &&
                ` · сегодня план ${volumeText(summary.todayTargetChars, primaryFormat)}`}
              {summary.workingDaysLeft === 0 && ' · срок уже наступил или все рабочие дни отмечены выходными'}
            </p>
          )}
        </div>
      )}

      {summary && kind === 'publication' && (
        <div className="space-y-1 text-2xs text-muted-foreground">
          {summary.mode === 'total' || summary.mode === 'deadline' ? (
            <div>
              Объём фрагмента:{' '}
              <span className="font-semibold text-foreground">
                {volumeText(summary.currentChars, primaryFormat)}
              </span>{' '}
              из {volumeText(summary.targetChars, primaryFormat)}
              {(summary.percent ?? 0) >= 100 ? (
                <span className="text-success"> · цель достигнута</span>
              ) : summary.remainingChars !== null ? (
                ` · осталось ${volumeText(summary.remainingChars, primaryFormat)}`
              ) : null}
            </div>
          ) : summary.mode === 'daily' ? (
            <div>
              Объём фрагмента:{' '}
              <span className="font-semibold text-foreground">
                {volumeText(summary.currentChars, primaryFormat)}
              </span>{' '}
              · сегодня {volumeText(summary.periodActualChars ?? 0, primaryFormat)} из{' '}
              {volumeText(summary.targetChars, primaryFormat)} в рабочий день
            </div>
          ) : (
            <div>
              Объём фрагмента:{' '}
              <span className="font-semibold text-foreground">
                {volumeText(summary.currentChars, primaryFormat)}
              </span>{' '}
              · за неделю {volumeText(summary.periodActualChars ?? 0, primaryFormat)} из{' '}
              {volumeText(summary.targetChars, primaryFormat)}
            </div>
          )}
        </div>
      )}

      <div
        role="radiogroup"
        aria-label={`Формат цели: ${title}`}
        className="flex flex-wrap gap-1.5"
      >
        {MODE_OPTIONS.map(option => {
          const active = mode === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              title={option.hint}
              data-testid={`goal-mode-${kind}-${option.id}`}
              onClick={() => {
                setMode(option.id);
                setError(null);
                if (option.id === 'deadline' && !deadline) setDeadline(defaultDeadline());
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

      {kind === 'publication' && (
        <div className="space-y-2 rounded-lg bg-muted/30 p-2.5">
          <span className="block text-2xs font-semibold text-foreground">
            Что считать публикационным фрагментом
          </span>
          <div role="radiogroup" aria-label="Область публикационного фрагмента" className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'book' as const, label: 'Вся книга' },
                { id: 'selected' as const, label: 'Выбранные главы' },
              ]
            ).map(option => {
              const active = scope === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`publication-scope-${option.id}`}
                  onClick={() => {
                    setScope(option.id);
                    setError(null);
                  }}
                  className={cn(
                    'rounded-lg border px-2 py-1 text-2xs font-medium transition-colors',
                    active
                      ? 'border-primary/45 bg-primary/10 text-primary'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          {scope === 'selected' && (
            <div
              data-testid="publication-chapters"
              className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-border bg-card p-1.5 scrollbar-soft"
            >
              {book.chapters.length === 0 ? (
                <p className="px-1 py-0.5 text-2xs text-muted-foreground">В книге пока нет глав.</p>
              ) : (
                book.chapters.map(chapter => {
                  const checked = chapterIds.includes(chapter.id);
                  const chars = bookVolume([chapter]).chars;
                  return (
                    <label
                      key={chapter.id}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-2xs text-foreground hover:bg-muted/60"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleChapter(chapter.id)}
                        data-testid={`publication-chapter-${chapter.id}`}
                        className="h-3.5 w-3.5 shrink-0 accent-primary"
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {chapter.number}. {chapter.title || `Глава ${chapter.number}`}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {volumeText(chars, primaryFormat)}
                      </span>
                    </label>
                  );
                })
              )}
              <p className="px-1 pt-1 text-2xs text-muted-foreground">
                Сейчас выбрано: {volumeText(scopeChars, primaryFormat)}
              </p>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[min(12rem,100%)] flex-1 flex-col gap-1 text-2xs text-muted-foreground">
          <span className="font-medium">{amountLabel}</span>
          <input
            value={amountDraft}
            onChange={event => {
              setAmountDraft(event.target.value);
              setError(null);
            }}
            inputMode="decimal"
            aria-label={title}
            data-testid={`goals-${kind === 'writing' ? 'writing' : 'publication'}-input`}
            placeholder={amountPlaceholder(mode, primaryFormat)}
            className="h-8 w-full min-w-0 rounded-lg border border-border bg-background px-2 text-xs text-foreground outline-none focus:border-primary/50"
          />
        </label>
        {mode === 'deadline' && (
          <label className="flex min-w-[min(10rem,100%)] flex-col gap-1 text-2xs text-muted-foreground">
            <span className="font-medium">Закончить к</span>
            <input
              type="date"
              value={deadline}
              onChange={event => {
                setDeadline(event.target.value);
                setError(null);
              }}
              aria-label="Дата окончания"
              data-testid={`goal-deadline-${kind}`}
              className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs text-foreground outline-none focus:border-primary/50"
            />
          </label>
        )}
        <Button
          type="button"
          size="sm"
          onClick={save}
          data-testid={`save-${kind === 'writing' ? 'writing' : 'publication'}-goal`}
          className="h-8 shrink-0 rounded-lg px-2.5 text-2xs"
        >
          Сохранить
        </Button>
        {goal && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setError(null);
              onClear();
            }}
            data-testid={`clear-${kind === 'writing' ? 'writing' : 'publication'}-goal`}
            className="h-8 shrink-0 rounded-lg px-2 text-2xs"
          >
            Убрать
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" data-testid={`goal-error-${kind}`} className={ERROR_CLASS}>
          {error}
        </p>
      )}
      {kind === 'publication' && (
        <p className="text-2xs leading-relaxed text-muted-foreground">
          Счётчик: {primaryFormat === 'authorSheets' ? 'авторские листы' : primaryFormat === 'charsWithSpaces' ? 'знаки с пробелами' : 'слова'}.
          Сменить счётчик можно в «Настройки → Вид и чтение».
        </p>
      )}
    </div>
  );
};
