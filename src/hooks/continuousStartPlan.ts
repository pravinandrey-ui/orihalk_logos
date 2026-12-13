/**
 * План прогона до первого запроса: какие этапы, с какой главы, сколько глав,
 * каким каналом и с какими готовыми планами.
 *
 * Всё это — чтение книги и опций диалога, а не шаги цикла: `start` оставляет у
 * себя только записи в стор (готовые планы и расширение цели книги). Поэтому
 * «размер прогона ≠ цель книги» считается в одном месте и его видно целиком.
 */
import { DEFAULT_GENERATION_CHANNEL, type Book, type GenerationChannel } from '../types/book';
import type { PipelineStage } from '../types/pipeline';
import {
  isAssistantOnlyPipeline,
  resolveEffectivePipeline,
  resolveRunStages,
} from '../utils/pipelineResolve';
import { assessFinaleDistance, resolveRunPlan } from '../utils/finaleControl';
import { chapterVolume } from '../utils/volumeCounters';
import { isMainlineChapter } from '../utils/narrativeGraph';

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
 * Фронтир книги — **первая** глава основной линии без текста. С неё прогон и
 * должен начинаться по умолчанию: иначе «пишем до конца» при написанной первой
 * главе давало бы главы 1–4 вместо 2–5, а пустая глава в середине не была бы
 * написана никогда (`max + 1` перешагивал через неё, и «дырка» оставалась
 * навсегда). Планы написанных глав дальше по списку прогон пересоберёт — об этом
 * честно предупреждает `chapterReplan` (`chaptersReplannedBy`).
 *
 * Все главы написаны — следующая за последней.
 */
export function resolveFrontierChapterNumber(book: Book | null | undefined): number {
  if (!book?.chapters?.length) return 1;
  const pending = book.chapters
    .filter(chapter => isMainlineChapter(chapter))
    .filter(chapter => !(chapter.content || '').trim())
    .map(chapter => chapter.number)
    .sort((left, right) => left - right)[0];
  return pending ?? lastWrittenChapterNumber(book) + 1;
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
  activeChapterId: string | null,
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
  // С какой главы идём: явный номер важнее. Иначе — с первой главы без текста,
  // если активная глава уже написана: прогон не переписывает готовый текст.
  const active =
    book.chapters.find(chapter => chapter.id === activeChapterId) ?? book.chapters[0];
  const activeHasText = !!(active?.content || '').trim();
  const fallbackStart = activeHasText
    ? resolveFrontierChapterNumber(book)
    : active?.number ?? 1;
  const startNumber = options?.startNumber ?? fallbackStart;
  // Размер прогона ≠ целевое число глав книги: по умолчанию идём до финала.
  const chaptersToGenerate = Math.max(
    1,
    options?.chaptersToGenerate ?? assessFinaleDistance(book).remaining
  );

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

  return {
    plan: {
      stages,
      startNumber,
      chaptersToGenerate,
      pauseBetweenChapters: options?.pauseBetweenChapters ?? config?.pauseBetweenChapters ?? true,
      // Канал прогона: явный выбор диалога важнее конфига книги.
      channel: options?.channel ?? config?.channel ?? DEFAULT_GENERATION_CHANNEL,
      chapterPlans: options?.chapterPlans ?? [],
      config,
      runPlan: resolveRunPlan(book, { startNumber, chaptersToGenerate }),
    },
  };
}
