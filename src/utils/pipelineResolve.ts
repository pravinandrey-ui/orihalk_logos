import { Book, DEFAULT_GENERATION_CHANNEL, GenerationChannel, GenerationStepId } from '../types/book';
import {
  DEFAULT_PIPELINE,
  Pipeline,
  PipelineStage,
  PipelineStageKind,
  StageMode,
} from '../types/pipeline';
import { usePipelineStore } from '../stores/usePipelineStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { DEFAULT_EXTERNAL_CHAT_ID } from '../data/externalChats';
import { resolveDefaultStageChannel } from './stageChannelDefaults';

/**
 * Объявленный режим этапа по умолчанию.
 *
 * Исторически это был `api`; теперь «не задан» означает «как в настройках»
 * (`normalizeStage` подставляет `defaultStageChannel`). Константа оставлена как
 * явная точка чтения для кода, которому нужен именно литерал.
 */
export const DEFAULT_STAGE_MODE: StageMode = 'api';

/** Легаси-список шагов `generationConfig.steps` умеет гейтить только эти id. */
const LEGACY_STEP_IDS = new Set<string>(['plan', 'text', 'world', 'critique', 'revision']);

/** Объявленный режим этапа (с учётом обратной совместимости). */
export function stageMode(stage: PipelineStage): StageMode {
  return stage.mode ?? DEFAULT_STAGE_MODE;
}

/** Настроен ли ключ активного провайдера — по нему разрешается режим `auto`. */
export function hasActiveApiKey(): boolean {
  const { getActiveConfig, hasKeyForProvider } = useSettingsStore.getState();
  try {
    return hasKeyForProvider(getActiveConfig().provider);
  } catch {
    return false;
  }
}

/**
 * Конкретный канал этапа: `auto` выбирает внешний чат, когда ключ API не настроен,
 * иначе — API.
 */
export function resolveStageMode(stage: PipelineStage): 'api' | 'external' {
  const mode = stageMode(stage);
  if (mode === 'auto') return hasActiveApiKey() ? 'api' : 'external';
  return mode;
}

/** id внешнего чата этапа (null для режима API). */
export function stageExternalChatId(stage: PipelineStage): string | null {
  if (resolveStageMode(stage) === 'api') return null;
  return stage.externalChatId || DEFAULT_EXTERNAL_CHAT_ID;
}

/**
 * Канал прогона книги: явный выбор пользователя, по умолчанию — `pipeline`.
 * Старые книги поля не имеют, поэтому их per-stage режимы продолжают работать.
 */
export function resolveRunChannel(book: Book | null | undefined): GenerationChannel {
  return book?.generationConfig?.channel ?? DEFAULT_GENERATION_CHANNEL;
}

/**
 * Канал конкретного этапа в рамках прогона. `api`/`external` форсируют канал для
 * всех этапов, а `pipeline` уважает per-stage режим (в т.ч. разрешение `auto` по
 * наличию ключа). Чистая функция — покрыта юнит-тестами без рендера React.
 */
export function stageChannelForRun(
  stage: PipelineStage,
  runChannel: GenerationChannel = DEFAULT_GENERATION_CHANNEL
): 'api' | 'external' {
  if (runChannel === 'api') return 'api';
  if (runChannel === 'external') return 'external';
  return resolveStageMode(stage);
}

/**
 * Итоговый канал конкретного этапа для книги: канал прогона (`api`/`external`)
 * важнее per-stage режима, `pipeline` уважает режим этапа (включая `auto`).
 *
 * Единственный хелпер маршрутизации: по нему идут главный CTA «Написать текст»,
 * степпер, автопродолжение и сценарий книги, поэтому кнопка и пайплайн не могут
 * разойтись (раньше CTA всегда вызывал API даже при этапе в режиме «Чат»).
 */
export function resolveStageChannel(
  stage: PipelineStage,
  book: Book | null | undefined,
  manualChannel?: GenerationChannel | null
): 'api' | 'external' {
  // Сегмент сессии («API»/«Чат») сильнее всего: он отвечает за ручной запуск,
  // за прогон и за служебных агентов. «Пайплайн» и «не задано» сохраняют прежний
  // порядок: канал прогона книги → режим этапа.
  if (manualChannel === 'api' || manualChannel === 'external') return manualChannel;
  return stageChannelForRun(stage, resolveRunChannel(book));
}

/**
 * Канал ручного запуска этапа: явный выбор пользователя (сегмент
 * `Пайплайн | API | Чат` в строке действий) важнее провенанса.
 *
 * Это единственное место, где решается «ручной запуск по выбранному каналу»:
 * переопределение живёт в сессии рабочей зоны (`stores/useManualChannelStore`) и
 * **не** пишется в книгу (`generationConfig.channel` остаётся пустым — см.
 * ARCHITECTURE §6). `pipeline`, `null` и `undefined` означают «как настроено у
 * книги»: работает `resolveStageChannel`, поэтому старые вызовы без сегмента
 * сохраняют прежнее поведение.
 */
export function resolveManualStageChannel(
  stage: PipelineStage,
  book: Book | null | undefined,
  manualChannel?: GenerationChannel | null
): 'api' | 'external' {
  // Тот же приоритет, что у `resolveStageChannel`: сегмент сильнее книги, а
  // «Пайплайн» оставляет поведение прежним. Обёртка остаётся ради читаемости
  // мест вызова: имя говорит «здесь решает сессия».
  return resolveStageChannel(stage, book, manualChannel);
}

/**
 * Копия этапа с проставленными режимом и внешним чатом по умолчанию.
 *
 * Режим не задан явно — берём канал по умолчанию из настроек: «молча в API»
 * больше не случается (`defaultStageChannel`). Явный режим этапа не трогаем.
 */
export function normalizeStage(stage: PipelineStage): PipelineStage {
  return {
    ...stage,
    mode: stage.mode ?? resolveDefaultStageChannel(),
    externalChatId: stage.externalChatId || DEFAULT_EXTERNAL_CHAT_ID,
  };
}

/**
 * Канал ручного запуска builtin-агента: у агента есть выполняемый этап книги —
 * решает канал этапа, служебного этапа нет — решает настройка по умолчанию.
 *
 * Это единственный резолвер для кнопок «Редактор», «Критик», «Бета-читатель»,
 * «Непрерывность» и «Переписать по замечаниям»: при внешнем канале открывается
 * диалог этапа, а не запрос в API.
 */
export function resolveAgentChannel(
  book: Book | null | undefined,
  agentId: string,
  manualChannel?: GenerationChannel | null
): 'api' | 'external' {
  // Явный выбор сессии сильнее и провенанса этапа, и настройки по умолчанию:
  // пункты меню и свои агенты слушаются того же сегмента, что и главная кнопка.
  if (manualChannel === 'api' || manualChannel === 'external') return manualChannel;
  const stage = resolveRunStages(book).find(entry => entry.agentId === agentId);
  if (!stage) return resolveDefaultStageChannel();
  return resolveStageChannel(stage, book);
}

/**
 * Активный пайплайн книги: per-book переопределение важнее пресета, указанного
 * в конфиге книги, который, в свою очередь, важнее глобально активного пресета.
 */
export function resolveBookPipeline(book: Book | null | undefined): Pipeline {
  if (!book) return DEFAULT_PIPELINE;
  if (book.pipeline) return book.pipeline;
  const store = usePipelineStore.getState();
  const id = book.generationConfig?.pipelineId;
  return (id ? store.getPipeline(id) : undefined) || store.getPipeline(store.activePresetId) || DEFAULT_PIPELINE;
}

/**
 * Эффективный пайплайн книги: у каждого этапа проставлены режим (`mode`) и внешний
 * чат по умолчанию, поэтому потребитель может читать их без проверки на undefined.
 */
export function resolveEffectivePipeline(book: Book | null | undefined): Pipeline {
  const pipeline = resolveBookPipeline(book);
  return { ...pipeline, stages: pipeline.stages.map(normalizeStage) };
}

/**
 * Этапы, которые реально выполняются для книги.
 *
 * Для per-book пайплайна уважаем флаг `enabled` этапа. Для глобального пресета
 * дополнительно учитываем legacy-список `generationConfig.steps` (обратная
 * совместимость со старыми сохранениями), но гейтим только «старые» id: этапы
 * смешанного режима (редактура, бета-отзыв и т. п.) им не отсекаются.
 */
export function resolveRunStages(book: Book | null | undefined): PipelineStage[] {
  const pipeline = resolveEffectivePipeline(book);
  if (book?.pipeline) {
    return pipeline.stages.filter(s => s.enabled);
  }
  const steps = book?.generationConfig?.steps as GenerationStepId[] | undefined;
  const hasSteps = Array.isArray(steps) && steps.length > 0;
  return pipeline.stages.filter(s => {
    if (!s.enabled) return false;
    if (!hasSteps || !LEGACY_STEP_IDS.has(s.id)) return true;
    return steps!.includes(s.id as GenerationStepId);
  });
}

/**
 * Этап «Мир» книги — единственный, кто обслуживает Библию. Ищем среди
 * выполняемых этапов: выключенный «Мир» не обслуживает ничего, и это видно
 * вызывающему коду.
 */
export function resolveWorldStage(book: Book | null | undefined): PipelineStage | undefined {
  return resolveRunStages(book).find(stage => stage.kind === 'world');
}

/**
 * Есть ли в прогоне книги этап «Мир».
 *
 * Предикат отвечает на вопрос «кто обслужит Библию», не спрашивая канала: при
 * «Мире» в пайплайне разрыв между текстом и Библией закрывает Хранитель, поэтому
 * отдельная модалка свежести не нужна (`shouldAskBibleFreshness`).
 */
export function hasWorldStage(book: Book | null | undefined): boolean {
  return resolveWorldStage(book) !== undefined;
}

/**
 * Канал «Мира» книги. `null` — этапа «Мир» в прогоне нет.
 *
 * Скрытый вызов API из предполётных проверок недопустим: при внешнем «Мире»
 * Библию обновляет ручной этап (`actualizeBible` возвращает `skipped`), а не
 * служебный вызов Хранителя мира.
 */
export function resolveWorldChannel(
  book: Book | null | undefined,
  manualChannel?: GenerationChannel | null
): 'api' | 'external' | null {
  const stage = resolveWorldStage(book);
  if (!stage) return null;
  return resolveStageChannel(stage, book, manualChannel);
}

/** Этапы книги, выполняемые во внешнем чате (после разрешения режима `auto`). */
export function resolveExternalStages(book: Book | null | undefined): PipelineStage[] {
  return resolveRunStages(book).filter(stage => resolveStageMode(stage) === 'external');
}

/**
 * Индекс «текущего» этапа — единственное правило на всё приложение:
 * выбранный в степпере → первый невыполненный → `-1`.
 *
 * Раньше это правило было записано дважды (в степпере и в кнопке «Промпт
 * этапа…»), из-за чего «текущий» этап у кнопки и у степпера не совпадал.
 *
 * `-1` означает «текущего нет»: пустой пайплайн **или** все выполняемые этапы
 * закрыты. Второй случай — не мелочь: пока правило возвращало `0`, строка
 * действий после «Ревизии» снова предлагала «Запустить «План»», то есть главная
 * кнопка звала переписать уже готовую главу. Когда все этапы закрыты, главного
 * действия нет: строка показывает «Глава завершена», а повторный запуск закрытого
 * этапа — это явный выбор автора и подтверждение (`stageRerunConfirm`).
 */
export function resolveCurrentStageIndex(
  stages: PipelineStage[],
  status: Record<string, boolean>,
  selectedId?: string | null
): number {
  if (stages.length === 0) return -1;
  if (selectedId) {
    const selected = stages.findIndex(stage => stage.id === selectedId);
    if (selected >= 0) return selected;
  }
  return stages.findIndex(stage => !status[stage.id]);
}

/**
 * Нужен ли этапу текст главы. Тот же гейт, что у пунктов меню «Анализ»: план и
 * проза живут без текста, всё остальное (мир, редактура, проверки, ревизия)
 * работает только по написанной главе.
 */
export function stageRequiresContent(kind: PipelineStageKind): boolean {
  return kind !== 'plan' && kind !== 'prose';
}

/**
 * Контур помощников: в пайплайне **нет этапа прозы** вовсе.
 *
 * Это не «этап выключен» (такое — ошибка конфигурации, её ловит
 * `pipelineValidation`), а осознанный состав пресета «Я пишу сам»: главу пишет
 * автор, а агенты советуют и проверяют. По этому предикату гаснет «Непрерывная
 * генерация» (прогонять по главам нечего) и загорается бейдж режима.
 *
 * Считается по полному составу пайплайна, а не по выполняемым этапам: если
 * «Текст» когда-нибудь выключат в обычном контуре, это ошибка, а не новый режим.
 */
export function isAssistantOnlyPipeline(stages: PipelineStage[]): boolean {
  return stages.length > 0 && !stages.some(stage => stage.kind === 'prose');
}

/**
 * Контур помощников для книги.
 *
 * Помимо явного пайплайна без прозы (`Book.pipeline`), авторский контур
 * задаётся и набором шагов книги без «Текста»: так устроены быстрый старт
 * (`generationConfig.steps: ['world']`) и книги, созданные до per-book
 * пайплайна. Если же «Текст» выключен в обычном контуре (`enabled: false` или
 * шаг есть в списке, но этап отключён), это ошибка настройки, а не режим
 * «Я пишу сам».
 */
/**
 * «Я пишу сам» в чистом виде: включён только «Мир» (может быть, служебный
 * world-этап), без плана, критики и ревизии. В отличие от «Мне помогает ИИ»
 * (там есть план/критика/ревизия), этому автору технические чипсы и запуск ИИ
 * в строке действий не нужны.
 */
export function isSelfWritingBook(book: Book | null | undefined): boolean {
  if (!book || !isAssistantBook(book)) return false;
  const stages = resolveRunStages(book);
  return stages.length > 0 && stages.every(stage => stage.kind === 'world');
}

export function isAssistantBook(book: Book | null | undefined): boolean {
  if (!book) return false;
  if (isAssistantOnlyPipeline(resolveEffectivePipeline(book).stages)) return true;
  if (book.pipeline) return false;
  const steps = book.generationConfig?.steps;
  if (!Array.isArray(steps) || steps.length === 0 || steps.includes('text')) return false;
  return isAssistantOnlyPipeline(resolveRunStages(book));
}

/**
 * Копия пайплайна с проставленными `systemPromptOverride` для этапов, чьи агенты
 * указаны в `overrides` (id агента → новый промпт). Этапы с агентами вне карты не
 * трогаются — так адаптация, выбранная частично, не затирает остальные промпты.
 */
export function withPromptOverrides(
  pipeline: Pipeline,
  overrides: Record<string, string>
): Pipeline {
  return {
    ...pipeline,
    stages: pipeline.stages.map(stage => {
      const override = overrides[stage.agentId];
      if (!override) return stage;
      return { ...stage, systemPromptOverride: override };
    }),
  };
}
