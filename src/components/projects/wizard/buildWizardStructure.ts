/**
 * Сборка структуры книги для мастера настройки — вынесено из `SetupWizard`.
 *
 * Три источника структуры складываются в один результат:
 *  1. **сид брифа** — детерминированные главы, персонажи и линии из замысла;
 *  2. **«Сеятель из брифа»** — необязательное уточнение сида моделью;
 *  3. **«Архитектор книги»** — названия и планы глав, когда автор явно попросил
 *     структуру («Сгенерировать структуру» на шаге «Объём и план»).
 *
 * Ключевое правило: явный запрос структуры даёт **все** названия. Раньше
 * архитектор вызывался только когда бриф глав не даёт, и при наличии брифа часть
 * глав оставалась номерной. Теперь бриф уходит в его контекст, а названия берутся
 * у модели; сид при этом применяется без глав (`chapters: false`), чтобы не
 * перетереть их болванками.
 *
 * Модуль не трогает сторы и состояние React: вход — настройки мастера, выход —
 * книга-заготовка и список глав. Поэтому мастер остаётся про интерфейс.
 */
import type { Book, BookKind, TargetAudience } from '../../../types/book';
import type { CreativeBrief } from '../../../types/creativeBrief';
import {
  buildBriefSeed,
  mergeBriefSeedPlotLines,
  type BriefSeed,
} from '../../../utils/briefSeed';
import {
  describeOutlineTitles,
  fitOutlineToCount,
  type OutlineChapterTitle,
} from '../../../utils/outlineTitles';
import { errorMessage } from '../../../utils/jsonValue';
import {
  collectionPlaceholderOutline,
  runBookArchitect,
  runBriefSeeder,
  runCollectionArchitect,
} from '../../../agents/runner';
import type { CollectionStoryOutline } from '../../../agents/collectionOutlineSchema';
import type { BookAct } from '../../../types/plotLine';

interface BuildWizardStructureArgs {
  kind: BookKind;
  title: string;
  genre: string;
  synopsis: string;
  creativeBrief: CreativeBrief | null;
  targetAudience?: TargetAudience;
  /** Плановое число глав: столько названий должно быть на выходе. */
  targetChapterCount: number;
  storyCount: number;
  chaptersPerStory: number;
  /** «Сгенерировать структуру» — явный запрос названий у модели. */
  generateStructure: boolean;
  outlineMode: 'agent' | 'manual';
  refineSeedWithAi: boolean;
  hasKey: boolean;
  /**
   * Сид, разобранный из ответа «Сеятеля» в чате. Он уже уточнён моделью, поэтому
   * заменяет детерминированный и повторно через API не запрашивается.
   */
  chatSeed?: BriefSeed | null;
  /**
   * Канал «Архитектора»: API или внешний чат. Выбор автора в мастере — второй
   * канал не «деградация», а полноценный: структура из чата разбирается тем же
   * парсером и применяется тем же `applyBookOutline`.
   */
  structureChannel: 'api' | 'external';
  /** Структура книги, разобранная из ответа чата: важнее API-вызова. */
  chatOutline?: OutlineChapterTitle[] | null;
  /** Рассказы сборника, разобранные из ответа чата: важнее API и заготовок. */
  chatCollectionOutline?: CollectionStoryOutline[] | null;
  /** Прогресс-подпись для панели создания. */
  onSubstep: (label: string) => void;
  /** Мягкая отмена между подшагами. */
  isCancelled: () => boolean;
}

interface WizardStructure {
  /** Ровно плановое число глав или `null`, если структуру не просили. */
  outline: OutlineChapterTitle[] | null;
  briefSeed: BriefSeed | null;
  briefSeedRefined: boolean;
  collectionOutline: CollectionStoryOutline[] | null;
  /** Карта актов от архитектора книги (или null — тогда пульт строит проекцию). */
  acts: BookAct[] | null;
  /** «Названий от модели: 8 из 12 — остальные пронумерованы». */
  titleNote: string | null;
  /** Создание прервано автором между подшагами. */
  cancelled: boolean;
}

const EMPTY: WizardStructure = {
  outline: null,
  briefSeed: null,
  briefSeedRefined: false,
  collectionOutline: null,
  acts: null,
  titleNote: null,
  cancelled: false,
};

/**
 * Что реально случится со структурой при создании. Один и тот же ответ используется
 * и подписью на шаге «Запуск», и сценарием сборки: раньше экран обещал
 * «Архитектор книги», даже когда канал внешний и ответ чата не разобран —
 * архитектор в том случае не вызывался вовсе.
 */
export type StructureFact =
  /** Разобранный ответ чата будет применён. */
  | 'chat'
  /** Разбор есть, но выбран API: в сборку он не уйдёт. */
  | 'chat-unused'
  /** Будет вызван API-архитектор. */
  | 'architect'
  /** Архитектор сборника (рассказы), не книжный. */
  | 'collection-architect'
  /** Внешний чат без разобранного ответа: структура не соберётся. */
  | 'external-pending'
  /** API без ключа: структура не соберётся. */
  | 'no-key'
  /** Структуру не просили — планы глав строятся по ходу генерации. */
  | 'manual';

export interface StructureFactArgs {
  outlineMode: 'agent' | 'manual';
  structureChannel: 'api' | 'external';
  hasKey: boolean;
  /** Разобранный ответ, который действительно уйдёт в сборку. */
  appliedChatCount: number;
  /** Разобранный ответ вообще (в том числе при канале API). */
  parsedChatCount: number;
  kind: BookKind;
}

export function resolveStructureFact(args: StructureFactArgs): StructureFact {
  const { outlineMode, structureChannel, hasKey, appliedChatCount, parsedChatCount, kind } = args;
  if (appliedChatCount > 0) return 'chat';
  if (parsedChatCount > 0) return 'chat-unused';
  if (outlineMode === 'manual') return 'manual';
  // Внешний канал без разобранного ответа: вызывать некого и нечего — вторая
  // попытка через API противоречила бы выбору автора и тратила бы ключ.
  if (structureChannel === 'external') return 'external-pending';
  if (!hasKey) return 'no-key';
  return kind === 'collection' ? 'collection-architect' : 'architect';
}

/** Факт вызова книжного «Архитектора» — общий для подписи и для сборки. */
export function willRunBookArchitect(args: {
  generateStructure: boolean;
  outlineMode: 'agent' | 'manual';
  structureChannel: 'api' | 'external';
  hasKey: boolean;
  chatOutlineReady: boolean;
  kind: BookKind;
}): boolean {
  return (
    args.generateStructure &&
    resolveStructureFact({
      outlineMode: args.outlineMode,
      structureChannel: args.structureChannel,
      hasKey: args.hasKey,
      appliedChatCount: 0,
      parsedChatCount: 0,
      kind: args.kind,
    }) === 'architect' &&
    !args.chatOutlineReady
  );
}

export async function buildWizardStructure(
  args: BuildWizardStructureArgs
): Promise<WizardStructure> {
  const {
    kind,
    title,
    genre,
    synopsis,
    creativeBrief,
    targetAudience,
    targetChapterCount,
    storyCount,
    chaptersPerStory,
    generateStructure,
    outlineMode,
    refineSeedWithAi,
    hasKey,
    chatSeed,
    structureChannel,
    chatOutline,
    chatCollectionOutline,
    onSubstep,
    isCancelled,
  } = args;

  const target = Math.max(1, Math.round(targetChapterCount) || 1);
  const cancelled = (): WizardStructure => ({ ...EMPTY, cancelled: true });

  /** Книга-заготовка: агенту нужны промпт, маршрут модели и контекст. */
  const makeBook = (id: string, kindOverride?: BookKind): Book => ({
    id,
    title: title.trim(),
    genre: genre.trim() || 'Художественная литература',
    synopsis: synopsis.trim(),
    ...(kindOverride ? { kind: kindOverride } : {}),
    ...(creativeBrief ? { creativeBrief } : {}),
    ...(targetAudience ? { targetAudience } : {}),
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });

  // Сид брифа: главы по крючкам/поворотам/финалу, сюжеты, персонажи и локации.
  const deterministicSeed: BriefSeed | null = creativeBrief
    ? buildBriefSeed(creativeBrief, target)
    : null;
  let briefSeed = deterministicSeed;
  let briefSeedRefined = false;
  const briefProvidesChapters = !!deterministicSeed && deterministicSeed.chapters.length > 0;

  // Сид из чата важнее детерминированного: «Сеятель» в режиме внешнего чата уже
  // разложил замысел на главы, поэтому второй запрос через API не нужен.
  const chatSeedTotal = chatSeed
    ? chatSeed.chapters.length +
      chatSeed.plotLines.length +
      chatSeed.characters.length +
      chatSeed.locations.length
    : 0;
  if (chatSeed && chatSeedTotal > 0) {
    briefSeed = mergeBriefSeedPlotLines(chatSeed, deterministicSeed);
    briefSeedRefined = true;
  } else if (creativeBrief && refineSeedWithAi && hasKey) {
    onSubstep('Уточнение структуры из брифа…');
    try {
      const refined = await runBriefSeeder(makeBook('setup-wizard-seed'), target);
      // Пустой ответ модели не должен обнулить структуру из брифа.
      if (refined.chapters.length > 0 || !briefProvidesChapters) {
        briefSeed = refined;
        briefSeedRefined = true;
      }
    } catch {
      // Фолбэк — детерминированный сид брифа.
    }
    if (isCancelled()) return cancelled();
  }

  let outline: OutlineChapterTitle[] | null = null;
  let titleNote: string | null = null;
  let architectActs: BookAct[] | null = null;

  // Структура из чата важнее API-вызова: автор уже получил её от модели и
  // разобрал тем же парсером, второй раз спрашивать нечего (и ключ не тратится).
  const chatOutlineReady =
    kind !== 'collection' && !!chatOutline && chatOutline.length > 0 ? chatOutline : null;
  if (chatOutlineReady) {
    const fitted = fitOutlineToCount(chatOutlineReady, target);
    outline = fitted.outline;
    titleNote = describeOutlineTitles(fitted, target);
  } else if (
    // «Архитектор книги» вызывается на явный запрос структуры — независимо от
    // брифа: бриф уходит в его контекст, названия остаются согласованными, но
    // приходят от модели, а не из болванок. У сборника свой архитектор рассказов.
    // Условие — тот же предикат, что печатает факт на шаге «Запуск»: внешний
    // канал без разобранного ответа архитектора не вызывает.
    willRunBookArchitect({
      generateStructure,
      outlineMode,
      structureChannel,
      hasKey,
      chatOutlineReady: !!chatOutlineReady,
      kind,
    })
  ) {
    onSubstep('Сборка структуры…');
    let generated: OutlineChapterTitle[];
    try {
      generated = await runBookArchitect(makeBook('setup-wizard-temp'), target);
      // Архитектор возвращает карту актов необъявленным свойством массива глав:
      // сохраняем её в книгу вместе со структурой.
      const rawActs = (generated as unknown as { acts?: BookAct[] }).acts;
      architectActs = Array.isArray(rawActs) && rawActs.length > 0 ? rawActs : null;
    } catch (error: unknown) {
      throw new Error(
        `Не удалось собрать структуру книги: ${errorMessage(error, 'ошибка')}. Можно создать книгу без структуры — планы построятся по ходу генерации.`,
        { cause: error }
      );
    }
    if (generated.length > 0) {
      const fitted = fitOutlineToCount(generated, target);
      outline = fitted.outline;
      titleNote = describeOutlineTitles(fitted, target);
    }
    if (isCancelled()) return cancelled();
  }

  // Сборник: структура рассказов создаётся всегда. «Архитектор сборника» даёт
  // рассказы с темами и планами глав; без ключа (или без запроса структуры) —
  // заготовки рассказов, которые автор наполнит сам.
  let collectionOutline: CollectionStoryOutline[] | null = null;
  if (kind === 'collection') {
    // Рассказы из чата — тот же приоритет: разобранное важнее собственного
    // запроса, заготовки остаются лишь пустой деградацией.
    const chatStories =
      chatCollectionOutline && chatCollectionOutline.length > 0 ? chatCollectionOutline : null;
    if (chatStories) {
      onSubstep('Рассказы из чата…');
      collectionOutline = chatStories;
    } else {
      const canAskModel = generateStructure && structureChannel === 'api' && hasKey;
      onSubstep(canAskModel ? 'Сборка рассказов…' : 'Заготовки рассказов…');
      collectionOutline = canAskModel
        ? await runCollectionArchitect(
            makeBook('setup-wizard-collection', 'collection'),
            storyCount,
            chaptersPerStory
          )
        : collectionPlaceholderOutline(storyCount, chaptersPerStory);
    }
    if (isCancelled()) return cancelled();
  }

  return {
    outline,
    briefSeed,
    briefSeedRefined,
    collectionOutline,
    acts: architectActs,
    titleNote,
    cancelled: false,
  };
}
