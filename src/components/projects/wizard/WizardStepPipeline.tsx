import type { FC } from 'react';
import { ChapterWordRange, GenerationStepId, type Book } from '../../../types/book';
import { PipelineStage, StageMode } from '../../../types/pipeline';
import { STEP_TO_DEFAULT_AGENT, WIZARD_STEP_ORDER } from '../setupWizardConfig';
import { STEP_LABELS } from '../../../data/generationSteps';
import { useAgentConfigs } from '../../../stores/useAgentConfigs';
import { ChapterTokenEstimate } from '../../../utils/tokenEstimate';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { formatCompactNumber } from '../../../utils/numbers';
import { countLabel } from '../../../utils/pluralize';
import { ModeChip, StageModeControls } from './StageModeControls';
import { WizardSection } from './WizardSection';
import { WizardStageCard } from './WizardStageCard';
import { contourForPromptSet, genreSetStageHint } from '../../../data/genreSets';
import { PROMPT_SET_LABELS, type PromptSetId } from '../../../agents/prompts/sets';
import { Check, Plus, X } from 'lucide-react';

interface WizardStepPipelineProps {
  /**
   * Книга-заготовка мастера: из неё берётся **набор книги** для конфигов
   * агентов. Пока компонент читал конфиги без книги, он показывал базовые
   * имена, хотя книга пойдёт на жанровом наборе.
   */
  book: Book;
  orderedSteps: GenerationStepId[];
  toggleStep: (step: GenerationStepId) => void;
  moveStep: (step: GenerationStepId, dir: -1 | 1) => void;
  /** Режим каждого шага (api / external / auto). */
  stageModes: Record<GenerationStepId, StageMode>;
  /** Выбранный внешний чат для каждого шага (актуален для режима ≠ api). */
  stageChats: Partial<Record<GenerationStepId, string>>;
  /** Ручная правка режима этапа (переключает пресет на «Свой»). */
  onUpdateStageMode: (step: GenerationStepId, mode: StageMode) => void;
  /** Выбор внешнего чата для этапа. */
  onUpdateStageChat: (step: GenerationStepId, chatId: string) => void;
  /** Действующий набор промптов — его контур жанра показан над списком. */
  promptSetId: PromptSetId;
  /** «Добавить этапы жанра»: дополняет состав, а не заменяет его. */
  onApplyStageHint: () => void;
  /** Разбор расхода на главу: вход + вывод + бесплатные этапы. */
  tokenEstimate: ChapterTokenEstimate;
  /** Диапазон объёма главы — для оценки вывода. */
  chapterWordRange: ChapterWordRange;
  /** Свои (не встроенные) агенты, добавленные в пайплайн главы. */
  customStages: PipelineStage[];
  onAddCustomStage: (agentId: string) => void;
  onRemoveCustomStage: (id: string) => void;
  onUpdateCustomStage: (id: string, partial: Partial<PipelineStage>) => void;
}

/**
 * Плитка «Этапы» шага «Как работают агенты»: состав и порядок встроенных этапов,
 * режим и чат каждого, контур жанра и разбор расхода на главу. Отдельной
 * секцией — «Свои агенты».
 *
 * Пресетов режимов здесь больше нет: они живут в плитке «Канал» — там, где автор
 * выбирает канал. Две сетки одного пресета на одном шаге задавали один вопрос
 * дважды. Контур жанра, наоборот, переехал сюда: он меняет **состав** этапов, и
 * кнопка теперь стоит рядом со списком, к которому применяется.
 */
export const WizardStepPipeline: FC<WizardStepPipelineProps> = ({
  book,
  orderedSteps,
  toggleStep,
  moveStep,
  stageModes,
  stageChats,
  onUpdateStageMode,
  onUpdateStageChat,
  promptSetId,
  onApplyStageHint,
  tokenEstimate,
  chapterWordRange,
  customStages,
  onAddCustomStage,
  onRemoveCustomStage,
  onUpdateCustomStage,
}) => {
  const configs = useAgentConfigs(book);
  const available = WIZARD_STEP_ORDER.filter(s => !orderedSteps.includes(s));
  // Чего не хватает до контура набора: разница данных, а не общая фраза.
  const missingContour = contourForPromptSet(promptSetId).filter(
    step => !orderedSteps.includes(step)
  );

  // Служебные агенты (Архитектор книги, Адаптер промптов) не привязываются к этапам.
  const customAgents = Object.values(configs)
    .filter(agent => !agent.builtIn && !agent.meta)
    .sort((a, b) => a.name.localeCompare(b.name));
  const usedCustomAgentIds = new Set(customStages.map(stage => stage.agentId));
  const addableCustomAgents = customAgents.filter(agent => !usedCustomAgentIds.has(agent.id));

  return (
    <div className="space-y-4">
      {/* Тихая строка вместо плашки с иконкой и акцентной рамкой: у плитки уже
          есть `GitBranch` в шапке, а вторая такая же иконка внутри дублировала
          смысл и спорила с заголовком. Смысл строки и был один. */}
      <p className="text-2xs leading-snug text-muted-foreground">
        Меньше этапов — дешевле глава. Состав и режимы ниже и есть настройка экономии.
      </p>

      {/* Контур набора: подсказка и кнопка стоят над тем списком, который меняют. */}
      <div
        data-testid="wizard-stage-contour"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-zinc-50 px-2.5 py-2 dark:bg-zinc-800/40"
      >
        <span className="text-2xs leading-snug text-zinc-600 dark:text-zinc-300">
          {/* Набор назван, потому что контур — **его** контур: данные реестра
              `GENRE_SET_STAGE_CONTOUR`, а «не хватает» — разница контура и
              текущего состава, а не общий совет. */}
          Набор «{PROMPT_SET_LABELS[promptSetId]}» рекомендует:{' '}
          <strong className="text-zinc-700 dark:text-zinc-200">
            {genreSetStageHint(promptSetId)}
          </strong>
          {missingContour.length > 0 && (
            <span data-testid="wizard-stage-contour-missing">
              {' '}
              · не хватает: {missingContour.map(step => STEP_LABELS[step]).join(', ')}.
            </span>
          )}
        </span>
        <Button
          size="sm"
          variant="outline"
          onClick={onApplyStageHint}
          data-testid="wizard-apply-stage-hint"
          className="h-7 shrink-0 gap-1 rounded-lg text-2xs"
        >
          <Check className="h-3.5 w-3.5" /> Добавить этапы жанра
        </Button>
      </div>

      <WizardSection title="Этапы главы">
        {orderedSteps.length === 0 && customStages.length === 0 ? (
          <div className="rounded-2xl bg-zinc-50 p-6 text-center text-xs text-muted-foreground dark:bg-zinc-800/40">
            Добавьте хотя бы один этап.
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {orderedSteps.map((step, index) => {
              const agent = configs[STEP_TO_DEFAULT_AGENT[step]];
              const mode = stageModes[step] ?? 'api';
              // «Мир» — последний этап: стрелки ему не нужны, а шаг перед ним
              // не может уехать вниз (обмен с «Миром» откатится нормализацией).
              const isWorld = step === 'world';
              const nextIsWorld = orderedSteps[index + 1] === 'world';
              return (
                <WizardStageCard
                  key={step}
                  step={step}
                  agentName={agent?.name || STEP_TO_DEFAULT_AGENT[step]}
                  mode={mode}
                  chatId={stageChats[step]}
                  isWorld={isWorld}
                  canMoveUp={index !== 0}
                  canMoveDown={index !== orderedSteps.length - 1 && !nextIsWorld}
                  onMove={dir => moveStep(step, dir)}
                  onRemove={() => toggleStep(step)}
                  onModeChange={value => onUpdateStageMode(step, value)}
                  onChatChange={value => onUpdateStageChat(step, value)}
                />
              );
            })}
          </div>
        )}

        {available.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className="text-2xs font-medium text-muted-foreground">Добавить этап</div>
            {available.map(step => (
              <label
                key={step}
                className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-zinc-50 px-3 py-2 text-xs text-zinc-600 transition-colors hover:text-primary dark:bg-zinc-800/40 dark:text-zinc-300"
              >
                <Checkbox checked={false} onCheckedChange={() => toggleStep(step)} />
                <span className="flex-1">{STEP_LABELS[step]}</span>
                <Plus className="h-3.5 w-3.5 text-muted-foreground" />
              </label>
            ))}
          </div>
        )}
      </WizardSection>

      {/* Свои агенты: не встроенные агенты, добавленные в пайплайн главы. */}
      <WizardSection title="Свои агенты">
        {customAgents.length === 0 ? (
          <p className="text-2xs leading-snug text-muted-foreground">
            Своих агентов пока нет. Создайте их в разделе «Детали → Агенты» — здесь их можно будет
            добавить в пайплайн главы.
          </p>
        ) : (
          <>
            {customStages.length > 0 && (
              <div className="space-y-2">
                {customStages.map(stage => {
                  const declaredMode = stage.mode ?? 'api';
                  const agent = configs[stage.agentId];
                  return (
                    <div
                      key={stage.id}
                      className="space-y-2 rounded-2xl bg-zinc-50 p-3 dark:bg-zinc-800/40"
                    >
                      <div className="flex items-center gap-2">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-2xs font-bold text-primary dark:bg-primary/15 dark:text-primary">
                          +
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                            {stage.label}
                          </div>
                          <div className="truncate text-2xs text-muted-foreground">
                            {agent?.name || stage.agentId}
                          </div>
                        </div>
                        <ModeChip mode={declaredMode} />
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => onRemoveCustomStage(stage.id)}
                          aria-label={`Убрать этап «${stage.label}»`}
                          className="h-7 w-7 rounded-lg text-muted-foreground hover:text-danger"
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>

                      <StageModeControls
                        mode={declaredMode}
                        onModeChange={value => onUpdateCustomStage(stage.id, { mode: value })}
                        chatId={stage.externalChatId}
                        onChatChange={value =>
                          onUpdateCustomStage(stage.id, { externalChatId: value })
                        }
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {addableCustomAgents.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-2xs font-medium text-muted-foreground">Добавить своего агента</div>
                <div className="flex flex-wrap gap-1.5">
                  {addableCustomAgents.map(agent => (
                    <button
                      key={agent.id}
                      type="button"
                      onClick={() => onAddCustomStage(agent.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-50 px-2.5 py-1.5 text-2xs font-medium text-zinc-600 transition-colors hover:text-primary dark:bg-zinc-800/40 dark:text-zinc-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {agent.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </WizardSection>

      {/* Разбор расхода на главу: вход (контекст) + вывод (проза). */}
      {(orderedSteps.length > 0 || customStages.length > 0) && (
        <WizardSection
          title="Оценка расхода на главу"
          hint="Вход и ответ складываются в число токенов главы — по верхней границе."
          testId="wizard-cost-section"
          className="rounded-xl bg-zinc-50 p-3 text-2xs text-zinc-600 dark:bg-zinc-900/60 dark:text-zinc-300"
        >
          <div className="space-y-1">
            {tokenEstimate.stages.map(stage => (
              <div
                key={stage.id}
                data-testid={`token-estimate-${stage.id}`}
                className="flex items-center justify-between gap-3"
              >
                <span className="min-w-0 truncate">
                  {stage.label}
                  {stage.free && (
                    <span className="ml-1 text-success dark:text-success">· бесплатно</span>
                  )}
                </span>
                <span className="shrink-0 font-mono text-2xs tabular-nums text-zinc-600 dark:text-zinc-300">
                  {stage.free
                    ? '0'
                    : `${formatCompactNumber(stage.input)} + ${formatCompactNumber(stage.output)}`}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-1 border-t border-zinc-200 pt-2 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-3">
              <span>Вход на главу</span>
              <span className="font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">
                ~{formatCompactNumber(tokenEstimate.input)} токенов
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>Ответ на главу (проза до {chapterWordRange.max} сл. + JSON)</span>
              <span className="font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">
                + ~{formatCompactNumber(tokenEstimate.output)} токенов
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-zinc-200 pt-2 dark:border-zinc-800">
            <span className="font-semibold text-zinc-700 dark:text-zinc-200">Итого на главу</span>
            <span className="font-bold tabular-nums text-zinc-900 dark:text-zinc-50">
              ≈ {formatCompactNumber(tokenEstimate.total)} токенов
            </span>
          </div>

          {tokenEstimate.freeStages > 0 && (
            <p className="text-2xs leading-snug text-success dark:text-success">
              {countLabel(tokenEstimate.freeStages, ['этап', 'этапа', 'этапов'])} выполняются
              бесплатно во внешнем чате — их вклад в оценку равен нулю.
            </p>
          )}

          <p className="text-2xs leading-snug text-muted-foreground">
            Верхняя оценка: строка этапа — «вход + ответ». Цифра растёт с длиной главы и
            накопленным контекстом книги, а ответы JSON-агентов (дифф мира, разбор) считаются по
            типичному объёму.
          </p>
        </WizardSection>
      )}
    </div>
  );
};
