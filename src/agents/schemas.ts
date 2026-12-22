import { z } from 'zod';
import {
  CHARACTER_STATUSES,
  ITEM_STATUSES,
  LOCATION_STATUSES,
  LOCATION_UPDATE_STATUSES,
  PLOT_LINE_STATUSES,
} from '../types/entities';
import {
  arrayOf,
  boolish,
  clampedNumber,
  enumOf,
  numberWithDefault,
  optionalEnumOf,
  optionalNumber,
  stringArray,
} from './schemaCoercion';
import { AUDIENCE_AGES, tolerateString } from './schemaCommon';

/**
 * Схема идеи книги живёт отдельным модулем: она выросла вместе с замыслом
 * в ответе модели. Здесь — реэкспорт, чтобы импорт `../schemas` остался один.
 */
export { BookIdeaResultSchema } from './schemaBookIdea';
export type { InferredBookIdeaResult } from './schemaBookIdea';

/**
 * Точная цитата из текста главы, подтверждающая изменение мира.
 *
 * Пустая цитата допустима на уровне схемы: запись отсекает
 * `enforceSourceQuotes` (код, а не Zod). Строгий `min(1)` заставил бы ретраить
 * весь этап и после второго провала ронять «Мир» целиком — из-за одной забытой
 * цитаты. Строгость не ищите здесь: она в конвейере проверки диффа.
 */
const sourceQuoteSchema = z.string().default('');

/** Проверяемые инварианты сущности (новые правила/ограничения/способности). */
const canonFactsSchema = stringArray();
/** Полный лор сущности (длинный текст). */
const detailsSchema = tolerateString('');
/** Важность сущности для выборки релевантного контекста (по умолчанию — второстепенная). */
const importanceSchema = enumOf(['main', 'minor'] as const, 'minor');

/** Необязательный текст ответа модели: `undefined` остаётся `undefined`, число/строка → строка. */
const optionalText = z.preprocess(
  value => (value === undefined || value === null ? undefined : String(value)),
  z.string().optional()
);

const CharacterCreateSchema = z.object({
  name: z.string().min(1),
  description: tolerateString(''),
  status: enumOf(CHARACTER_STATUSES, 'active'),
  location: z.string().optional(),
  appearance: optionalText,
  personality: optionalText,
  position: optionalText,
  age: optionalNumber(),
  inventory: stringArray(),
  goals: z.string().optional(),
  fears: z.string().optional(),
  canonFacts: canonFactsSchema,
  details: detailsSchema,
  importance: importanceSchema,
  sourceQuote: sourceQuoteSchema,
});

const CharacterUpdateSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  status: optionalEnumOf(CHARACTER_STATUSES),
  location: z.string().optional(),
  appearance: optionalText,
  personality: optionalText,
  position: optionalText,
  age: optionalNumber(),
  addedInventory: stringArray(),
  removedInventory: stringArray(),
  statusChangeReason: z.string().optional(),
  descriptionUpdate: z.string().optional(),
  canonFacts: canonFactsSchema,
  sourceQuote: sourceQuoteSchema,
});

const LocationCreateSchema = z.object({
  name: z.string().min(1),
  description: tolerateString(''),
  status: enumOf(LOCATION_STATUSES, 'active'),
  canonFacts: canonFactsSchema,
  details: detailsSchema,
  importance: importanceSchema,
  sourceQuote: sourceQuoteSchema,
});

const LocationUpdateSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  status: optionalEnumOf(LOCATION_UPDATE_STATUSES),
  descriptionUpdate: z.string().optional(),
  canonFacts: canonFactsSchema,
  sourceQuote: sourceQuoteSchema,
});

const ItemCreateSchema = z.object({
  name: z.string().min(1),
  description: tolerateString(''),
  status: enumOf(ITEM_STATUSES, 'active'),
  ownerName: z.string().optional(),
  locationName: z.string().optional(),
  canonFacts: canonFactsSchema,
  details: detailsSchema,
  importance: importanceSchema,
  sourceQuote: sourceQuoteSchema,
});

const ItemUpdateSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  status: optionalEnumOf(ITEM_STATUSES),
  newOwnerName: z.string().optional(),
  newLocationName: z.string().optional(),
  canonFacts: canonFactsSchema,
  sourceQuote: sourceQuoteSchema,
});

const PlotLineCreateSchema = z.object({
  name: z.string().min(1),
  description: tolerateString(''),
  status: enumOf(PLOT_LINE_STATUSES, 'in_progress'),
  involvedCharacters: stringArray(),
  canonFacts: canonFactsSchema,
  details: detailsSchema,
  importance: importanceSchema,
  sourceQuote: sourceQuoteSchema,
});

const PlotLineUpdateSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  status: optionalEnumOf(PLOT_LINE_STATUSES),
  progressNotes: z.string().optional(),
  /**
   * «Как именно линия закрылась» — обязателен по промпту при
   * `resolved`/`abandoned`. В схеме терпим: пропуск не роняет весь дифф, а
   * превращается в честное «закрыта, но неизвестно как» (см. аудит финала).
   */
  resolutionSummary: z.string().optional(),
  canonFacts: canonFactsSchema,
  sourceQuote: sourceQuoteSchema,
});

/**
 * Дифф канона + **паспорт главы** в том же ответе.
 *
 * Три паспортных поля необязательные и терпимые: паспорт — улучшение, а не
 * условие канона. Кривой или отсутствующий паспорт не должен ронять дифф
 * (иначе одна забытая строка отменяла бы обновление Библии), поэтому разбор
 * паспорта идёт отдельно от применения диффа — `chapterMetaRun.applyWorldPassport`.
 *
 * Почему паспорт здесь: «Мир» — последний этап, правящий текст, и он читает
 * **финальный** текст главы. Отдельный микро-запрос паспорта после прозы
 * описывал черновик до ревизии и стоил ещё одного вызова на главу.
 */
export const ExtractedEntityDiffSchema = z.object({
  summaryOfEvents: tolerateString(''),
  emotionalScore: clampedNumber(-5, 5, 0),
  // `undefined` — «паспорта нет»; пустая строка означала бы «название пустое»,
  // и вызывающий код не отличил бы одно от другого.
  chapterTitle: tolerateString('').optional(),
  chapterSummary: tolerateString('').optional(),
  continuationSuggestions: arrayOf(z.string()).optional(),
  charactersToCreate: arrayOf(CharacterCreateSchema),
  charactersToUpdate: arrayOf(CharacterUpdateSchema),
  locationsToCreate: arrayOf(LocationCreateSchema),
  locationsToUpdate: arrayOf(LocationUpdateSchema),
  itemsToCreate: arrayOf(ItemCreateSchema),
  itemsToUpdate: arrayOf(ItemUpdateSchema),
  plotLinesToCreate: arrayOf(PlotLineCreateSchema),
  plotLinesToUpdate: arrayOf(PlotLineUpdateSchema),
});

export const ContinuityIssueSchema = z.object({
  severity: enumOf(['critical', 'warning', 'info'] as const, 'warning'),
  issue: z.string().min(1),
  entityName: z.string().optional(),
  explanation: tolerateString(''),
  suggestion: tolerateString(''),
  /** Источник замечания: детерминированная проверка или ИИ. */
  source: z.enum(['local', 'llm']).optional(),
});

export const ContinuityCheckResultSchema = z.object({
  hasIssues: boolish(false),
  score: clampedNumber(0, 100, 100),
  issues: arrayOf(ContinuityIssueSchema),
  positiveHighlights: stringArray(),
});

/**
 * Прозовые симптомы, которые критик подтвердил по блоку `[КАЧЕСТВО ПРОЗЫ]`.
 *
 * Поле необязательное: старые ответы и свои промпты его не знают, а отсутствие
 * значит «не проверял», а не «чисто». Детерминированные измерения остаются в
 * `utils/proseQuality` — здесь только то, что модель увидела в тексте.
 */
export const CritiqueProseFindingsSchema = z.object({
  opening: tolerateString('').optional(),
  sensoryOverload: stringArray().optional(),
  cliche: stringArray().optional(),
  unexplainedTerm: stringArray().optional(),
  ending: tolerateString('').optional(),
});

/**
 * Одна проверка жанрового контракта: что проверяли, чем закончилось и на что
 * опирается вывод. `pass` не показываем в интерфейсе — только нарушения, чтобы
 * «компас» не превращался в отчёт об успеваемости.
 */
export const CritiqueGenreFindingSchema = z.object({
  check: tolerateString(''),
  verdict: z.enum(['pass', 'risk', 'fail']).catch('risk'),
  evidence: tolerateString('').optional(),
  suggestion: tolerateString('').optional(),
});

export const CritiqueResultSchema = z.object({
  pacingScore: clampedNumber(1, 10, 7),
  dialogueScore: clampedNumber(1, 10, 7),
  emotionalImpactScore: clampedNumber(1, 10, 7),
  /** 1–2 предложения с логикой выставления оценок (показывается в диалоге критика). */
  analysisSummary: tolerateString(''),
  strengths: stringArray(),
  weaknesses: stringArray(),
  concreteSuggestions: stringArray(),
  /**
   * Что глава обязана была сделать по плану и не сделала.
   *
   * Опциональное поле, а не обязательное: ответы старых версий промпта приходят
   * без него, и `undefined` здесь значит «не проверял», а не «проверил, дыр нет».
   * Разбор в паспорт правок (`utils/revisionBrief`) превращает это в пустой
   * массив — то есть в отсутствие блока.
   */
  planCompliance: stringArray().optional(),
  /** Подтверждённые симптомы прозы; поле необязательное и терпимое. */
  proseFindings: CritiqueProseFindingsSchema.optional(),
  /**
   * Жанровый контракт: какие проверки профиля выполнены, а какие нарушены.
   * Необязательное и терпимое: старые ответы без поля остаются валидными, а
   * `undefined` значит «жанр не проверялся», не «нарушений нет».
   */
  genreFindings: z.array(CritiqueGenreFindingSchema).optional(),
});

/**
 * Ответ ревизора в режиме точечных правок: `{ "replacements": [{ find, replace,
 * reason? }] }`, где `find` — дословная цитата из исходника.
 *
 * Схема описывает **форму**, а не бизнес-правила: предел числа патчей
 * (`MAX_PATCHES`), минимальная длина якоря, уникальность и пересечения остаются в
 * апплаере (`utils/patchApplier.ts`) — там же, где они применяются к тексту.
 * `replacements` обязателен: ответ без ключа — это не «править нечего», а другой
 * формат, и вызывающий код обязан перейти к полному переписыванию.
 */
export const RevisionPatchesSchema = z.object({
  replacements: z.array(
    z.object({
      find: z.string().min(1),
      replace: z.string(),
      reason: z.string().optional(),
      /**
       * Факты/маркеры, которые патч обязан сохранить. Схема терпимая: старые
       * ответы без этих полей остаются валидными.
       */
      preserve: z.array(z.string()).optional(),
      /** Якоря других патчей, без которых этот патч не имеет смысла. */
      dependsOn: z.array(z.string()).optional(),
      /** Границы правки: точка, абзац или вся глава. */
      scope: z.enum(['sentence', 'paragraph', 'chapter']).optional(),
    })
  ),
});

/**
 * Ответ мета-агента «Сжатие Библии»: разделяет длинный лор на короткую сводку,
 * проверяемые инварианты и (опционально) свёрнутый полный лор.
 *
 * `description` и `canonFacts` — строгие: сводка и инварианты пишутся в Библию,
 * поэтому «строка вместо массива» или число вместо текста — испорченный ответ,
 * который нельзя угадывать (сжатие просто не применится). `details` остаётся
 * терпимым: это свёрнутый лор, и число там безопасно приводится к тексту.
 */
export const BibleCompactionResultSchema = z.object({
  description: z.string().default(''),
  canonFacts: z.array(z.string()).default([]),
  details: tolerateString(''),
});

/**
 * Ответ мета-агента «Секретарь стиля»: операторы манеры и список «избегать».
 * Схема терпимая по содержимому (длину, дедуп и отброс пересказов режет
 * `agents/runner/styleAgents.ts`), но требует оба ключа: без них правило не
 * записать в книгу.
 */
export const StyleSecretaryResultSchema = z.object({
  rules: z.array(z.string()).default([]),
  avoid: z.array(z.string()).default([]),
});

/**
 * Ответ мета-агента «Адаптер промптов»: запись agentId -> результат по одному из
 * двух контрактов. Либо полный `systemPrompt`, либо `edits` — пары
 * `{ find, replace }`, которые приложение само накладывает на исходный промпт.
 *
 * Схема намеренно терпимая к выбору режима: ответ с правками, полученный в
 * режиме полного текста (и наоборот), не должен превращаться в ошибку разбора —
 * какой контракт применять, решает раннер, а не модель.
 */
export const PromptAdapterResultSchema = z.record(
  z.string(),
  z.union([
    z.object({
      systemPrompt: z.string().min(1),
    }),
    z.object({
      // Пустой список — валидный no-op: модель честно говорит, что адаптировать
      // нечего. Раннер оставляет исходный промпт как есть (см. `adaptAgent`).
      edits: z.array(
        z.object({
          find: z.string().min(1),
          replace: z.string(),
          reason: z.string().optional(),
        })
      ),
    }),
  ])
);

/**
 * Ответ мета-агента «Сеятель из брифа»: структура книги (главы, сюжетные линии,
 * персонажи, локации), уточнённая из разобранного замысла. Любой массив может
 * быть пустым, но ключ обязателен.
 */
const BriefSeedChapterSchema = z.object({
  title: tolerateString(''),
  plan: tolerateString(''),
});

const BriefSeedNamedSchema = z.object({
  name: z.string().min(1),
  description: tolerateString(''),
});

export const BriefSeedResultSchema = z.object({
  chapters: arrayOf(BriefSeedChapterSchema),
  plotLines: arrayOf(BriefSeedNamedSchema),
  characters: arrayOf(BriefSeedNamedSchema),
  locations: arrayOf(BriefSeedNamedSchema),
});

/**
 * Ответ мета-агента «Следователь брифа»: уточняющие вопросы по красной зоне.
 * `field` — ключ поля брифа; неизвестные ключи отбрасывает раннер, а не схема,
 * чтобы один лишний пункт не обнулял весь ответ.
 */
export const BriefGrillQuestionSchema = z.object({
  field: tolerateString(''),
  question: tolerateString(''),
  why: tolerateString('').optional(),
});

export const BriefGrillResultSchema = z.object({
  questions: arrayOf(BriefGrillQuestionSchema),
});

/**
 * Оценка одной сюжетной линии в плане финализатора: имя, текущий статус,
 * вердикт (закрыта / к закрытию / намеренно открыта) и предлагаемая глава
 * закрытия. Все поля «терпимые» — модель может опустить необязательные.
 */
const FinaleThreadAssessmentSchema = z.object({
  name: tolerateString(''),
  status: tolerateString(''),
  verdict: enumOf(['resolved', 'to_close', 'intentionally_open'] as const, 'to_close'),
  resolutionChapter: optionalNumber(),
  note: tolerateString(''),
});

/** Предложение главы завершения: номер, заголовок, план и какие линии закрывает. */
const FinaleChapterProposalSchema = z.object({
  number: numberWithDefault(0),
  title: tolerateString(''),
  plan: tolerateString(''),
  closes: stringArray(),
  kind: z.enum(['new', 'changed', 'existing']).optional().default('existing'),
});

/**
 * Режим финала: отсутствующее поле — `hybrid` (дефолт), а незнакомая строка
 * (`epic`, `открытый`) — ошибка схемы. Подменять невалидный режим дефолтом
 * нельзя: `runFinalizer` ловит ошибку и отдаёт детерминированный фолбэк, тогда
 * как тихая подмена выдала бы пользователю не тот финал, который он выбрал.
 */
const finaleModeSchema = z.preprocess(
  value => (value === undefined || value === null ? 'hybrid' : value),
  z.enum(['closed', 'hybrid', 'open'])
);

/** Ответ мета-агента «Финализатор»: план завершения книги. */
export const FinalePlanResultSchema = z.object({
  mode: finaleModeSchema,
  completeness: clampedNumber(0, 100, 0),
  verdict: tolerateString(''),
  suggestions: stringArray(),
  threads: arrayOf(FinaleThreadAssessmentSchema),
  chapters: arrayOf(FinaleChapterProposalSchema),
  chapterCountDelta: numberWithDefault(0),
});

/** Ответ мета-агента «Аудитор финала»: отчёт о целостности финала. */
export const FinaleAuditResultSchema = z.object({
  closedCount: numberWithDefault(0),
  openThreads: arrayOf(FinaleThreadAssessmentSchema),
  risks: arrayOf(ContinuityIssueSchema),
  logicalScore: clampedNumber(0, 100, 100),
  verdict: tolerateString(''),
  passed: boolish(false),
});

/**
 * Ответ мета-агента «Саммаризатор произведения»: пережатое тело саммари и
 * отдельные заметки о стилистике. Поля «терпимые» — модель может опустить любое
 * из них, тогда соответствующая часть остаётся из детерминированного драфта.
 */
export const WorkSummaryResultSchema = z.object({
  body: tolerateString(''),
  styleNotes: tolerateString(''),
});

/**
 * Паспорт главы из ответа служебного агента «chapterMeta»: название, синопсис и
 * идеи продолжения. Все поля терпимые — модель может опустить любое, тогда
 * соответствующее значение главы остаётся прежним (или берётся детерминированно
 * из `utils/chapterAutoTitle.ts`). Пустой ответ — валидный: паспорт не собрался.
 */
export const ChapterMetaSchema = z.object({
  title: tolerateString(''),
  summary: tolerateString(''),
  suggestions: arrayOf(tolerateString('')),
});

/**
 * Заказ на обложку от служебного агента `coverArtist`.
 *
 * Все поля терпимые: если модель не ответила частью, автор всё равно получает
 * рабочий промпт (fallback-шаблон) и правит его руками — пустой ответ не должен
 * превращаться в пустое поле без объяснений.
 */
/** Заказ иллюстрации: промпт кадра, негативный промпт и заметка автору. */
export const IllustrationArtistSchema = z.object({
  prompt: tolerateString(''),
  negativePrompt: tolerateString(''),
  styleNotes: tolerateString(''),
});

export const CoverArtistSchema = z.object({
  imagePrompt: tolerateString(''),
  negativePrompt: tolerateString(''),
  title: tolerateString(''),
  author: tolerateString(''),
  tagline: tolerateString(''),
  styleNotes: tolerateString(''),
});

/**
 * Саммари одной главы из ответа аналитика импорта. Номер главы модели берут из
 * маркера `<ГЛАВА N: …>`; нечисло превращается в 0 и отбрасывается вызывающим
 * кодом (саммари без главы писать некуда).
 */
const ImportedChapterSummarySchema = z.object({
  number: numberWithDefault(0),
  summary: tolerateString(''),
});

/**
 * Замечание аналитика к загруженной главе: тип, формулировка, цитата и
 * предлагаемая правка.
 *
 * Все поля терпимые: замечания — это совет, а не данные книги, и один пропущенный
 * ключ не должен отклонять весь ответ (тогда пропали бы и саммари, и дифф мира).
 * Пустые замечания отбрасывает `utils/bookImport/parse.ts`.
 */
const ImportIssueSchema = z.object({
  chapterNumber: numberWithDefault(0),
  severity: enumOf(['logic', 'continuity', 'fact', 'style'] as const, 'logic'),
  issue: tolerateString(''),
  quote: tolerateString(''),
  suggestion: tolerateString(''),
});

/**
 * Ответ аналитика импортированной книги: **тот же** дифф канона, что у Хранителя
 * мира, плюс саммари глав пачки и замечания к тексту. Одна модель канона на всё
 * приложение: результат сливается существующим `mergeEntities`.
 */
export const ImportAnalystResultSchema = ExtractedEntityDiffSchema.extend({
  chapterSummaries: arrayOf(ImportedChapterSummarySchema),
  issues: arrayOf(ImportIssueSchema),
});

/**
 * Метаданные импортированной книги: название, жанр (канонизируется после
 * разбора), синопсис, тип и аудитория. Все текстовые поля терпимые: пустая
 * строка не роняет ответ, а оставляет значение мастера.
 */
export const ImportedBookMetaSchema = z.object({
  title: tolerateString(''),
  genre: tolerateString(''),
  synopsis: tolerateString(''),
  kind: enumOf(['book', 'story', 'collection'] as const, 'book'),
  targetAge: optionalEnumOf(AUDIENCE_AGES),
  readerExpectation: tolerateString(''),
});

export type InferredImportedBookMeta = z.infer<typeof ImportedBookMetaSchema>;

export type InferredExtractedEntityDiff = z.infer<typeof ExtractedEntityDiffSchema>;
export type InferredContinuityCheckResult = z.infer<typeof ContinuityCheckResultSchema>;
export type InferredCritiqueResult = z.infer<typeof CritiqueResultSchema>;
export type InferredBibleCompactionResult = z.infer<typeof BibleCompactionResultSchema>;
