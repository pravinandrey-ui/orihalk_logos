import React from 'react';
import { Label } from '../../ui/label';
import { Input } from '../../ui/input';
import { Checkbox } from '../../ui/checkbox';
import { cn } from '@/lib/utils';
import { AlertCircle, GitBranch } from 'lucide-react';
import { iconForStage } from '../stageIcons';
import { GenerationFinaleRoad } from '../GenerationFinaleRoad';
import type { GenerationMode } from '../../../hooks/continuousRunMode';
import type { PipelineStage } from '../../../types/pipeline';
import type { FinaleDistance } from '../../../utils/finaleControl';
import { countLabel } from '../../../utils/pluralize';

const CHAPTER_FORMS: [string, string, string] = ['глава', 'главы', 'глав'];

/**
 * Подсказка старта: что прогон тронет, а что оставит.
 *
 * Фронтир — **первая** глава без текста, поэтому «старт на фронтире» больше не
 * значит «впереди ничего написанного»: при «дырке» (1 и 3 написаны, 2 пустая)
 * прогон идёт со 2 и пересобирает план главы 3. Молчать об этом нельзя —
 * `chaptersReplannedBy` называет ровно те главы, чей план будет заменён.
 */
function startHint(args: {
  startNumber: number;
  frontierChapterNumber: number;
  replannedNumbers: number[];
}): string {
  const { startNumber, frontierChapterNumber: frontier, replannedNumbers } = args;
  if (startNumber < frontier) {
    return `Главы ${startNumber}–${frontier - 1} уже с текстом: прогон пересоберёт их план.`;
  }
  if (replannedNumbers.length > 0) {
    const list = replannedNumbers.join(', ');
    return startNumber === frontier
      ? `Прогон начнётся с главы ${frontier} — первой без текста; план глав ${list} он пересоберёт.`
      : `План глав ${list} прогон пересоберёт: готовый текст останется.`;
  }
  if (startNumber === frontier && frontier > 1) {
    return `Глава ${frontier - 1} уже написана — прогон её не тронет.`;
  }
  return 'Прогон начнётся с этой главы.';
}

export interface GenerationDialogWhatProps {
  distance: FinaleDistance | null;
  startChapterNumber: number;
  frontierChapterNumber: number;
  startsBeforeFrontier: boolean;
  /**
   * Номера написанных глав, у которых прогон пересоберёт план (внутри диапазона
   * и только если выбран этап «План»). С «дыркой» в середине это единственный
   * честный ответ на вопрос «что потеряю»: старт на фронтире больше не значит
   * «ничего не тронем».
   */
  replannedNumbers: number[];
  mode: GenerationMode;
  onModeChange: (mode: GenerationMode) => void;
  startNumber: number;
  onStartNumberChange: (value: number) => void;
  chaptersToGenerate: number;
  onChaptersToGenerateChange: (value: number) => void;
  stageIds: string[];
  runStages: PipelineStage[];
  /** Имя агента по его id — у книги бывают свои названия этапов. */
  agentNameById: Record<string, string>;
  onToggleStage: (stageId: string) => void;
  /** Порядок выполнения: подпись канала + включённые этапы. */
  orderPrefix: string;
  /** Предупреждение о превышении остатка до финала. */
  overrun: { requested: number; extendTargetTo: number } | null;
}

/**
 * Зона «Что писать»: дорога к финалу, режим глав, диапазон глав и шаги.
 *
 * Раньше это были отдельные блоки в общем столбце из двенадцати — теперь одна
 * смысловая зона. Диапазон живёт одним контролом («от N до M»): два поля в
 * одной рамке, справа живая сводка, а сколько это глав — видно сразу, без
 * арифметики в голове. Имена полей сохранены: «Начать с главы» и «Сколько глав
 * сгенерировать» — они и есть подписи к полям.
 */
export const GenerationDialogWhat: React.FC<GenerationDialogWhatProps> = ({
  distance,
  startChapterNumber,
  frontierChapterNumber,
  startsBeforeFrontier,
  replannedNumbers,
  mode,
  onModeChange,
  startNumber,
  onStartNumberChange,
  chaptersToGenerate,
  onChaptersToGenerateChange,
  stageIds,
  runStages,
  agentNameById,
  onToggleStage,
  orderPrefix,
  overrun,
}) => {
  const endNumber = startNumber + chaptersToGenerate - 1;
  const checkedStages = runStages.filter(stage => stageIds.includes(stage.id));

  return (
    <section className="space-y-3" aria-labelledby="generation-what-title">
      <h3
        id="generation-what-title"
        className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground"
      >
        Что писать
      </h3>

      {distance && (
        <GenerationFinaleRoad
          distance={distance}
          startChapterNumber={startChapterNumber}
          frontierChapterNumber={frontierChapterNumber}
          startsBeforeFrontier={startsBeforeFrontier}
        />
      )}

      {/* Режим глав: второй пункт меню («Зависимая цепочка») не нужен. */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onModeChange('static')}
          aria-pressed={mode === 'static'}
          className={cn(
            'flex flex-col gap-0.5 rounded-xl border p-2.5 text-left transition-colors',
            mode === 'static'
              ? 'border-primary/25 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
              : 'border-zinc-200 dark:border-zinc-800'
          )}
        >
          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">Статичный</span>
          <span className="text-2xs text-muted-foreground">Планы независимы</span>
        </button>
        <button
          type="button"
          onClick={() => onModeChange('dependent')}
          aria-pressed={mode === 'dependent'}
          className={cn(
            'flex flex-col gap-0.5 rounded-xl border p-2.5 text-left transition-colors',
            mode === 'dependent'
              ? 'border-primary/25 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
              : 'border-zinc-200 dark:border-zinc-800'
          )}
        >
          <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            <GitBranch className="h-3.5 w-3.5 text-primary" />
            Зависимая цепочка
          </span>
          <span className="text-2xs text-muted-foreground">План N из итога N-1</span>
        </button>
      </div>

      {/* Диапазон глав — один контрол: «от N до M» в одной рамке, справа живая
          сводка «5 глав». Диапазон занимает свою строку, число глав — свою:
          подсказке о финале нужно место справа от поля, иначе она выжимается в
          вертикальную колонку и перестаёт читаться. */}
      <div className="rounded-xl border border-zinc-200 p-2.5 dark:border-zinc-800">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <Label htmlFor="generation-start-number" className="text-2xs text-muted-foreground">
            Начать с главы
          </Label>
          <Input
            id="generation-start-number"
            type="number"
            min={1}
            max={1000}
            value={startNumber}
            onChange={e => onStartNumberChange(parseInt(e.target.value, 10) || 1)}
            className="w-16 rounded-lg text-xs tabular-nums"
          />
          <span className="text-2xs text-muted-foreground">до</span>
          <span
            data-testid="generation-range-end"
            className="text-xs font-semibold tabular-nums text-zinc-800 dark:text-zinc-100"
            title={`Прогон закончится главой ${endNumber}`}
          >
            {endNumber}
          </span>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <Label htmlFor="generation-chapters-count" className="text-2xs text-muted-foreground">
            Сколько глав сгенерировать
          </Label>
          <Input
            id="generation-chapters-count"
            type="number"
            min={1}
            max={100}
            value={chaptersToGenerate}
            onChange={e => onChaptersToGenerateChange(parseInt(e.target.value, 10) || 1)}
            className="w-16 rounded-lg text-xs tabular-nums"
          />
          <span
            data-testid="generation-range-summary"
            className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-2xs font-semibold tabular-nums text-primary dark:bg-primary/15"
          >
            {countLabel(chaptersToGenerate, CHAPTER_FORMS)}
          </span>
          {distance && chaptersToGenerate <= distance.remaining && (
            <p
              data-testid="generation-chapters-hint"
              className="min-w-[10rem] flex-1 text-2xs leading-snug text-muted-foreground"
            >
              {distance.remaining > 0
                ? `До финала осталось ${countLabel(
                    distance.remaining,
                    CHAPTER_FORMS
                  )} — по умолчанию генерируем до финала.`
                : 'Финал уже написан — по умолчанию дописываем одну главу.'}
            </p>
          )}
        </div>

        <p
          data-testid="generation-start-hint"
          className="mt-1.5 text-2xs leading-snug text-muted-foreground"
        >
          {startHint({ startNumber, frontierChapterNumber, replannedNumbers })}
        </p>
      </div>

      {/* Превышение остатка до финала: цель книги сдвинется — предупреждаем здесь,
          а подтверждение спрашиваем отдельным диалогом перед запуском. */}
      {overrun && (
        <div
          data-testid="generation-overrun-warning"
          className="flex items-start gap-2 rounded-xl border border-warning/25 bg-warning/10 p-2.5 text-2xs leading-snug text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            До финала оставалось {countLabel(distance?.remaining ?? 0, CHAPTER_FORMS)}. Запрос на{' '}
            {countLabel(overrun.requested, CHAPTER_FORMS)} расширит книгу до{' '}
            {countLabel(overrun.extendTargetTo, CHAPTER_FORMS)} — финал сместится, финализация
            пройдёт по новой цели.
          </span>
        </div>
      )}

      <div className="space-y-1.5">
        <Label className="text-2xs text-muted-foreground">Шаги на каждую главу</Label>
        {runStages.map(stage => {
          const Icon = iconForStage(stage.icon);
          const checked = stageIds.includes(stage.id);
          return (
            <label
              key={stage.id}
              data-testid={`generation-stage-${stage.id}`}
              className={cn(
                'flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition-all',
                checked
                  ? 'border-primary/25 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
                  : 'border-zinc-200 dark:border-zinc-800'
              )}
            >
              <Checkbox
                checked={checked}
                onCheckedChange={() => onToggleStage(stage.id)}
                className="mt-0.5"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  <Icon className="h-3.5 w-3.5 text-primary" />
                  {stage.label}
                </div>
                <p className="text-2xs text-muted-foreground dark:text-muted-foreground">
                  {agentNameById[stage.agentId] || stage.agentId}
                </p>
              </div>
            </label>
          );
        })}
        {runStages.length === 0 && (
          <p className="rounded-xl border border-warning/25 bg-warning/10 p-2.5 text-2xs leading-snug text-warning dark:border-warning/30 dark:bg-warning/15">
            В пайплайне книги нет включённых этапов. Включите их в «Детали» → «Пайплайны».
          </p>
        )}
        {stageIds.includes('revision') && !stageIds.includes('critique') && (
          <p className="text-2xs text-muted-foreground">
            Без этапа «Критика» оценка замечаний неизвестна — ревизия выполняется всегда.
          </p>
        )}
      </div>

      <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-2.5 text-2xs text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900">
        <span className="font-semibold text-zinc-700 dark:text-zinc-300">Порядок: </span>
        <span className="font-medium text-zinc-600 dark:text-zinc-300">{orderPrefix}</span>
        {' · '}
        {checkedStages.length > 0
          ? checkedStages.map(stage => stage.label).join(' → ')
          : 'шаги не выбраны'}
      </div>
    </section>
  );
};
