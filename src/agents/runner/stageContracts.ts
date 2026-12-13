/**
 * Контракт входа/выхода встроенных агентов.
 *
 * Декларация, а не логика: билдеры промптов остаются единственным источником
 * текста, а контракт нужен валидатору пайплайна и тестам-стражам. Тест
 * `stageParity.test.ts` проверяет, что фактический user-промпт содержит
 * обязательные маркеры — так контракт не может «отстать» от билдеров.
 */

import { AgentInputMode, BuiltInAgentId } from '../../types/agent';
import { PipelineStageKind } from '../../types/pipeline';

/** Формат ответа агента (`text` — проза/отзыв, `json` — структурный результат). */
export type ResponseFormat = 'text' | 'json';

/**
 * Форма ответа, то есть **что** агент пишет в этом формате.
 *
 * Зачем отдельно от `responseFormat`: у ревизора транспорт — JSON (точечные
 * правки разбирает `RevisionPatchesSchema`), но в режиме полного переписывания
 * он обязан вернуть прозу. Одним словом `json` это не описывается, и «этап пишет
 * текст» перестало бы быть правдой. `responseFormat` — транспорт вызова
 * (`runReviser` включает JSON-режим), `answerShape` — декларация агента.
 */
type AnswerShape = 'prose' | 'json' | 'prose-or-patches';

/** Блоки входных данных, которые агент обязан увидеть в user-промпте. */
export type InputBlock =
  | 'context'
  /** Книжные цифры задания: объём главы (и всё, что статичный system знать не может). */
  | 'targets'
  | 'plan'
  | 'chapter'
  | 'style'
  | 'audience'
  | 'finaleRoad'
  /** Вшитый план завершения: обязательства главы по закрытию линий. */
  | 'finalePlan'
  /** Идеи предыдущей главы, взятые в работу этим планом (если выбраны). */
  | 'ideasInWork'
  /** Дословные метки автора «Хорошо/Плохо» и заметки к этой главе. */
  | 'styleFeedback'
  /** Фокал главы (`Chapter.pov`): структурная настройка графа повествования. */
  | 'pov'
  /** Глава — вариант ветки: развилка и «что дальше развилки не канон». */
  | 'branch'
  /**
   * «Указание на прогон»: сессионное пожелание автора. Условный блок — он есть
   * только у прогона с указанием, поэтому в `requiredBlocks` не входит.
   */
  | 'runDirective'
  | 'critique';

export interface AgentInputContract {
  /** Типы этапов, на которых агент имеет смысл. */
  kindCompat: PipelineStageKind[];
  responseFormat: ResponseFormat;
  /**
   * Что агент пишет по контракту. `prose-or-patches` — либо проза (полное
   * переписывание), либо `{ replacements: [...] }`. Страж `answerShape.test.ts`
   * сверяет это поле с system-промптом: промпт, требующий JSON, не может быть
   * объявлен прозой, и наоборот.
   */
  answerShape: AnswerShape;
  /** Нужен ли агенту текст главы, чтобы работать осмысленно. */
  requiresChapterText: boolean;
  requiredBlocks: InputBlock[];
  /** Режим входа по умолчанию для «своего» аналога этого агента. */
  recommendedInputMode: AgentInputMode;
  /**
   * Кап «лора» сущности в символах контекста. Не задан — профиль по режиму
   * сборки (`focused` 1200, `full` 400). Кап — часть контракта агента, а не
   * константа в билдере: иначе числа жили в двух местах и расходились.
   */
  loreCap?: number;
  /**
   * Бюджет справочного индекса «прочих» сущностей в символах (`focused`-режим).
   * Не задан — `INDEX_CHAR_BUDGET` (900). Агенты, которые ищут изменения, а не
   * мир, просят меньше: им важнее имена «что ещё есть», чем полный список.
   */
  indexBudget?: number;
}

const TEXT: ResponseFormat = 'text';
const JSON_FMT: ResponseFormat = 'json';

/**
 * Матрица «встроенный агент → контракт». Ключи полные: пропуск агента —
 * ошибка типов, а не тихий пропуск проверки.
 */
export const AGENT_CONTRACTS: Record<BuiltInAgentId, AgentInputContract> = {
  outliner: {
    kindCompat: ['plan'],
    responseFormat: TEXT,
    answerShape: 'prose',
    requiresChapterText: false,
    requiredBlocks: ['targets', 'context', 'finaleRoad'],
    recommendedInputMode: 'context',
  },
  writer: {
    kindCompat: ['prose'],
    responseFormat: TEXT,
    answerShape: 'prose',
    requiresChapterText: false,
    requiredBlocks: ['targets', 'context', 'plan', 'style', 'finaleRoad'],
    // Совпадает с фактическим дефолтом писателя (`DEFAULT_AGENT_INPUT_MODES`):
    // иначе рекомендация для своего аналога расходилась с поведением.
    recommendedInputMode: 'plan',
  },
  editor: {
    kindCompat: ['revision', 'analysis'],
    responseFormat: TEXT,
    // Редактура всегда отдаёт прозу: патчей у неё нет.
    answerShape: 'prose',
    requiresChapterText: true,
    requiredBlocks: ['chapter', 'style', 'audience'],
    recommendedInputMode: 'chapter-content',
  },
  entityExtractor: {
    kindCompat: ['world'],
    responseFormat: JSON_FMT,
    answerShape: 'json',
    requiresChapterText: true,
    // План — не украшение: по нему видно, что глава должна была сделать, а
    // паспорт главы (название, итог, идеи) пишется по тому же заданию.
    requiredBlocks: ['context', 'plan', 'chapter'],
    recommendedInputMode: 'chapter-content',
    // Ищет изменения, а не лор: длинный канон только мешает.
    loreCap: 400,
    // Ему нужно знать «какие имена уже заняты», а не весь мир. 500 символов
    // обрезали индекс на книгах с десятком персонажей — модель не видела имя и
    // присылала «создать» вместо «обновить».
    indexBudget: 1500,
  },
  continuityChecker: {
    kindCompat: ['analysis'],
    responseFormat: JSON_FMT,
    answerShape: 'json',
    requiresChapterText: true,
    // Аудитория нужна жанровым наборам, которые сверяют возраст и рамку
    // (например, YA): без блока правило проверяло бы то, чего не видит.
    requiredBlocks: ['audience', 'context', 'chapter'],
    recommendedInputMode: 'chapter-content',
    // Сверяет факты главы с фактами Библии — деталям истории места нет.
    loreCap: 400,
    indexBudget: 500,
  },
  betaReader: {
    kindCompat: ['analysis'],
    responseFormat: TEXT,
    answerShape: 'prose',
    requiresChapterText: true,
    requiredBlocks: ['chapter', 'audience'],
    recommendedInputMode: 'chapter-content',
  },
  critic: {
    kindCompat: ['analysis'],
    responseFormat: JSON_FMT,
    answerShape: 'json',
    requiresChapterText: true,
    // План обязателен: без него `planCompliance` нечем заполнить, и «никто не
    // сверяет план с текстом» остаётся дырой при живых оценках.
    requiredBlocks: ['context', 'plan', 'chapter', 'audience'],
    recommendedInputMode: 'chapter-content',
    // Критику нужен канон целиком: он сверяет слабые места с Библией.
    loreCap: 800,
    // Индекс — полный бюджет: критик оценивает мир, а не только дифф главы.
    indexBudget: 900,
  },
  reviser: {
    kindCompat: ['revision'],
    responseFormat: TEXT,
    // Точечные правки — JSON-патчи, полное переписывание — проза. Транспорт
    // (JSON-режим вызова) включает `runReviser`, а не эта декларация.
    answerShape: 'prose-or-patches',
    requiresChapterText: true,
    // Контекст и план — после появления правок вместо переписывания: ревизор
    // теперь должен понимать, о чём глава в книге, а не только править абзацы.
    requiredBlocks: ['targets', 'chapter', 'style', 'critique', 'context', 'plan'],
    // Дефолт ревизора — «текст главы»; контекст/план он получает отдельными
    // блоками контракта, поэтому рекомендация не должна обещать другой режим.
    recommendedInputMode: 'chapter-content',
    // Фокусный контекст: ревизия правит абзацы, а не сверяет мир целиком —
    // полный канон только вытеснил бы текст главы из промпта.
    loreCap: 400,
    indexBudget: 500,
  },
};

/**
 * Маркеры, по которым тест проверяет наличие блока в реальном промпте. Блок
 * контекста начинается с секции персонажей (`contextBuilder`): так промпт
 * читается агентом как «Библия книги», а не как безымянный дамп сущностей.
 */
export const BLOCK_MARKERS: Record<InputBlock, RegExp | null> = {
  context: /\[(?:АКТУАЛЬНЫЕ )?ПЕРСОНАЖИ|\[КОНТЕКСТ|\[ХРОНИКА/i,
  // Книжные цифры живут в задании, а не в system: system обязан быть статичным
  // (prompt cache), поэтому объём и расстояние до финала приезжают блоком.
  targets: /\[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]/,
  plan: /\[УТВЕРЖДЕННЫЙ ПЛАН ГЛАВЫ|\[ПЛАН ГЛАВЫ\]/i,
  chapter: /\[ТЕКСТ ГЛАВЫ/i,
  style: /\[СТИЛЕВОЙ ПРОФИЛЬ/i,
  audience: /\[ЦЕЛЕВАЯ АУДИТОРИЯ]/i,
  finaleRoad: /\[ДВИЖЕНИЕ К ФИНАЛУ]/i,
  // Блок появляется только у книги с применённым планом завершения, поэтому в
  // `requiredBlocks` он не входит: контракт описывает возможность, а не гарантию.
  finalePlan: /\[ПЛАН ЗАВЕРШЕНИЯ]/i,
  // Как и `finalePlan`: блок есть только когда у прошлой главы выбраны идеи.
  ideasInWork: /\[ИДЕИ В РАБОТУ/i,
  // Тоже условный блок: появляется, только когда автор отметил фрагменты главы,
  // поэтому в `requiredBlocks` не входит.
  styleFeedback: /\[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ\]/i,
  // Паспорт правок — именованный блок: он несёт матрицу приоритетов и границу
  // «правим только перечисленное». Старая подпись «Замечания критика» больше
  // не используется, страж должен ловить именно новый блок.
  critique: /\[ПАСПОРТ ПРАВОК\]/,
  // Условные блоки графа повествования: появляются только у главы с заданным
  // фокалом / веткой, поэтому в `requiredBlocks` не входят.
  pov: /\[ТОЧКА ЗРЕНИЯ\]/,
  branch: /\[ВЕТКА\]/,
  // Тоже условный блок: без указания автора его нет вовсе (не пустой заголовок).
  runDirective: /\[УКАЗАНИЕ НА ПРОГОН\]/,
};

/** Контракт конкретного встроенного агента. */
export function getAgentContract(agentId: BuiltInAgentId): AgentInputContract {
  return AGENT_CONTRACTS[agentId];
}

/**
 * Блоки, которые режим входа своего агента подаёт в user-промпт.
 *
 * У своих агентов контракта-матрицы нет (её ключи — встроенные id), поэтому
 * режим входа и есть их контракт: `context` — Библия, `chapter-content` — текст
 * главы, `plan` — план главы, `context-chapter` — оба, `custom` — только задача.
 * Это единственное объявление набора блоков: по нему собирают промпт
 * (`customAgentInputs`), его же проверяют валидатор пайплайна и тест-страж.
 */
export function customInputBlocks(mode: AgentInputMode): InputBlock[] {
  switch (mode) {
    case 'context':
      return ['context'];
    case 'chapter-content':
      return ['chapter'];
    case 'plan':
      return ['plan'];
    case 'context-chapter':
      return ['context', 'chapter'];
    default:
      return [];
  }
}
