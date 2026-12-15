/**
 * План прогона до первого запроса: какие этапы, с какой главы, сколько глав,
 * каким каналом и с какими готовыми планами.
 *
 * Всё это — чтение книги и опций диалога, а не шаги цикла: `start` оставляет у
 * себя только записи в стор (готовые планы и расширение цели книги). Поэтому
 * «размер прогона ≠ цель книги» считается в одном месте и его видно целиком.
 */
import {
  DEFAULT_GENERATION_CHANNEL,
  type Book,
  type Chapter,
  type GenerationChannel,
} from '../types/book';
import type { PipelineStage } from '../types/pipeline';
import {
  isAssistantOnlyPipeline,
  resolveEffectivePipeline,
  resolveRunStages,
} from '../utils/pipelineResolve';
import { assessFinaleDistance, resolveRunPlan } from '../utils/finaleControl';
import { chapterVolume } from '../utils/volumeCounters';
import { isMainlineChapter } from '../utils/narrativeGraph';
import { isStageDone } from '../utils/stageStatus';

/** Готовый план главы из «Сценария книги»: применяется до генерации. */
interface RunStartChapterPlan {
  number: number;
  plan: string;
}

/** Опции запуска, которые решают состав прогона. */
interface RunStartOptions {
  stageIds?: string[];
  startNumber?: number;
  chaptersToGenerate?: number;
  pauseBetweenChapters?: boolean;
  channel?: GenerationChannel;
  chapterPlans?: RunStartChapterPlan[];
}

interface RunStartPlan {
  stages: PipelineStage[];
  startNumber: number;
  chaptersToGenerate: number;
  pauseBetweenChapters: boolean;
  channel: GenerationChannel;
  chapterPlans: RunStartChapterPlan[];
  config: Book['generationConfig'];
  /** Проверка «прогон длиннее остатка до финала»: запись делает вызывающий. */
  runPlan: ReturnType<typeof resolveRunPlan>;
}

type RunStartResolution = { plan: RunStartPlan } | { error: string };

/**
 * Номер последней главы, у которой есть текст (0 — книга ещё не начата).
 *
 * Это ответ на вопрос «докуда написано», а **не** точка старта прогона: при
 * «дырке» (главы 1 и 3 с текстом, 2 пустая) последняя написанная — 3, а
 * начинать нужно со 2.
 */
export function lastWrittenChapterNumber(book: Book | null | undefined): number {
  if (!book) return 0;
  return book.chapters.reduce(
    (max, chapter) => ((chapter.content || '').trim() ? Math.max(max, chapter.number) : max),
    0
  );
}

/**
 * Состояние одного обязательного этапа главы по сохранённым фактам книги.
 *
 * Прогон не хранит отдельный «рантайм-статус» между запусками: после закрытия
 * вкладки правдой остаётся книга (`plan`, `content`, `stageMarks`,
 * `isChapterActualized`). Поэтому состояние этапа выводится из `isStageDone`, а
 * не из «есть ли текст главы» — иначе оборванный прогон после прозы пропускал
 * Критику, Ревизию и Мир.
 */
export interface ChapterStageState {
  stage: PipelineStage;
  done: boolean;
}

/** Состояния всех этапов главы в порядке пайплайна. */
export function resolveChapterStageStates(
  book: Book | null | undefined,
  chapter: Chapter | null | undefined,
  stages?: PipelineStage[]
): ChapterStageState[] {
  if (!book || !chapter) return [];
  const effectiveStages = stages ?? resolveRunStages(book);
  return effectiveStages.map(stage => ({
    stage,
    done: isStageDone(stage, book, chapter),
  }));
}

/** Первый незавершённый обязательный этап главы (или `null`, если всё готово). */
export function nextPendingChapterStage(
  book: Book | null | undefined,
  chapter: Chapter | null | undefined,
  stages?: PipelineStage[]
): PipelineStage | null {
  return resolveChapterStageStates(book, chapter, stages).find(item => !item.done)?.stage ?? null;
}

/** Глава пройдена целиком по всем этапам выбранного контура. */
export function isChapterRunComplete(
  book: Book | null | undefined,
  chapter: Chapter | null | undefined,
  stages?: PipelineStage[]
): boolean {
  if (!book || !chapter) return false;
  const effectiveStages = stages ?? resolveRunStages(book);
  if (effectiveStages.length === 0) return !!(chapter.content || '').trim();
  return effectiveStages.every(stage => isStageDone(stage, book, chapter));
}

/** Целевое число глав книги — единая точка для плана прогона и его границ. */
export function resolveBookTargetChapter(book: Book | null | undefined): number {
  if (!book) return 1;
  return Math.max(1, assessFinaleDistance(book).target);
}

/**
 * Фронтир книги — **первая** глава основной линии, которая не прошла все
 * обязательные этапы контура. С неё прогон и должен начинаться по умолчанию.
 *
 * Раньше фронтир считался только по наличию текста. После остановки посреди
 * главы (текст записан, Критика/Ревизия/Мир ещё нет) это перескакивало на
 * следующую пустую главу: незавершённые этапы уже написанной главы терялись.
 * Теперь «написана» = пройдены все этапы (`isStageDone`), а первая глава с
 * незакрытым этапом становится точкой возобновления. Внутри главы сам прогон
 * пропускает уже выполненные этапы и начинает с первого незавершённого.
 *
 * Все главы пройдены — следующая за последней (её ограничит цель книги в
 * `resolveRunStart`).
 */
export function resolveFrontierChapterNumber(
  book: Book | null | undefined,
  stages?: PipelineStage[]
): number {
  if (!book?.chapters?.length) return 1;
  const effectiveStages = stages ?? resolveRunStages(book);
  const mainline = book.chapters
    .filter(chapter => isMainlineChapter(chapter))
    .slice()
    .sort((left, right) => left.number - right.number);
  const pending = mainline.find(chapter => {
    if (isChapterRunComplete(book, chapter, effectiveStages)) return false;
    // Готовая глава без единого следа прогона — авторский текст (или глава из
    // старой версии): по умолчанию не переписываем её и не запускаем по ней
    // заново анализ с ревизией. Возобновляем только главу, в которой прогон
    // действительно начинался: есть провенанс, отметки этапов или анализ.
    if (!(chapter.content || '').trim()) return true;
    const marks = chapter.stageMarks;
    const hasMarks = !!marks && Object.values(marks).some(group => !!group && Object.keys(group).length > 0);
    return !!(chapter.run || chapter.pendingRun || chapter.analysis || hasMarks);
  });
  if (pending) return pending.number;
  const lastNumber = mainline.length > 0
    ? mainline.reduce((max, chapter) => Math.max(max, chapter.number), 0)
    : lastWrittenChapterNumber(book);
  return lastNumber + 1;
}

/** Глава с готовым текстом в диапазоне прогона: номер, название, объём. */
export interface ReplannedChapter {
  number: number;
  title: string;
  words: number;
}

/**
 * Главы с текстом, у которых прогон пересоберёт план.
 *
 * Текст прогон **не** заменяет: этап «Текст» пропускает главу с готовым текстом
 * (`stageFinishStatus`), ревизия такую главу тоже не трогает. А вот план
 * собирается заново и затирает прежний — это и есть настоящая потеря при старте
 * ниже фронтира, о ней и спрашивает `ChapterReplanDialog`.
 *
 * Функция отвечает на один вопрос — «что пересоберётся»: её читают и подсказка
 * старта, и подтверждение. Пустые главы в список не попадают: их допишут как
 * обычно, терять нечего.
 */
export function chaptersReplannedBy(
  book: Book | null | undefined,
  startNumber: number,
  chaptersToGenerate: number
): ReplannedChapter[] {
  if (!book?.chapters?.length) return [];
  const start = Math.max(1, Math.floor(startNumber) || 1);
  const count = Math.max(1, Math.floor(chaptersToGenerate) || 1);
  const end = start + count - 1;

  return book.chapters
    .filter(chapter => (chapter.content || '').trim().length > 0)
    .filter(chapter => chapter.number >= start && chapter.number <= end)
    .slice()
    .sort((left, right) => left.number - right.number)
    .map(chapter => ({
      number: chapter.number,
      title: chapter.title?.trim() || `Глава ${chapter.number}`,
      words: chapterVolume(chapter).words,
    }));
}

/**
 * Этапы прогона: явные id из диалога важнее пайплайна книги, но если в пайплайне
 * нет ни одного выбранного id — идём по пайплайну (иначе прогон пуст).
 */
function resolveStages(book: Book, options?: RunStartOptions): PipelineStage[] {
  const pipeline = resolveRunStages(book);
  const wanted = options?.stageIds;
  if (!wanted || wanted.length === 0) return pipeline;
  const picked = pipeline.filter(stage => wanted.includes(stage.id));
  return picked.length > 0 ? picked : pipeline;
}

/** Разрешает запуск: план прогона или причина, по которой он невозможен. */
export function resolveRunStart(
  book: Book,
  _activeChapterId: string | null,
  options?: RunStartOptions
): RunStartResolution {
  const stages = resolveStages(book, options);
  if (stages.length === 0) {
    return {
      error: 'Не выбран ни один этап генерации. Включите хотя бы «Текст» в пайплайне.',
    };
  }
  // Контур «Я пишу сам»: прогонять по главам нечего — текст пишет автор. Честный
  // отказ вместо «прогона», который молча ничего не напишет.
  if (isAssistantOnlyPipeline(resolveEffectivePipeline(book).stages)) {
    return {
      error: 'В режиме «Я пишу сам» главы пишет автор — прогонять по главам нечего.',
    };
  }
  const config = book.generationConfig;
  // С какой главы идём: явный номер важнее. Иначе — с первого незавершённого
  // этапа первой неполной главы, а не с «первой главы без текста»: иначе после
  // остановки на Критике/Ревизии/Мире уже написанной главы прогон уходил бы на
  // следующую пустую главу и терял незавершённые этапы.
  const frontier = resolveFrontierChapterNumber(book, stages);
  const startNumber = Math.max(
    1,
    Math.floor(options?.startNumber ?? frontier) || 1
  );
  const target = resolveBookTargetChapter(book);

  // Завершённый прогон не перезапускается: если фронтир уже за установленной
  // целью книги, новых глав сверх `targetChapterCount` не создаём.
  if (startNumber > target) {
    return {
      error: `Цель книги — ${target} гл. Она уже достигнута, а незавершённых этапов не осталось. Новые главы сверх цели не создаются — измените цель книги в настройках, если нужно продолжение.`,
    };
  }

  // Размер прогона не может выйти за установленную цель книги: раньше запрос
  // «6 глав» при цели 5 молча двигал цель до 7. Цель меняет только автор.
  const maxChapters = Math.max(0, target - startNumber + 1);
  const requested = Math.max(
    1,
    Math.floor(options?.chaptersToGenerate ?? maxChapters) || 1
  );
  const chaptersToGenerate = Math.min(requested, maxChapters);

  // Без прозы допустим только прогон по **готовым** главам (проверка/аудит
  // уже написанного). Если в диапазоне есть пустая глава, «Готово» было бы
  // ложью: прогон не напишет её.
  if (!stages.some(stage => stage.kind === 'prose')) {
    const runChapters = book.chapters.filter(
      chapter =>
        chapter.number >= startNumber &&
        chapter.number < startNumber + chaptersToGenerate
    );
    const allReady =
      runChapters.length === chaptersToGenerate &&
      runChapters.every(chapter => (chapter.content || '').trim().length > 0);
    if (!allReady) {
      return {
        error:
          'Этап «Текст» выключен, а в диапазоне прогона есть пустые главы. Включите «Текст» или выберите только готовые главы.',
      };
    }
  }

  // Завершённый прогон не перезапускается даже при явно выбранном диапазоне:
  // если в нём нет ни одной незавершённой главы/этапа, не тратим вызовы впустую.
  const hasPendingWork = Array.from({ length: chaptersToGenerate }, (_, index) => {
    const number = startNumber + index;
    const chapter = book.chapters.find(item => item.number === number);
    return !chapter || !isChapterRunComplete(book, chapter, stages);
  }).some(Boolean);
  if (!hasPendingWork) {
    return {
      error: `В выбранном диапазоне (главы ${startNumber}–${startNumber + chaptersToGenerate - 1}) все обязательные этапы уже выполнены — завершённый прогон не перезапускается.`,
    };
  }

  const chapterPlans = (options?.chapterPlans ?? []).filter(
    item => item.number >= 1 && item.number <= target
  );

  return {
    plan: {
      stages,
      startNumber,
      chaptersToGenerate,
      pauseBetweenChapters: options?.pauseBetweenChapters ?? config?.pauseBetweenChapters ?? true,
      // Канал прогона: явный выбор диалога важнее конфига книги.
      channel: options?.channel ?? config?.channel ?? DEFAULT_GENERATION_CHANNEL,
      chapterPlans,
      config,
      runPlan: resolveRunPlan(book, { startNumber, chaptersToGenerate }),
    },
  };
}
