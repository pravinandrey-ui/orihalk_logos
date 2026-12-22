/** Билдеры user-промптов: контекст книги + задача этапа (их же использует внешний контур). */

import { Book } from '../../types/book';
import type { BuiltInAgentId } from '../../types/agent';
import { getRelevantContext } from '../../utils/contextBuilder';
import { registerStablePromptPrefix } from '../../utils/contextSession';
import { buildStyleInstruction, renderTargetAudience } from '../../data/styleInstruction';
import { normalizeChapterTitle } from '../../utils/chapterTitle';
import { getLibraryOverlay } from '../../stores/useLibraryStore';
import { buildGenreResolver } from '../../utils/genreOverlay';
import { canonicalizeGenres } from '../../data/genreAliases';
import {
  resolveHumanizationLevel,
  strictCriticRequired,
} from '../../utils/humanizationLevel';
import { buildFinalePlanBlock, buildFinaleRoadBlock } from '../../utils/finalePromptBlocks';
import { ideasBlockFor, sourceChapterFor } from '../../utils/chapterIdeas';
import { buildCreativeBriefContext } from '../../types/creativeBrief';
import { normalizeChaptersPerStory, normalizeStoryCount } from '../../utils/collectionDefaults';
import { renderStyleRulesBlock, styleVarianceInstruction } from '../../utils/styleRules';
import { buildVoiceSampleBlock } from '../../utils/voice';
import { buildStyleFeedbackBlock, hasStyleFeedback } from '../../utils/styleFeedback';
import { AUTHOR_FEEDBACK_PASSPORT } from '../../types/revision';
import { buildStyleMemoryBlock } from '../../utils/styleMemory';
import {
  buildProseQualityBlock,
  buildProseQualityReport,
} from '../../utils/proseQuality';
import { buildGenreCraftBlock } from '../../data/genreCraft';
import { buildChapterContractBlock } from '../../utils/chapterContract';
import { seriesContextFromMeta } from '../../types/series';
import { getBookList } from '../../utils/storage';
import { buildCanonBlock } from '../../utils/canonGate';
import {
  buildQualityProfileBlock,
  resolveQualityProfile,
  toProseQualityOptions,
} from '../../utils/qualityProfile';
import { buildScenePlanBlock } from '../../utils/scenePlan';
import { resolveOptionalChapterWordRange } from '../../utils/chapterVolume';
import { ancestorsOf, branchOf, buildNarrativeGraph } from '../../utils/narrativeGraph';
import { getEditorPrefs } from '../../utils/uiPrefs';
import { normalizeIdeasCount, resolveIdeasCount } from '../../utils/generationPrefs';

import { analysisContext, buildFocusText } from './context';
import { getAgentContract } from './stageContracts';

export function splitPlanTitle(raw: string): { title: string; plan: string } {
  const text = raw ?? '';
  const lines = text.split('\n');
  const firstIdx = lines.findIndex(line => line.trim().length > 0);
  const firstLine = firstIdx >= 0 ? lines[firstIdx] : '';
  const match = firstLine.match(
    /^\s*(?:[*_#>]+\s*)*НАЗВАНИЕ(?:\s+ГЛАВЫ)?\s*[*_]*(?:\s*[:—–-]+)\s*[*_]*\s*(.+?)\s*$/i
  );
  if (!match) return { title: '', plan: text };

  // Название из модели проходит тот же нормализатор, что и ручной ввод:
  // длина ограничена, хвостовое многоточие снято.
  const title = normalizeChapterTitle(match[1]);
  const plan = lines
    .filter((_, i) => i !== firstIdx)
    .join('\n')
    .replace(/^\s*\n+/, '')
    .trimEnd();
  return { title, plan };
}

/**
 * Страховка заголовков глав. Если действующий системный промпт планировщика не
 * требует строки «НАЗВАНИЕ: …» — например, книга несёт свой `systemPromptOverride`
 * из мастера настройки или у пользователя сохранён старый промпт — дописываем
 * короткое требование прямо в задание. На диск ничего не пишется, а когда
 * инструкция в системном промпте уже есть, задание остаётся прежним.
 */
export function withTitleDirective(systemPrompt: string, userPrompt: string): string {
  if (/НАЗВАНИЕ/i.test(systemPrompt)) return userPrompt;
  return `${userPrompt}\n\n[ФОРМАТ ОТВЕТА]\nПервая строка ответа — ровно одна: «НАЗВАНИЕ: <короткое название главы, 3–7 слов>». Сразу после неё начинается план главы.`;
}

/* ------------------------------------------------------------------ */
/* Билдеры user-промптов                                               */
/*                                                                     */
/* Вынесены из раннеров, чтобы их переиспользовал внешний контур       */
/* (buildExternalStagePrompt): там промпт собирается тем же кодом, но   */
/* уходит в сторонний чат вручную, а не через наш API.                 */
/* ------------------------------------------------------------------ */

/**
 * Склейка непустых блоков промпта. Пустой блок (у сборника нет блоков финала
 * книги) не оставляет в задании пустых абзацев и заголовков-сирот.
 */
export function joinBlocks(blocks: Array<string | undefined>, separator = '\n\n'): string {
  return blocks
    .map(block => (block || '').trim())
    .filter(Boolean)
    .join(separator);
}

/**
 * «Указание на прогон»: сессионное влияние автора («больше действия, меньше
 * описаний природы»), а не свойство книги.
 *
 * Блок условный: пустого заголовка без текста не бывает — пустая строка значит
 * «указания нет». Граница сформулирована в самом блоке, иначе модель читает
 * пожелание как разрешение отменить канон и план завершения.
 */
function buildRunDirectiveBlock(directive?: string): string {
  const text = (directive || '').trim();
  if (!text) return '';
  return `[УКАЗАНИЕ НА ПРОГОН]\n${text}\nДействует до конца этого прогона: не отменяй канон и назначение главы из плана завершения — меняй только подачу.`;
}

/**
 * Стилевой профиль книги с целевой аудиторией — единый блок для прозы, ревизии
 * и редактуры. Каталог авторов не передаём: стиль резолвится из снимка
 * `styleProfile`, поэтому генерация не зависит от загрузки каталога.
 *
 * Поверх профиля добавляются правила книги (`styleRules` / `styleAvoid`) и
 * строка «Гибкость манеры» — единственное место, где жёсткость профиля
 * задаётся словами: без неё операторы выполнялись буквально из главы в главу.
 */
export function buildBookStyleBlock(book: Book): string {
  const genres = canonicalizeGenres(book.genre ? book.genre.split(/[,;/]+/) : []);
  // Книга без стилевого профиля (импорт, ранний черновик, ручная настройка без
  // пресета) не имеет ни авторов, ни тона — единственной рамкой манеры остаётся
  // жанр. Собираем блок тем же `buildStyleInstruction`, чтобы жанровое
  // руководство попало к писателю, редактору и ревизору, а не пропало: контекст
  // книги они читают с `includeGenreGuidance: false`, считая жанр частью стиля.
  const profile = book.styleConfig
    ? buildStyleInstruction(
        book.styleConfig.selectedAuthors.map(a => ({
          name: a.authorName,
          styleProfile: a.styleProfile,
        })),
        book.styleConfig.selectedGenres,
        book.styleConfig.customToneInstructions,
        book.styleConfig.userQuotes,
        book.targetAudience,
        buildGenreResolver(getLibraryOverlay())
      )
    : buildStyleInstruction(
        [],
        genres,
        undefined,
        undefined,
        book.targetAudience,
        buildGenreResolver(getLibraryOverlay())
      );

  return joinBlocks([
    profile,
    buildVoiceSampleBlock(book.styleConfig?.voiceSample),
    renderStyleRulesBlock(book.styleConfig),
    styleVarianceInstruction(book.styleConfig?.styleVariance),
  ]);
}

/**
 * Только блок аудитории (без стилевого синтеза) — для критиков и бета-читателей,
 * которым нужна рамка ожиданий читателя, а не манеры письма.
 */
function buildAudienceBlock(book: Book): string {
  return renderTargetAudience(book.targetAudience).trim();
}

/* ------------------------------------------------------------------ */
/* Порядок блоков и стабильный префикс                                */
/*                                                                     */
/* Prompt cache попадает только в **общий префикс** запроса. Пока      */
/* стабильные блоки (стиль, аудитория) стояли ниже изменчивого         */
/* контекста Библии, авто-кэш OpenAI/DeepSeek промахивался на первом же */
/* блоке, а Anthropic кэшировал только system — часто меньше           */
/* минимального кэшируемого префикса. Порядок здесь зафиксирован       */
/* константой, а не «на глаз»: страж `promptPrefix.test.ts` проверяет,  */
/* что каждый встроенный агент его соблюдает.                          */
/* ------------------------------------------------------------------ */

/** Блоки user-промпта. Идентификаторы — для стража порядка, не для текста. */
export type PromptBlockId =
  | 'targets'
  | 'style'
  | 'audience'
  | 'context'
  | 'canon'
  | 'voices'
  | 'dialogue'
  | 'scene'
  | 'quality'
  | 'finaleRoad'
  | 'finalePlan'
  | 'finaleCluster'
  | 'pov'
  | 'branch'
  | 'ideas'
  | 'styleMemory'
  | 'antiRepeat'
  | 'genreCraft'
  | 'scenePlan'
  | 'continuation'
  | 'plan'
  | 'runDirective'
  | 'chapter'
  | 'passport'
  | 'feedback'
  | 'task'
  | 'instruction';

/**
 * Канонический порядок блоков задания: от неизменного к изменчивому.
 *
 * Верхние три — стабильный префикс книги (меняются только при правке стиля,
 * аудитории или объёмов), всё ниже меняется от главы к главе.
 */
export const PROMPT_BLOCK_STABILITY: Record<PromptBlockId, 'stable' | 'volatile'> = {
  targets: 'stable',
  style: 'stable',
  audience: 'stable',
  context: 'volatile',
  finaleRoad: 'volatile',
  finalePlan: 'volatile',
  finaleCluster: 'volatile',
  canon: 'volatile',
  voices: 'volatile',
  dialogue: 'volatile',
  scene: 'volatile',
  quality: 'volatile',
  antiRepeat: 'volatile',
  genreCraft: 'volatile',
  scenePlan: 'volatile',
  continuation: 'volatile',
  // Точка зрения и ветка — свойства **этой** главы: они меняются от главы к
  // главе так же, как план, и в кэшируемый префикс попасть не могут.
  pov: 'volatile',
  branch: 'volatile',
  ideas: 'volatile',
  styleMemory: 'volatile',
  plan: 'volatile',
  // Указание автора на прогон меняется от прогона к прогону (и может быть снято
  // на ходу), поэтому в кэшируемый префикс книги он попасть не может.
  runDirective: 'volatile',
  chapter: 'volatile',
  passport: 'volatile',
  feedback: 'volatile',
  task: 'volatile',
  instruction: 'volatile',
};

/**
 * Какие стабильные блоки получает агент — единственное место этого решения.
 *
 * `audience` не добавляется туда, где он уже приходит внутри стилевого профиля
 * (`buildStyleInstruction` рисует `[ЦЕЛЕВАЯ АУДИТОРИЯ]` сам): дубль того же
 * текста в промпте — это те же токены, заплаченные дважды.
 */
const STABLE_LEAD: Record<BuiltInAgentId, Array<'targets' | 'style' | 'audience'>> = {
  outliner: ['targets'],
  writer: ['targets', 'style'],
  editor: ['style'],
  entityExtractor: [],
  continuityChecker: ['audience'],
  betaReader: ['audience'],
  critic: ['audience'],
  reviser: ['targets', 'style'],
};

/** Порядок блоков у каждого встроенного агента (сверху вниз). */
export const PROMPT_BLOCK_ORDER: Record<BuiltInAgentId, PromptBlockId[]> = {
  // Указание на прогон — сразу за контекстом книги: архитектор обязан увидеть
  // требование автора до того, как начнёт учитывать финал и идеи.
  outliner: [
    'targets',
    'context',
    'canon',
    'voices',
    'dialogue',
    'scene',
    'runDirective',
    'finaleCluster',
    'ideas',
    'continuation',
    'scenePlan',
    'task',
  ],
  writer: [
    'targets',
    'style',
    'context',
    'canon',
    'voices',
    'dialogue',
    'scene',
    'quality',
    'finaleCluster',
    'pov',
    'branch',
    'antiRepeat',
    'genreCraft',
    'scenePlan',
    'continuation',
    'plan',
    // Указание стоит после плана: оно уточняет, *как* писать этот план, но не
    // заменяет его и не спорит с назначением главы из плана завершения.
    'runDirective',
    'instruction',
  ],
  editor: ['style', 'chapter', 'pov', 'branch', 'feedback', 'task'],
  // План выше текста: паспорт главы (название, итог, идеи) сверяется с тем, что
  // глава должна была сделать, а не только с тем, что в ней написано.
  entityExtractor: ['context', 'plan', 'chapter', 'task'],
  continuityChecker: ['audience', 'context', 'finalePlan', 'chapter', 'task'],
  betaReader: ['audience', 'chapter'],
  // План выше текста: критик сверяет, что глава обязана была сделать, а не
  // только то, что она сделала. Дыра плана — отдельная группа паспорта
  // (`planCompliance`), без этого блока её неоткуда взять.
  critic: ['audience', 'context', 'plan', 'chapter'],
  reviser: [
    'targets',
    'style',
    // Контекст и план — выше текста: правка должна знать, о чём глава в книге
    // и что она обязана была сделать. Паспорт правок остаётся ниже.
    'context',
    'plan',
    // План завершения — сразу за планом главы: это то же обязательство, только
    // выданное финализатором книги. Правка не снимает назначенное закрытие.
    'finalePlan',
    'chapter',
    'pov',
    'branch',
    'passport',
    'feedback',
    'runDirective',
    'instruction',
  ],
};

/** Стабильные блоки-лиды агента в фиксированном порядке. */
export function buildStableLeadBlocks(book: Book, agentId: BuiltInAgentId): string[] {
  return STABLE_LEAD[agentId].map(id => {
    if (id === 'targets') return buildTargetsBlock(book);
    if (id === 'style') return buildBookStyleBlock(book);
    return buildAudienceBlock(book);
  });
}

/** Стабильный (кэшируемый) префикс задания агента: склейка его лидов. */
export function buildStablePromptPrefix(book: Book, agentId: BuiltInAgentId): string {
  return joinBlocks(buildStableLeadBlocks(book, agentId));
}

/**
 * Склейка задания: стабильные лиды сверху, изменчивые блоки ниже.
 *
 * Заодно регистрирует префикс в сессии контекста — это единственное место,
 * которое знает и книгу, и агента, то есть может посчитать префикс честно.
 * Оценки стоимости собирают промпт внутри `withoutSessionRegistration`, поэтому
 * регистрация там подавлена и сессию реального прогона не сбрасывает.
 */
function withStableLead(book: Book, agentId: BuiltInAgentId, volatile: Array<string | undefined>): string {
  const lead = buildStableLeadBlocks(book, agentId);
  registerStablePromptPrefix(joinBlocks(lead));
  return joinBlocks([...lead, ...volatile]);
}

/**
 * Блок «ЦЕЛЕВЫЕ ОРИЕНТИРЫ» — единственный дом «книжных» цифр в user-промпте.
 *
 * Почему не плейсхолдеры в system-промпте, как было раньше: статичный system —
 * это условие кэша. `{{chaptersToFinale}}` менялся в каждой главе, поэтому
 * префикс запроса не совпадал ни с одной предыдущей главой (prompt cache
 * промахивался), а `contextSession` заводил новую ветку чата на каждый такой
 * промпт. Теперь правило («укладывайся в объём главы», «помни о финале») стоит
 * в system буквально, а цифры приезжают сюда из `utils/chapterVolume.ts`.
 *
 * Блок ставится первым блоком задания: порядок фиксирован, и первым идёт тот,
 * которому подчиняется всё остальное.
 */
function buildTargetsBlock(book: Book): string {
  const range = resolveOptionalChapterWordRange(book);
  return range
    ? `[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]\nОбъём главы: ${range.min}–${range.max} слов.`
    : '[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]\nОбъём главы не задан: следуй плану и сценам, не растягивай и не сокращай текст искусственно.';
}

/** Глава по номеру: у промптов нет id, номер — их вход. */
function chapterByNumber(book: Book, chapterNumber?: number) {
  if (!chapterNumber) return undefined;
  return book.chapters.find(ch => ch.number === chapterNumber);
}

/**
 * Блок «ТОЧКА ЗРЕНИЯ»: фокал главы, когда автор его задал. Условный — у главы
 * без `pov` его нет вовсе (третье лицо остаётся прежним поведением).
 */
/**
 * Голоса персонажей: карточка Библии — не только факты, но и манера речи.
 *
 * Без этого блока все герои говорят одинаково короткими рублеными фразами —
 * именно так модель понимает «динамичный диалог». Блок задаёт ритм, лексикон и
 * запрет на унификацию; временные персонажи получают голос в первой сцене.
 */
export function buildCharacterVoicesBlock(book: Book): string {
  const characters = (book.entities?.characters || []).filter(character =>
    (character.voice || '').trim()
  );
  const unvoiced = (book.entities?.characters || [])
    .filter(character => !(character.voice || '').trim())
    .slice(0, 20);
  if (characters.length === 0 && unvoiced.length === 0) return '';
  const lines = characters.slice(0, 16).map(character => {
    const facts = (character.canonFacts || []).slice(0, 2).join('; ');
    return `- ${character.name}: ${character.voice!.trim()}${facts ? ` (${facts})` : ''}`;
  });
  if (unvoiced.length > 0) {
    lines.push(
      `- Без готового голоса: ${unvoiced.map(character => character.name).join(', ')}. ` +
        'Для каждого придумай 2–3 черты речи по описанию и роли и держи их до конца сцены; не делай его реплики безликими.'
    );
  }
  return `[ГОЛОСА ПЕРСОНАЖЕЙ]
У каждого героя свой ритм, словарь и способ уходить от ответа. Не делай все реплики одинаково короткими: разрешай длинные, сбивчивые, с паузами и оговорками. Герой может перебивать, не договаривать, повторяться — как в жизни. Временный персонаж получает свой голос с первой реплики.
${lines.join('\n')}`;
}

/**
 * Один финальный блок вместо трёх: движение к финалу, план завершения и
 * контракт главы говорили об одном разными словами. Приоритет явный: план
 * завершения обязателен, контракт лишь уточняет, что нельзя закрывать.
 */
export function buildFinaleClusterBlock(book: Book, chapterNumber: number): string {
  const series = book.seriesId ? seriesContextFromMeta(getBookList(), book.seriesId, book.id) : null;
  const parts = [
    buildFinaleRoadBlock(book, chapterNumber),
    buildFinalePlanBlock(book, chapterNumber),
    buildChapterContractBlock(book, chapterNumber, series?.isFinalVolume === false),
  ].filter(Boolean);
  if (parts.length === 0) return '';
  return `[ФИНАЛ И КОНТРАКТ ГЛАВЫ ${chapterNumber}]\n${parts.join(
    '\n'
  )}\nПриоритет: план завершения обязателен. Контракт запрещает только преждевременные закрытия; локальная задача главы и развитие линий разрешены.`;
}

/** Антиповтор: зачины/финалы/сенсорика + находки прошлой главы — одним блоком. */
export function buildAntiRepeatBlock(styleMemory: string, proseMemory: string): string {
  const parts = [styleMemory, proseMemory].filter(Boolean);
  if (parts.length === 0) return '';
  return `[НЕ ПОВТОРЯТЬ]\n${parts.join('\n')}\nЭто формальная память, а не запрет на смысл: меняй зачин, финал, сенсорные детали и приёмы, но продолжай свою сцену.`;
}

/** Сцена: действие и речь вместо описательного отчёта. */
export function buildSceneBlock(): string {
  return `[СЦЕНА]
Первое предложение главы — действие или реплика. Запрещены открытия «В воздухе…», «Пахло…», «Стояла тишина…», «Город…», «Кабинет…» и описание погоды, лица или голоса до того, как что-то произошло. Каждый абзац делает одно из трёх: двигает действие, меняет отношения или вскрывает решение. Не более двух описательных предложений на сцену; деталь допустима, только если персонаж с ней взаимодействует или она меняет ход сцены. В диалоговой сцене речь и действия занимают большую часть текста; между репликами — жест, пауза, предмет, а не лекция автора.
ПЛОХО: «Кабинет пах нагретым пластиком и озоном. Голос звучал ровно, без интонаций, как синтезатор речи. Его лицо было идеальным в своей неправильности».
ХОРОШО: «— Вы опоздали на три минуты, — сказал Берия, не поднимая головы. — Я записал. — Он подвинул к Громову лист с отметкой времени и ручку. — Подпишите, что ознакомлены».`;
}

/**
 * Измеряемые правила прозы, которые проверяет рубрика: сравнения в абзаце,
 * короткие реплики, плотность канцеляризмов и повторы оборотов. Без них
 * писатель узнаёт о порогах только от критика — после записи.
 */
export function buildProseHygieneBlock(): string {
  return `[ГИГИЕНА ПРОЗЫ]
- Не больше одного сравнения на абзац: два спорят друг с другом.
- Не больше двух коротких реплик (короче пяти слов) подряд: дальше — действие, пауза или развёрнутый ответ.
- Канцелярские слова (акт, протокол, справка, приказ, подпись, журнал, допуск, регламент) — не больше 20 на 1 000 слов. Они работают, только если за каждым стоит конкретное действие или цена; иначе заменяй поступком.
- Не повторяй один и тот же оборот три раза: если мысль возвращается, меняй формулировку или показывай её действием.`;
}

/** Диалог: не «коротко = динамично», а живые голоса и разная длина реплик. */
export function buildDialogueBlock(): string {
  return `[ДИАЛОГ]
Не выравнивай реплики под один ритм. Не больше двух коротких реплик подряд: третья — действие, пауза или развёрнутый ответ. Разрешай длинные, сбивчивые фразы, перебивания, паузы, недоговорённости и бытовые отступления. Герой может ответить вопросом, промолчать, соврать или уйти от темы. Реплики двигают сцену, а не объясняют читателю то, что уже показано. У каждого — свой словарь, обращение и способ уходить от ответа; временный персонаж получает голос с первой реплики.`;
}

/**
 * Единственный фокал главы.
 *
 * Раньше источников было три (`canon.pov`, `chapter.pov`, `style.pov`), и они
 * могли расходиться. Приоритет: канон книги → глава → манера. Манера — самый
 * слабый источник: она описывает приём, а не конкретную сцену.
 */
export function resolvePov(
  book: Book,
  chapterNumber?: number
): { pov: string; source: 'canon' | 'chapter' | 'style' } | null {
  const canon = (book.canon?.pov ?? '').trim();
  if (canon) return { pov: canon, source: 'canon' };
  const chapter = (chapterByNumber(book, chapterNumber)?.pov ?? '').trim();
  if (chapter) return { pov: chapter, source: 'chapter' };
  const style = (book.styleConfig?.selectedAuthors?.[0]?.styleProfile?.style.pov ?? '').trim();
  if (style) return { pov: style, source: 'style' };
  return null;
}

export function buildPovBlock(book: Book, chapterNumber?: number): string {
  const resolved = resolvePov(book, chapterNumber);
  if (!resolved) return '';
  // Манера уже содержит строку «Точка зрения» — второй такой же блок был бы
  // дублем. Канон и глава сильнее манеры и получают явный приоритет.
  if (resolved.source === 'style') return '';
  return `[ТОЧКА ЗРЕНИЯ]\nФокал главы: ${resolved.pov}. Читатель знает только то, что знает ${resolved.pov}: мысли и оценки других персонажей остаются за кадром, их можно показать лишь через действия, речь и внешние детали. Это правило важнее строки о точке зрения в блоке манеры.`;
}

/**
 * Блок «ВЕТКА»: глава — вариант нелинейного сюжета. Варианту нужны развилка и
 * запрет считать каноном основную линию после неё — без второго модель
 * досказывает «как было на самом деле», и вариант перестаёт быть вариантом.
 */
export function buildBranchBlock(book: Book, chapterNumber?: number): string {
  const chapter = chapterByNumber(book, chapterNumber);
  if (!chapter?.branchId) return '';
  const branch = branchOf(book, chapter.branchId);
  const graph = buildNarrativeGraph(book);
  const fork = branch ? graph.byId.get(branch.forkChapterId)?.chapter : undefined;
  const mainlineBefore = ancestorsOf(graph, chapter.id)
    .filter(node => !node.branchId)
    .map(node => node.chapter.number);

  const forkLine = fork
    ? `Развилка — после главы ${fork.number} («${fork.title}»).`
    : 'Развилка — в начале книги.';
  const beforeLine =
    mainlineBefore.length > 0
      ? `\nСобытия основной линии до развилки: главы ${mainlineBefore.slice(0, 12).join(', ')}.`
      : '';
  return `[ВЕТКА]\nЭта глава — вариант ветки «${branch?.title ?? 'без названия'}». ${forkLine}${beforeLine}\nДальше развилки действует именно эта линия: не пересказывай события основной линии после развилки и не считай их случившимися.`;
}

/**
 * Уже ли итог предыдущей главы виден в хронике контекста.
 *
 * В зависимом контуре `priorResult` — план (или итог) главы N-1. Пока план не
 * записан в книгу, отдельный блок `[РЕЗУЛЬТАТ ПРЕДЫДУЩЕЙ ГЛАВЫ]` обязателен.
 * После записи та же строка приходит хроникой, и второй блок — дубль.
 */
function priorResultInChronicle(
  book: Book,
  targetChapterNumber: number,
  priorResult: string,
  context: string
): boolean {
  const prior = priorResult.trim();
  if (!prior) return false;
  const source = sourceChapterFor(book, targetChapterNumber);
  if (!source) return false;
  const plan = (source.plan || '').trim();
  const summary = (source.summary || '').trim();
  const isSameText = (plan && plan === prior) || (summary && summary === prior);
  return !!isSameText && context.includes(prior);
}

/**
 * План главы: контекст книги + (опционально) результат предыдущей главы + задача.
 */
/**
 * Направление продолжения — блок только у книг, где автор явно дописывает
 * начатое. Он не часть статичного system-промпта, поэтому отпечатки и кэш
 * префикса не зависят от текста указания.
 */
function buildContinuationBlock(book: Book): string {
  const direction = book.continuationDirection?.trim();
  if (!direction) return '';
  return `---\n[НАПРАВЛЕНИЕ ПРОДОЛЖЕНИЯ]\nАвтор продолжает уже начатую книгу. Держи курс: ${direction}\nУже написанные главы — канон: не пересказывай их и не начинай историю заново.`;
}

export function buildOutlinerUserPrompt(
  book: Book,
  targetChapterNumber: number,
  priorResult?: string,
  /** Указание на прогон: сессионное, в книгу не пишется (`buildRunDirectiveBlock`). */
  runDirective?: string
): string {
  // Writer/Outliner намеренно получают полный мир: их промпт — контракт качества
  // и отпечатков, а резкий переход на `focused` изменил бы его слишком широко.
  // Анализ и ревизия уже работают по релевантному подмножеству.
  const context = getRelevantContext(book, targetChapterNumber);

  const targetChapter = book.chapters.find(ch => ch.number === targetChapterNumber);
  const currentPlan = targetChapter?.plan || '';
  const chapterTitle = targetChapter?.title || `Глава ${targetChapterNumber}`;

  // Бриф в промпт главы не инжектится: он один раз превращается в структуру
  // (планы глав) при создании книги — см. `briefSeed`/`runBriefSeeder`.
  // Дубль снимаем только когда это тот же текст, что уже в хронике: в
  // `runDependentOutline` план ещё не записан в книгу и блок нужен.
  const priorText = (priorResult || '').trim();
  const prior =
    priorText && !priorResultInChronicle(book, targetChapterNumber, priorText, context)
      ? priorText
      : '';
  const priorBlock = prior
    ? `---\n[РЕЗУЛЬТАТ ПРЕДЫДУЩЕЙ ГЛАВЫ — обязательно учти далее]\n${prior}\n\n`
    : '';

  // «Движение к финалу» + вшитый план завершения — общие блоки для плана и
  // прозы: архитектор и писатель знают, сколько глав осталось, какие линии
  // обязана закрыть именно эта глава, и не открывают арок, которые не закрыть.
  // У сборника финала книги нет — блоки пустые, и `joinBlocks` не оставляет от
  // них пустых абзацев.
  const finaleBlock = buildFinaleClusterBlock(book, targetChapterNumber);
  const canonBlock = buildCanonBlock(book);
  // План завершения — обязательство, а не пожелание: без этой строки планировщик
  // перезаписывает вшитые закрытия «более удачной» главой.
  const planDirective = buildFinalePlanBlock(book, targetChapterNumber).trim()
    ? 'Сохрани назначение главы из [ПЛАН ЗАВЕРШЕНИЯ]: какие линии она закрывает и что именно должно произойти. Не переноси закрытие на другую главу и не добавляй новых основных арок.\n'
    : '';

  // Идеи, взятые в работу из предыдущей главы. Блок не пишется в `chapter.plan`:
  // этап «План» перезаписывает план ответом модели, и дописанное исчезло бы.
  const ideasBlock = ideasBlockFor(book, targetChapterNumber);
  const continuation = buildContinuationBlock(book);
  const scenePlanBlock = buildScenePlanBlock(targetChapter?.scenePlan);

  const task = joinBlocks([
    '---',
    `[ТЕКУЩАЯ ЗАДАЧА]\nСоздай подробный план для Главы ${targetChapterNumber} («${chapterTitle}»).\n${
      currentPlan
        ? `Текущие заметки/набросок автора: ${currentPlan}`
        : 'Создай план с нуля, учитывая развитие сюжета.'
    }\n${planDirective}\nСфокусируйся на динамике, конфликте и изменениях в мире к концу главы.`,
  ]);

  return withStableLead(book, 'outliner', [
    context,
    canonBlock,
    buildCharacterVoicesBlock(book),
    buildDialogueBlock(),
    buildSceneBlock(),
    'Сверь хронологию сцены: путь между точками должен укладываться в отведённое время. Если герой опаздывает, это меняет ход событий.',
    buildRunDirectiveBlock(runDirective),
    finaleBlock,
    ideasBlock,
    continuation,
    scenePlanBlock,
    priorBlock,
    task,
  ]);
}

/** Текст главы: контекст + утверждённый план + стилевой профиль + инструкция. */
/**
 * «Не повторять из предыдущей главы» — писателю, а не критику.
 *
 * Писатель не видит ещё не написанный текст, поэтому отчёт по текущей главе
 * бесполезен. Зато он может не переносить приёмы предыдущей: плотность сравнений
 * и повторяющиеся n-граммы считаются по её тексту. Блок пустой, если повторять
 * нечего — иначе промпт каждый раз просил бы «избегать» того, чего нет.
 */
/** Термины книги — вход детектора «термин без опоры». */
function proseTerms(book: Book): string[] {
  return (book.terms ?? []).map(term => term.term.trim()).filter(Boolean);
}

function buildWriterProseMemoryBlock(
  book: Book,
  targetChapterNumber: number,
  autoLearnStyle: boolean
): string {
  const source = sourceChapterFor(book, targetChapterNumber);
  const text = source?.content ?? '';
  if (!text.trim()) return '';
  const options = toProseQualityOptions(resolveQualityProfile(book));
  const simileBudget = options.thresholds?.similesPer1000Words ?? 9;
  const report = buildProseQualityReport(text, { terms: proseTerms(book), ...options });
  const lines: string[] = [];

  if (report.metrics.similesPer1000Words >= simileBudget) {
    lines.push(
      `- Сравнений было ${report.metrics.similesPer1000Words} на 1 000 слов (бюджет ${simileBudget}).`
    );
  }
  const ngrams = report.metrics.repeatedNgrams.slice(0, 3);
  if (ngrams.length > 0) {
    lines.push(
      `- Повторялись конструкции: ${ngrams.map(item => `«${item.text}» ×${item.count}`).join(', ')}.`
    );
  }
  // Стилевая память: конкретные P0/P1-находки прошлой главы важнее общей
  // статистики. Писатель видит цитату и не переносит тот же приём.
  const flagged = autoLearnStyle
    ? report.issues
        .filter(issue =>
          ['abstract-sensory', 'appositive-triad', 'double-qualifier', 'paragraph-simile-overload', 'latex-math', 'tense-shift'].includes(
            issue.kind
          )
        )
        .slice(0, 3)
    : [];
  if (flagged.length > 0) {
    lines.push(
      `- Так не писать (прошлая глава): ${flagged
        .map(issue => {
          const quote = (issue.quote || '').trim().replace(/\s+/g, ' ');
          return quote ? `«${quote.slice(0, 140)}»` : issue.message;
        })
        .join('; ')}.`
    );
  }
  if (lines.length === 0) return '';
  return `[НЕ ПОВТОРЯТЬ ИЗ ПРЕДЫДУЩЕЙ ГЛАВЫ]\n${lines.join('\n')}\nНе переноси эти приёмы в новую главу: ищи свои образы и свой ритм.`;
}

export function buildWriterUserPrompt(
  book: Book,
  targetChapterNumber: number,
  chapterPlan: string,
  /** Указание на прогон: сессионное, в книгу не пишется (`buildRunDirectiveBlock`). */
  runDirective?: string,
  /** Непрерывный прогон: авто-«не повторять» из P0/P1 прошлой главы. */
  autoLearnStyle = false
): string {
  const context = getRelevantContext(book, targetChapterNumber, {
    // Полный мир — осознанный контракт прозы (см. комментарий в
    // `buildOutlinerUserPrompt`). Жанр и аудитория уже приходят стилевым блоком —
    // руководство не дублируем.
    includeGenreGuidance: false,
  });
  const targetChapter = book.chapters.find(ch => ch.number === targetChapterNumber);
  const title = targetChapter?.title || `Глава ${targetChapterNumber}`;

  const finaleBlock = buildFinaleClusterBlock(book, targetChapterNumber);
  const canonBlock = buildCanonBlock(book);
  // Канон уже называет время и запрещённую лексику — не повторяем их вторым
  // блоком с возможным расхождением (см. отчёт по промптам).
  const qualityProfileBlock = buildQualityProfileBlock(resolveQualityProfile(book), {
    omitTense: Boolean(book.canon?.tense),
    omitLexicon: (book.canon?.lexicon?.ban?.length ?? 0) > 0,
  });

  // Стилевой профиль — не часть плана, а стабильный блок выше контекста:
  // стиль книги между главами не меняется, и его место в кэшируемом префиксе.
  const plan = `---\n[УТВЕРЖДЕННЫЙ ПЛАН ГЛАВЫ ${targetChapterNumber}: «${title}»]\n${
    chapterPlan || 'План не был явно задан. Разверни сюжет логично из предыдущих событий и Библии.'
  }`;

  // Память о зачинах и финалах прошлых глав — только писателю: он один начинает
  // новую главу. Считается из текста, без нового поля и без вызова модели.
  const antiRepeatBlock = buildAntiRepeatBlock(
    buildStyleMemoryBlock(book, targetChapterNumber),
    buildWriterProseMemoryBlock(book, targetChapterNumber, autoLearnStyle)
  );
  const genreCraftBlock = buildGenreCraftBlock(book.genre);
  const scenePlanBlock = buildScenePlanBlock(targetChapter?.scenePlan);
  const continuation = buildContinuationBlock(book);

  // Фокал и ветка стоят выше плана: сначала «чьими глазами и в какой линии».
  const povBlock = buildPovBlock(book, targetChapterNumber);
  const branchBlock = buildBranchBlock(book, targetChapterNumber);

  // Служебного блока в конце больше не требуем: название, итог и идеи собирает
  // агент `chapterMeta` по готовому тексту (`components/workspace/chapterMetaRun.ts`).
  const instruction = `---\n[ИНСТРУКЦИЯ]\nНапиши полный литературный текст Главы ${targetChapterNumber} («${title}») строго на русском языке.\nСоблюдай живой язык, яркие детали, психологическую достоверность персонажей и драматический накал.
Диалог — не обмен лозунгами: у каждого свой ритм и лексикон, реплики могут быть длинными, сбивчивыми и с паузами; не выравнивай всех под короткую рубленую фразу.\nОтвет — только проза: никаких служебных блоков, списков и пометок после последней точки.`;

  return withStableLead(book, 'writer', [
    context,
    canonBlock,
    buildCharacterVoicesBlock(book),
    buildDialogueBlock(),
    buildProseHygieneBlock(),
    buildSceneBlock(),
    'Проверь сцену по действиям: кто где стоит, у кого предмет, сколько времени займёт путь, что персонаж мог увидеть и узнать. Если результат действия тут же отрицается, покажи обман ожидания или исправь глагол. Проверку в текст не включай.',
    qualityProfileBlock,
    finaleBlock,
    povBlock,
    branchBlock,
    antiRepeatBlock,
    genreCraftBlock,
    scenePlanBlock,
    continuation,
    plan,
    buildRunDirectiveBlock(runDirective),
    instruction,
  ]);
}

/**
 * Задание «Архитектора сборника»: рамка сборника (из контекста книги) + точное
 * число рассказов и глав в рассказе. Вынесено из раннера по тому же шву, что и
 * остальные `build*UserPrompt`: текст задания должен проверяться тестом без
 * вызова API.
 */
export function buildCollectionArchitectUserPrompt(
  book: Book,
  storyCount: number,
  chaptersPerStory: number
): string {
  const stories = normalizeStoryCount(storyCount);
  const chapters = normalizeChaptersPerStory(chaptersPerStory);
  const context = getRelevantContext(book, 1);
  const audience = renderTargetAudience(book.targetAudience).trim();
  const briefContext = buildCreativeBriefContext(book.creativeBrief, 'full');

  const request =
    `[ОБЩИЙ ЗАМЫСЕЛ СБОРНИКА]\nНазвание: «${book.title}»\nЖанр: ${book.genre}\n` +
    `Общая идея: ${book.synopsis || 'не задана'}${audience ? `\n${audience}` : ''}\n\n` +
    `Составь сборник ровно из ${stories} рассказов, в каждом ровно ${chapters} ${
      chapters === 1 ? 'глава' : 'главы'
    }. Каждый рассказ — отдельная законченная история: не продолжай сюжет предыдущего и не оставляй крючков на следующий. Верни JSON согласно формату.${briefContext}`;

  return joinBlocks([context, `---\n${request}`]);
}

/**
 * Стилистическая редактура переданного текста главы.
 *
 * Редактор получает тот же стилевой профиль и блок аудитории, что и прозаик:
 * без них он «выглаживает» манеру книги в нейтральный язык, и правка расходится
 * со стилем остальных глав.
 */
export function buildEditorUserPrompt(
  book: Book,
  chapterContent: string,
  chapterNumber?: number
): string {
  // Метки автора привязаны к главе, а не к прогону: редактор получает их сам,
  // без действий пользователя («правит вслепую» — прежнее поведение).
  const chapter = chapterNumber
    ? book.chapters.find(ch => ch.number === chapterNumber)
    : undefined;
  const feedbackBlock = buildStyleFeedbackBlock(chapter);
  return withStableLead(book, 'editor', [
    `Вот текст главы, требующий литературного редактирования:\n\n[ТЕКСТ ГЛАВЫ]\n${chapterContent}`,
    // Фокал и ветку редактор получает теми же блоками, что и писатель: иначе
    // «выглаживание» снимает ограниченную точку зрения и возвращает всеведение.
    buildPovBlock(book, chapterNumber),
    buildBranchBlock(book, chapterNumber),
    feedbackBlock,
    '---\nОтредактируй текст, сохранив фабулу и диалоги по смыслу.',
  ]);
}

/** Корректор: только текст главы, без стиля, жанра и аудитории. */
export function buildProofreaderUserPrompt(chapterContent: string): string {
  return `Вот текст главы для вычитки:\n\n[ТЕКСТ ГЛАВЫ]\n${chapterContent}`;
}

/** Дифф изменений мира (фокусный контекст) по тексту главы. */
export function buildEntityExtractorUserPrompt(
  book: Book,
  chapterContent: string,
  chapterNumber?: number
): string {
  const contract = getAgentContract('entityExtractor');
  const context = analysisContext(
    book,
    chapterNumber,
    buildFocusText(book, chapterNumber, chapterContent),
    { detailsCap: contract.loreCap, indexBudget: contract.indexBudget }
  );
  // Few-shot пример держит формат и дисциплину цитат: дословная sourceQuote,
  // только реальные изменения, никакого текста вне JSON.
  const example = `[ПРИМЕР]
Текст главы: «Ирис выхватила кинжал, но Виктор уже лежал на камнях. Она опустилась рядом, компас выпал из её руки.»
Фрагмент правильного ответа:
{
  "summaryOfEvents": "Ирис атакует; Виктор погибает, компас теряется.",
  "emotionalScore": -3,
  "charactersToUpdate": [
    { "name": "Виктор", "status": "deceased", "statusChangeReason": "смертельно ранен в схватке", "sourceQuote": "Виктор уже лежал на камнях" }
  ],
  "itemsToUpdate": [
    { "name": "Компас", "newOwnerName": "Ирис", "sourceQuote": "компас выпал из её руки" }
  ]
}`;
  // План главы: по нему видно, что глава обязана была сделать, — без этого
  // паспорт («о чём глава») и дифф («что изменилось») расходятся с замыслом.
  const chapter = chapterByNumber(book, chapterNumber);
  const planBlock = `[ПЛАН ГЛАВЫ]\n${chapter?.plan?.trim() || 'план не задан'}`;

  // Число идей — цифра задания, а не книжная константа: в статичном system её
  // быть не может (кэш префикса), поэтому она приезжает здесь.
  const count = normalizeIdeasCount(resolveIdeasCount());
  const passportTask = getEditorPrefs().metaAfterProse
    ? `Паспорт главы заполни по тому же тексту: "chapterTitle" — название в 3–6 словах без номера главы, "chapterSummary" — итог в 2–3 предложениях, "continuationSuggestions" — ровно ${count} идей продолжения.`
    : // Настройка выключена — паспорт собирает отдельный агент, и «Мир» не должен
      // платить за него токенами ответа.
      'Паспорт главы не запрашивается: оставь "chapterTitle" и "chapterSummary" пустыми строками, а "continuationSuggestions" — пустым массивом.';

  return withStableLead(book, 'entityExtractor', [
    context,
    planBlock,
    `---\n[ТЕКСТ ГЛАВЫ ДЛЯ АНАЛИЗА]\n${chapterContent}`,
    `---\n[ЗАДАНИЕ]\n${passportTask}\nНайди все изменения в мире, персонажах, предметах, локациях и сюжетных линиях. Ответь ТОЛЬКО валидным JSON согласно схеме.\n\n${example}`,
  ]);
}

/** Проверка непрерывности (фокусный контекст) по тексту главы. */
export function buildContinuityCheckerUserPrompt(
  book: Book,
  chapterContent: string,
  chapterNumber?: number
): string {
  const contract = getAgentContract('continuityChecker');
  const context = analysisContext(
    book,
    chapterNumber,
    buildFocusText(book, chapterNumber, chapterContent),
    { detailsCap: contract.loreCap, indexBudget: contract.indexBudget }
  );
  // План завершения: агент сверяет не только канон, но и обязательство книги —
  // назначено ли закрытие линии этой главе и состоялось ли оно.
  const finalePlanBlock = buildFinalePlanBlock(book, chapterNumber ?? 0);
  return withStableLead(book, 'continuityChecker', [
    context,
    finalePlanBlock,
    `---\n[ТЕКСТ ГЛАВЫ ДЛЯ ПРОВЕРКИ НЕПРЕРЫВНОСТИ]\n${chapterContent}`,
    '---\nПроверь главу на предмет сюжетных противоречий с Библией мира. Ответь ТОЛЬКО валидным JSON по указанной схеме.',
  ]);
}

/**
 * Читательский отзыв по тексту главы. Жанр и аудитория подаются мягко —
 * как рамка ожиданий, без обязательных правил: отзыв должен остаться живым.
 */
export function buildBetaReaderUserPrompt(book: Book, chapterContent: string): string {
  const genre = (book.genre || '').trim();
  // Аудитория — стабильный лид сверху (она не меняется от главы к главе); жанр
  // остаётся рядом с заданием, потому что это рамка именно этого чтения.
  // Стандартная метка `[ТЕКСТ ГЛАВЫ]` — как у редактора и ревизора: по ней страж
  // `stageParity` подтверждает, что контракт бета-читателя не отстал от промпта.
  return withStableLead(book, 'betaReader', [
    `Прочитай главу и дай свой искренний читательский отзыв:${
      genre ? `\nЖанр книги: ${genre}.` : ''
    }`,
    `[ТЕКСТ ГЛАВЫ]\n${chapterContent}`,
  ]);
}

/** Критика (фокусный контекст) по тексту главы. */
export function buildCriticUserPrompt(
  book: Book,
  chapterContent: string,
  chapterNumber?: number
): string {
  const contract = getAgentContract('critic');
  const context = analysisContext(
    book,
    chapterNumber,
    buildFocusText(book, chapterNumber, chapterContent),
    { detailsCap: contract.loreCap, indexBudget: contract.indexBudget }
  );
  // План главы: критик обязан увидеть, что глава должна была сделать. Без него
  // `planCompliance` пуст всегда, и «никто не сверяет план с текстом» остаётся
  // дырой — замечания есть, а невыполненного обязательства не видит никто.
  const chapter = chapterByNumber(book, chapterNumber);
  const planBlock = `[ПЛАН ГЛАВЫ]\n${chapter?.plan?.trim() || 'план не задан'}`;
  // Метка `[ТЕКСТ ГЛАВЫ]` — общая разметка входа с остальными агентами, у которых
  // контракт объявляет блок `chapter` (проверяется в `stageParity`).
  // Режим «строго»: критик обязан назвать структурный дефект, если он есть, и не
  // хвалить гладкость. Это диагностика, а не право переписывать текст.
  const strictBlock = strictCriticRequired(resolveHumanizationLevel(book))
    ? '\n[РЕЖИМ: СТРОГО] Если в главе есть структурный AI-дефект (мораль вместо вывода сценой, портретная анкета, ровный ритм, растолкованный символ) — назови его в weaknesses. Не хвали гладкость и не советуй рваный ритм как «оживление».'
    : '';
  // Детерминированные симптомы прозы — до текста, чтобы критик подтверждал
  // измеренное, а не искал заново. Пустой отчёт блока не добавляет.
  const qualityBlock = buildProseQualityBlock(chapterContent, {
    audience: 'critic',
    terms: proseTerms(book),
    ...toProseQualityOptions(resolveQualityProfile(book)),
  });
  const genreCraftBlock = buildGenreCraftBlock(book.genre);
  // Структурированное подтверждение измеренного: необязательное поле, чтобы
  // старые ответы и свои промпты оставались валидными.
  const proseHint = qualityBlock
    ? '\nЕсли блок [КАЧЕСТВО ПРОЗЫ] нашёл симптомы, подтверди их в необязательном поле "proseFindings": {"opening": "…", "sensoryOverload": ["…"], "cliche": ["…"], "unexplainedTerm": ["…"], "ending": "…"}. Пустые категории не добавляй.'
    : '';
  // Жанровый контракт: критик проверяет только те пункты, что дал профиль, и
  // возвращает их структурой. `pass` не нужен — интерфейс показывает нарушения.
  const genreHint = genreCraftBlock
    ? '\nЕсли дан блок [ЖАНРОВЫЙ КОНТРАКТ], проверь пункты «Проверить» и верни нарушения в необязательном поле "genreFindings": [{"check": "пункт проверки", "verdict": "fail|risk", "evidence": "цитата или место в плане", "suggestion": "что исправить"}]. Выполненные пункты не перечисляй.'
    : '';
  return withStableLead(book, 'critic', [
    context,
    planBlock,
    genreCraftBlock,
    qualityBlock,
    'Проверь причинность внутри сцены, даже если план соблюдён. Сопоставь время пути туда и обратно со сроком, положение людей и вещей до и после действия, источник знания рассказчика. Проверь, не отменяет ли соседняя фраза уже совершённое действие. Для доказанного противоречия приведи в weaknesses две короткие цитаты и минимальную правку. Отличай намеренную ложь героя и смену точки зрения от ошибки факта.',
    `---\nПроанализируй данный текст главы и выдай оценку и рекомендации в формате JSON:${strictBlock}${proseHint}${genreHint}`,
    `[ТЕКСТ ГЛАВЫ]\n${chapterContent}`,
  ]);
}

/**
 * Нейтральная сводка для ревизии, когда замечаний нет.
 *
 * Ревизор возвращает **пустой список патчей** — это валидный ответ, а не отказ:
 * контракт ревизора — JSON `{"replacements": []}` (полный текст бывает только в
 * режиме «ПОЛНОЕ ПЕРЕПИСЫВАНИЕ»). Проверку канона ведёт отдельный этап
 * непрерывности, поэтому «устрани противоречия на всякий случай» здесь нет:
 * такая формулировка разрешала правку вне паспорта.
 */
export const DEFAULT_REVISER_CRITIQUE =
  'Правки не заданы. Верни пустой список патчей: {"replacements": []}. Канон проверяет отдельный этап — текст не трогай.';

/**
 * Пустой «паспорт правок» резолвится здесь — в единственном сборщике промпта
 * ревизии, а не в каждом канале. Раньше фолбэк жил в `stagePrompts`, поэтому
 * API-путь (который зовёт `buildReviserUserPrompt` напрямую из раннера) получал
 * «правки не заданы» даже при наличии меток автора: канал расходился с чатом.
 */
export function resolveReviserCritique(
  summary: string | undefined,
  chapter?: Pick<Book['chapters'][number], 'styleFeedback'> | null
): string {
  const explicit = (summary || '').trim();
  if (explicit) return explicit;
  return hasStyleFeedback(chapter?.styleFeedback)
    ? AUTHOR_FEEDBACK_PASSPORT
    : DEFAULT_REVISER_CRITIQUE;
}

/** Ревизия: исходный текст + сводка правок + стилевой профиль. */
export function buildReviserUserPrompt(
  chapterContent: string,
  critiqueSummary: string,
  book: Book,
  chapterNumber?: number,
  /** Указание на прогон: сессионное, в книгу не пишется (`buildRunDirectiveBlock`). */
  runDirective?: string
): string {
  // Ревизор получает тот же стилевой профиль, что и прозаик (он приходит
  // стабильным лидом сверху): правки должны возвращать текст в заданную манеру,
  // а не ломать её.
  const chapter = chapterNumber
    ? book.chapters.find(ch => ch.number === chapterNumber)
    : undefined;
  // Дословные метки автора важнее общих советов критика: отдельный блок, а не
  // ещё один пункт в сводке — иначе цитата теряется среди рекомендаций.
  const feedbackBlock = buildStyleFeedbackBlock(chapter);

  // «Паспорт правок» — отдельный блок с собственной иерархией приоритетов
  // (её собирает `buildRevisionSummary`). Модель получает не безымянный список
  // замечаний, а именованный документ, за границы которого выходить нельзя.
  const passport = `[ПАСПОРТ ПРАВОК]\n${resolveReviserCritique(
    critiqueSummary,
    chapter
  )}\n\nВне паспорта менять нечего: сцены, абзацы и факты, которых в нём нет, остаются дословно.`;

  // Контекст и план — фокусные (кап лора меньше полного): ревизия правит абзацы,
  // но обязана понимать, о чём глава в книге и что она должна была сделать.
  // Полный канон здесь вытеснил бы текст, ради которого этап и запускают.
  const contract = getAgentContract('reviser');
  const context = analysisContext(
    book,
    chapterNumber,
    buildFocusText(book, chapterNumber, chapterContent),
    { detailsCap: contract.loreCap, indexBudget: contract.indexBudget }
  );
  const planBlock = `[ПЛАН ГЛАВЫ]\n${chapter?.plan?.trim() || 'план не задан'}`;

  // План завершения — то же обязательство, что у писателя и непрерывности:
  // правка не должна снимать назначенное закрытие линии.
  const finalePlanBlock = buildFinalePlanBlock(book, chapterNumber ?? 0);
  // Памятка о качестве — ограничение, а не второй паспорт: ревизор видит, какие
  // симптомы уже измерены, но правит только пункты паспорта.
  const qualityBlock = buildProseQualityBlock(chapterContent, {
    audience: 'reviser',
    terms: proseTerms(book),
    ...toProseQualityOptions(resolveQualityProfile(book)),
  });

  return withStableLead(book, 'reviser', [
    context,
    planBlock,
    finalePlanBlock,
    qualityBlock,
    `[ТЕКСТ ГЛАВЫ]\n${chapterContent}`,
    buildPovBlock(book, chapterNumber),
    buildBranchBlock(book, chapterNumber),
    `---\n${passport}`,
    feedbackBlock ? `---\n${feedbackBlock}` : '',
    buildRunDirectiveBlock(runDirective),
    '---\n[ИНСТРУКЦИЯ]\nПерепиши главу, исправив пункты паспорта правок и не выходя за его объём. Если блок [КАЧЕСТВО ПРОЗЫ] показывает рубленый диалог, перегруз сравнений в абзаце, плотность канцеляризмов или повторяющиеся обороты — устрани и это: третья короткая реплика подряд получает действие или паузу, лишние сравнения снимаются, канцелярские слова заменяются поступком.',
  ]);
}


/**
 * Дозапрос главы: локальная модель обрывает ответ на ~700 словах.
 *
 * Это не «перепиши» и не новый план, а продолжение с последнего абзаца. Блок
 * голосов и плана обязателен: без него продолжение теряет манеру и конфликт.
 */
export function buildWriterContinuationPrompt(
  book: Book,
  targetChapterNumber: number,
  chapterPlan: string,
  written: string,
  requestedWords = 800,
  tailOverride?: string
): string {
  const target = book.generationConfig?.chapterWordRange;
  const targetMin = target?.min ?? 1200;
  const request = Math.max(300, Math.min(900, Math.round(requestedWords)));
  const requestMin = Math.max(250, request - 100);
  const tail = (tailOverride ?? written).trim().slice(-2600);
  return `[ПРОДОЛЖЕНИЕ ГЛАВЫ ${targetChapterNumber}]
План главы:
${chapterPlan || 'Продолжай по уже начатой сцене.'}

Уже написано (не повторяй, не пересказывай):
...
${tail}

Напиши продолжение с этого места: ${requestMin}–${request} слов, преимущественно через диалог и действие. Если текст оборван посреди фразы или реплики — сначала закончи её, затем продолжай сцену. Не добавляй новых описаний «для атмосферы». Сохрани голос, время, точку зрения и уже открытые детали. Не начинай главу заново, не подводи итог и не добавляй служебных пометок. Закончи сцену конкретным действием, решением или поворотом. Стремись к общему объёму главы не меньше ${targetMin} слов.
${buildCharacterVoicesBlock(book)}
${buildDialogueBlock()}
${buildSceneBlock()}`;
}
