/**
 * Серия книг из одного произведения.
 *
 * Слой решает три задачи и ничего не знает о хранилище:
 *  1. разбирает план серии из ответа модели (JSON, тот же дух, что у «Архитектора
 *     книги», но с томами);
 *  2. собирает чистые документы `Book` для каждого тома — с провенансом
 *     `seriesId`/`continuedFrom`, общей Библией, стилем и каноном источника;
 *  3. считает, что получится по объёму, чтобы автор видел авторские листы до
 *     создания книг.
 *
 * Оригинал здесь не мутируется. Привязка источника к серии — отдельная чистая
 * функция `withSeriesMembership`, которую применяет стор одной записью.
 */
import type { Book, Chapter, ChapterWordRange, GenerationStepId } from '../types/book';
import type { Character, EntitiesState, Item, Location } from '../types/entities';
import { DEFAULT_PIPELINE, type Pipeline } from '../types/pipeline';
import { stampBookSchema } from '../data/bookSchema';
import { generateId } from './ids';
import { normalizeChapterTitle } from './chapterTitle';
import { normalizeKey } from './strings';
import { seriesPlanVarietyWarnings } from './storyVariety';
import { normalizeSceneExtras } from './scenePlan';
import { parseSeriesArcs, seedSeriesArcs, type SeriesArcPlan } from './seriesArcPlan';
import { suggestedPromptSetId } from '../data/workTypes';

/**
 * Полный контур тома серии. Усечённый `['text', 'world']` запрещён: без плана,
 * критика и ревизии серия снова будет генерировать нейрослоп.
 */
export const SERIES_STEPS: GenerationStepId[] = ['plan', 'text', 'critique', 'revision', 'world'];

/** Одного generationConfig.steps недостаточно: собственный pipeline книги
 * имеет приоритет, а глобальный пресет может быть сокращённым. */
export function volumePipeline(source?: Pipeline): Pipeline {
  const pipeline = structuredClone(source ?? DEFAULT_PIPELINE);
  const stages = pipeline.stages;
  const required = DEFAULT_PIPELINE.stages.map(template => {
    const index = stages.findIndex(stage => stage.agentId === template.agentId && stage.kind === template.kind);
    if (index >= 0) return { ...stages.splice(index, 1)[0], enabled: true };
    const id = stages.some(stage => stage.id === template.id) ? generateId() : template.id;
    const mode = source?.stages.find(stage => stage.kind === 'prose')?.mode ?? template.mode;
    return { ...template, id, mode };
  });
  const [plan, text, critique, revision, world] = required;
  return {
    ...pipeline,
    stages: [
      plan,
      ...stages.filter(stage => stage.kind === 'plan'),
      text,
      ...stages.filter(stage => stage.kind === 'prose' || stage.kind === 'analysis'),
      critique,
      revision,
      ...stages.filter(stage => stage.kind === 'revision' || stage.kind === 'world'),
      world,
    ],
  };
}

export const SERIES_VOLUMES_MIN = 2;
export const SERIES_VOLUMES_MAX = 8;
export const SERIES_CHAPTERS_MIN = 1;
export const SERIES_CHAPTERS_MAX = 120;

/** Один авторский лист — 40 000 знаков с пробелами (издательская норма). */
export const AUTHOR_SHEET_CHARS = 40_000;

export interface SeriesChapterPlan {
  title: string;
  plan: string;
  /** Тип сцены из `Beat`: инструмент разнообразия. */
  beat?: string;
  /** Чего ещё не было в этом томе. */
  uniqueAction?: string;
  /** Что меняется: власть, доверие или знание. */
  powerShift?: string;
}

export interface SeriesCanonCharacter {
  name: string;
  role?: string;
  voice?: string;
  facts?: string[];
}

export interface SeriesCanonEntry {
  name: string;
  role?: string;
}

/** Канон тома: только имена и роли, без глав. Голос — обязателен для персонажей. */
export interface SeriesCanonEntities {
  characters?: SeriesCanonCharacter[];
  locations?: SeriesCanonEntry[];
  items?: SeriesCanonEntry[];
}

export interface SeriesVolumePlan {
  title: string;
  synopsis: string;
  /** Хронологический период тома: «2027–2031». */
  period?: string;
  /** Жанр тома; нет — берётся жанр серии или источника. */
  genre?: string;
  /** Новые сущности тома: засеваются в этот и последующие тома. */
  canonEntities?: SeriesCanonEntities;
  chapters: SeriesChapterPlan[];
}

export interface SeriesPlan {
  /** Название цикла; в документы книг не пишется, нужно диалогу и отчёту. */
  seriesTitle: string;
  /** Жанр серии: источник мог определиться неверно при импорте. */
  genre?: string;
  volumes: SeriesVolumePlan[];
  seriesArcs?: SeriesArcPlan[];
  /** Штампы и приёмы, запрещённые во всей серии (уходят в `styleAvoid` томов). */
  styleAvoid?: string[];
  /** Дисклеймер первой страницы: «все совпадения случайны» и т.п. */
  disclaimer?: string;
}

export interface SeriesVolumeOptions {
  /** Целевой объём одного тома в авторских листах. */
  authorSheetsPerVolume?: number;
  /** Ориентир слов на главу: из него считается `chapterWordRange`. */
  wordsPerChapter?: number;
  /** Фиксированное «сейчас» для тестов и воспроизводимых прогонов. */
  now?: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function extractJsonObject(text: string): string {
  const cleaned = (text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  // Корень-массив тоже валиден: иначе первый `{` внутри тома обрезал бы список.
  if (cleaned.startsWith('[')) return cleaned;
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  return start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
}

function parseChapter(value: unknown): SeriesChapterPlan | null {
  if (typeof value === 'string') {
    const plan = value.trim();
    return plan ? { title: '', plan } : null;
  }
  const record = asRecord(value);
  if (!record) return null;
  const title = asString(record.title);
  const plan = asString(record.plan) || asString(record.summary) || asString(record.description);
  if (!title && !plan) return null;
  const beat = asString(record.beat);
  const uniqueAction = asString(record.uniqueAction);
  const powerShift = asString(record.powerShift);
  return {
    title,
    plan,
    ...(beat ? { beat } : {}),
    ...(uniqueAction ? { uniqueAction } : {}),
    ...(powerShift ? { powerShift } : {}),
  };
}

function parseCanonEntry(value: unknown): SeriesCanonEntry | null {
  if (typeof value === 'string') {
    const name = value.trim();
    return name ? { name } : null;
  }
  const record = asRecord(value);
  if (!record) return null;
  const name = asString(record.name);
  if (!name) return null;
  const role = asString(record.role) || asString(record.description);
  return { name, ...(role ? { role } : {}) };
}

function parseCanonCharacter(value: unknown): SeriesCanonCharacter | null {
  const entry = parseCanonEntry(value);
  if (!entry) return null;
  const record = asRecord(value);
  const voice = record ? asString(record.voice) : '';
  const rawFacts = record && Array.isArray(record.facts) ? record.facts : [];
  const facts = rawFacts.map(asString).filter(Boolean).slice(0, 8);
  return {
    ...entry,
    ...(voice ? { voice } : {}),
    ...(facts.length > 0 ? { facts } : {}),
  };
}

function parseCanonEntities(value: unknown): SeriesCanonEntities | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const characters = (Array.isArray(record.characters) ? record.characters : [])
    .map(parseCanonCharacter)
    .filter((entry): entry is SeriesCanonCharacter => entry !== null)
    .slice(0, 80);
  const locations = (Array.isArray(record.locations) ? record.locations : [])
    .map(parseCanonEntry)
    .filter((entry): entry is SeriesCanonEntry => entry !== null)
    .slice(0, 40);
  const items = (Array.isArray(record.items) ? record.items : [])
    .map(parseCanonEntry)
    .filter((entry): entry is SeriesCanonEntry => entry !== null)
    .slice(0, 40);
  if (characters.length + locations.length + items.length === 0) return undefined;
  return { characters, locations, items };
}

function parseVolume(value: unknown, index: number): SeriesVolumePlan | null {
  const record = asRecord(value);
  if (!record) return null;
  const rawChapters = Array.isArray(record.chapters) ? record.chapters : [];
  const chapters = rawChapters
    .map(parseChapter)
    .filter((chapter): chapter is SeriesChapterPlan => chapter !== null)
    .slice(0, SERIES_CHAPTERS_MAX)
    .map((chapter, chapterIndex) => ({
      ...chapter,
      title: normalizeChapterTitle(chapter.title, `Глава ${chapterIndex + 1}`),
    }));
  if (chapters.length === 0) return null;
  const period = asString(record.period) || asString(record.years);
  const canonEntities = parseCanonEntities(record.canonEntities ?? record.canon);
  return {
    title: asString(record.title) || `Том ${index + 1}`,
    synopsis: asString(record.synopsis),
    ...(period ? { period } : {}),
    ...(asString(record.genre) ? { genre: asString(record.genre) } : {}),
    ...(canonEntities ? { canonEntities } : {}),
    chapters,
  };
}

/**
 * Разбор плана серии: JSON `{seriesTitle, volumes:[…]}` или просто массив томов.
 *
 * Возвращает `null`, если структура не сложилась: пустой план нельзя показывать
 * как «готово», иначе автор создаст книги без планов.
 */
export function parseSeriesPlan(text: string, fallbackTitle = ''): SeriesPlan | null {
  if (!(text || '').trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObject(text));
  } catch {
    return null;
  }
  const record = asRecord(parsed);
  const rawVolumes = Array.isArray(parsed)
    ? parsed
    : Array.isArray(record?.volumes)
      ? record.volumes
      : Array.isArray(record?.books)
        ? record.books
        : [];
  if (rawVolumes.length === 0) return null;
  const volumes = rawVolumes
    .map(parseVolume)
    .filter((volume): volume is SeriesVolumePlan => volume !== null)
    .slice(0, SERIES_VOLUMES_MAX);
  if (volumes.length < SERIES_VOLUMES_MIN) return null;
  const styleAvoid = (Array.isArray(record?.styleAvoid) ? record?.styleAvoid ?? [] : [])
    .map(asString)
    .filter(Boolean)
    .slice(0, 20);
  const disclaimer = asString(record?.disclaimer);
  const seriesArcs = parseSeriesArcs(record?.seriesArcs, volumes.length);
  return {
    seriesTitle: asString(record?.seriesTitle) || asString(record?.title) || fallbackTitle,
    ...(asString(record?.genre) ? { genre: asString(record?.genre) } : {}),
    volumes,
    ...(seriesArcs.length ? { seriesArcs } : {}),
    ...(styleAvoid.length > 0 ? { styleAvoid } : {}),
    ...(disclaimer ? { disclaimer } : {}),
  };
}

/** Канон источника для плана серии: имена, обращения и жёсткие факты. */
export function buildSeriesCanonDigest(book: Book): string {
  const lines: string[] = [];
  const characters = book.entities?.characters ?? [];
  if (characters.length > 0) {
    lines.push(
      'Персонажи: ' +
        characters
          .map(character => {
            const forms = character.addressForms?.length
              ? ` (${character.addressForms.join(', ')})`
              : '';
            return `${character.fullName || character.name}${forms}`;
          })
          .join('; ')
    );
  }
  const locations = book.entities?.locations ?? [];
  if (locations.length > 0) {
    lines.push(`Локации: ${locations.map(location => location.name).join('; ')}`);
  }
  const items = book.entities?.items ?? [];
  if (items.length > 0) {
    lines.push(`Предметы: ${items.map(item => item.name).join('; ')}`);
  }
  if (book.canon?.facts?.length) {
    lines.push(`Жёсткие факты: ${book.canon.facts.join('; ')}`);
  }
  return lines.join('\n');
}

/**
 * Сжатый вход для промпта: саммари книги и глав, если они уже посчитаны.
 *
 * Без саммари остаётся синопсис: режим не требует отдельного платного прохода,
 * но и не притворяется, что модель прочитала 300 тысяч знаков.
 */
export function buildSeriesSourceDigest(book: Book): string {
  const parts: string[] = [];
  if (book.summaries?.body.trim()) parts.push(book.summaries.body.trim());
  for (const arc of book.summaries?.arcs ?? []) {
    const text = arc.text?.trim();
    if (text) parts.push(`Главы ${arc.fromChapter}–${arc.toChapter}: ${text}`);
  }
  for (const tail of book.summaries?.tail ?? []) {
    const text = tail.text?.trim();
    if (text) parts.push(`${tail.title}: ${text}`);
  }
  for (const chapter of book.chapters) {
    const text = chapter.summaryStale ? '' : chapter.summary?.trim();
    if (text) parts.push(`${chapter.title}: ${text}`);
  }
  return parts.join('\n');
}

/**
 * Промпт «превратить книгу в серию». Один и тот же текст для API и внешнего чата:
 * второй канал — не деградация, а тот же разбор JSON.
 */
export function buildSeriesPlanPrompt(
  book: Book,
  options: {
    volumes: number;
    chaptersPerVolume: number;
    authorSheetsPerVolume?: number;
    sourceDigest?: string;
  }
): string {
  const volumes = clamp(options.volumes, SERIES_VOLUMES_MIN, SERIES_VOLUMES_MAX);
  const chapters = clamp(
    options.chaptersPerVolume,
    SERIES_CHAPTERS_MIN,
    SERIES_CHAPTERS_MAX
  );
  const sheets = options.authorSheetsPerVolume ?? 15;
  const digest = (options.sourceDigest || '').trim();
  return `[ПРЕВРАТИТЬ КНИГУ В СЕРИЮ]
Исходная книга: «${book.title}»
Жанр: ${book.genre || 'не задан'}
Синопсис: ${book.synopsis || 'не задан'}

[КАНОН ИСХОДНОЙ КНИГИ]
${buildSeriesCanonDigest(book) || 'Канон пока не заполнен.'}
Не переименовывай исходных персонажей, локации и предметы. Если в томе появляется новый герой — дай ему имя и голос.

Задача: разложить этот замысел на ${volumes} самостоятельные книги цикла. Каждый том — законченная история с собственной аркой, но общий мир, персонажи и сквозные линии продолжаются. Ориентир объёма: ${sheets} авторских листов на том (около ${chapters} глав по 2 000–2 600 слов).
${digest ? `\n[РАЗБОР ИСХОДНОГО ТЕКСТА]\n${digest}\n` : ''}
Требования:
- Не пересказывай исходник по главам: пересобери конфликт, углубь персонажей и добавь 3–5 новых сюжетных линий на цикл.
- Убери ИИ-клише: абстрактную сенсорику («запах усталости»), триады «смесью A, B и C», двойные усилители, финалы-клише.
- У каждого тома: название, синопсис на 4–6 предложений, период действия (например «2027–2031»), ${chapters} глав.
- Периоды томов идут по возрастанию и не пересекаются: книга 2 не может начинаться раньше книги 1.
- Для каждого тома заполни canonEntities: новые персонажи (с voice — 1–2 предложения о манере речи), локации и предметы. Не повторяй в canonEntities исходных персонажей, если они не меняются.
- У каждой главы: название из 3–7 слов, тип сцены beat (из списка: discovery, confrontation, negotiation, trial, escape, chase, betrayal, intimate, public, failure, recovery, preparation, consequence, sacrifice, ritual, investigation), уникальное действие uniqueAction (чего ещё не было в томе), что меняется powerShift (power / trust / knowledge) и план на 100–180 слов: цель сцены, препятствие, поворот, решение, цена и что меняется к концу.
- Биты не повторяются больше двух глав подряд; не больше одной «документальной» сцены на 3 главы. Запрещён шаблон «герой пришёл → ему показали бумагу → он подписал/отказался → забрал копию». Подпись или документ — только когда цена конкретна.
- Укажи в seriesArcs сквозные вопросы цикла, без спойлеров и ответов из будущего. firstVolume — номер первого тома линии, начиная с 1. В каждом следующем томе развивай её, развязку назначь в последнем. Локальные линии закрой в своём томе.
- Не делай финал каждого тома одинаковым: у тома свой тип развязки.

Верни строго один JSON-объект без markdown и комментариев:
{
  "seriesTitle": "название цикла",
  "seriesArcs": [{ "name": "название линии", "description": "нерешённый вопрос", "firstVolume": 1 }],
  "genre": "жанр серии",
  "disclaimer": "Все персонажи и совпадения случайны…",
  "volumes": [
    {
      "title": "название тома",
      "period": "2027–2031",
      "synopsis": "синопсис тома",
      "canonEntities": {
        "characters": [{ "name": "имя", "role": "роль в томе", "voice": "манера речи" }],
        "locations": [{ "name": "место", "role": "зачем нужно" }],
        "items": [{ "name": "предмет", "role": "зачем нужен" }]
      },
      "chapters": [
        { "title": "название главы", "beat": "confrontation", "uniqueAction": "что герой делает впервые", "powerShift": "power", "plan": "план главы" }
      ]
    }
  ],
  "styleAvoid": ["штамп или приём, которого в серии быть не должно"]
}`;
}

function volumeWordRange(chapterCount: number, options: SeriesVolumeOptions): ChapterWordRange {
  const wordsPerChapter = options.wordsPerChapter ??
    Math.round(((options.authorSheetsPerVolume ?? 15) * AUTHOR_SHEET_CHARS) / 6 / Math.max(1, chapterCount));
  const min = clamp(Math.round(wordsPerChapter * 0.85), 400, 8_000);
  const max = clamp(Math.round(wordsPerChapter * 1.15), min + 100, 9_000);
  return { min, max };
}

/** Копия источника с привязкой к серии. Контент и главы не меняются. */
export function withSeriesMembership(source: Book, seriesId: string): Book {
  if (source.seriesId === seriesId) return source;
  return { ...source, seriesId, updatedAt: Date.now() };
}

function canonDescription(role?: string): string {
  return (role || '').trim().slice(0, 300);
}

/**
 * Слить канон тома с уже накопленным.
 *
 * Совпадение по имени не создаёт дубль: у существующей сущности заполняются
 * только пустые поля. Это важно для исходных героев — план не переписывает
 * канон источника, но может дать голос персонажу, у которого его не было.
 */
export function mergeSeriesCanonEntities(
  base: EntitiesState,
  canon?: SeriesCanonEntities
): EntitiesState {
  if (!canon) return base;
  const next: EntitiesState = {
    characters: structuredClone(base.characters),
    locations: structuredClone(base.locations),
    items: structuredClone(base.items),
    plotLines: structuredClone(base.plotLines),
  };
  const characterByKey = new Map<string, Character>();
  for (const character of next.characters) {
    characterByKey.set(normalizeKey(character.name), character);
    // План показывает модели `fullName || name`; без второго ключа голос
    // исходного героя уходил бы в дубль с полным именем.
    if (character.fullName?.trim()) {
      characterByKey.set(normalizeKey(character.fullName), character);
    }
  }
  for (const entry of canon.characters ?? []) {
    const key = normalizeKey(entry.name);
    const existing = characterByKey.get(key);
    if (existing) {
      if (!existing.voice?.trim() && entry.voice?.trim()) existing.voice = entry.voice.trim();
      if (!existing.description.trim() && entry.role?.trim()) {
        existing.description = canonDescription(entry.role);
      }
      if (entry.facts?.length) {
        existing.canonFacts = Array.from(
          new Set([...(existing.canonFacts ?? []), ...entry.facts])
        ).slice(0, 12);
      }
      continue;
    }
    const character: Character = {
      id: generateId(),
      name: entry.name,
      description: canonDescription(entry.role) || 'Новый персонаж серии.',
      status: 'active',
      importance: 'minor',
      ...(entry.voice?.trim() ? { voice: entry.voice.trim() } : {}),
      ...(entry.facts?.length ? { canonFacts: entry.facts.slice(0, 12) } : {}),
    };
    next.characters.push(character);
    characterByKey.set(key, character);
    if (character.fullName?.trim()) characterByKey.set(normalizeKey(character.fullName), character);
  }

  const mergeNamed = (
    list: Array<Location | Item>,
    entries: SeriesCanonEntry[],
    make: (entry: SeriesCanonEntry) => Location | Item
  ) => {
    const byKey = new Map(list.map(entity => [normalizeKey(entity.name), entity]));
    for (const entry of entries) {
      const key = normalizeKey(entry.name);
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.description.trim() && entry.role?.trim()) {
          existing.description = canonDescription(entry.role);
        }
        continue;
      }
      const entity = make(entry);
      list.push(entity);
      byKey.set(key, entity);
    }
  };
  mergeNamed(next.locations, canon.locations ?? [], entry => ({
    id: generateId(),
    name: entry.name,
    description: canonDescription(entry.role) || 'Новое место серии.',
    status: 'active',
    importance: 'minor',
  }));
  mergeNamed(next.items, canon.items ?? [], entry => ({
    id: generateId(),
    name: entry.name,
    description: canonDescription(entry.role) || 'Новый предмет серии.',
    status: 'active',
    importance: 'minor',
  }));
  return next;
}

function canonWithPeriod(source: Book, period?: string): Book['canon'] | undefined {
  const base = source.canon ? structuredClone(source.canon) : undefined;
  const fact = period?.trim() ? `Действие тома: ${period.trim()}.` : '';
  if (!fact) return base;
  return {
    ...(base ?? {}),
    facts: Array.from(new Set([...(base?.facts ?? []), fact])).slice(0, 30),
  };
}

/**
 * Документы томов серии.
 *
 * Копируется то, что делает серию одной серией: жанр, стиль, канон, словарь,
 * аудитория, пайплайн и набор промптов. Не копируются: текст, бриф исходной
 * книги, саммари, обложка, история, завершённость и протухший план финала.
 * Из сюжетных линий переносятся только открытые вопросы цикла.
 */
export function buildSeriesVolumes(
  source: Book,
  plan: SeriesPlan,
  options: SeriesVolumeOptions = {}
): Book[] {
  const now = options.now ?? Date.now();
  const seriesId = source.seriesId || source.id;
  let cumulative: EntitiesState = {
    characters: structuredClone(source.entities.characters),
    locations: structuredClone(source.entities.locations),
    items: structuredClone(source.entities.items),
    plotLines: [],
  };

  const created: Book[] = [];
  const arcs = seedSeriesArcs(plan.seriesArcs ?? [], plan.volumes.length, source.entities.plotLines);
  plan.volumes.forEach((volume, index) => {
    cumulative = mergeSeriesCanonEntities(cumulative, volume.canonEntities);
    const entities = structuredClone(cumulative);
    entities.plotLines = arcs[index];
    const disclaimer = plan.disclaimer?.trim();
    const chapters: Chapter[] = volume.chapters.map((item, chapterIndex) => {
      // Тип сцены, уникальное действие и powerShift приходят из плана серии.
      // Валидация типа происходит здесь: в типизированную карточку не попадает
      // ни неизвестный бит, ни неизвестный тип сдвига.
      const sceneExtras = normalizeSceneExtras(item);
      return {
        id: generateId(),
        number: chapterIndex + 1,
        title: normalizeChapterTitle(item.title, `Глава ${chapterIndex + 1}`),
        plan: item.plan.trim(),
        content: '',
        ...(chapterIndex === 0 && disclaimer
          ? { epigraph: { text: disclaimer, source: 'От автора' } }
          : {}),
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 0,
        ...(Object.keys(sceneExtras).length > 0 ? { scenePlan: sceneExtras } : {}),
      };
    });
    const createdAt = now + index;
    const previous = index === 0 ? source : created[index - 1];
    const title = volume.title.trim() || `${source.title}. Том ${index + 1}`;
    const genre = volume.genre || plan.genre || source.genre;
    const canon = canonWithPeriod(source, volume.period);
    // Жанр серии важнее жанра импортированного источника: у загруженной книги
    // он часто определён эвристикой неверно, а вместе с ним наследовался и
    // чужой набор промптов.
    const promptSetId =
      plan.genre || volume.genre
        ? suggestedPromptSetId({ genre, kind: 'book' }) ?? source.promptSetId
        : source.promptSetId;
    created.push(stampBookSchema({
      id: generateId(),
      title,
      genre,
      synopsis: volume.synopsis.trim(),
      kind: 'book',
      entities,
      chapters,
      createdAt,
      updatedAt: createdAt,
      bibleUpdatedAt: createdAt,
      ...(source.styleConfig || plan.styleAvoid?.length
        ? {
            styleConfig: {
              ...(source.styleConfig
                ? structuredClone(source.styleConfig)
                : { selectedGenres: [], selectedAuthors: [] }),
              ...(plan.genre || volume.genre
                ? { selectedGenres: [genre] }
                : {}),
              styleAvoid: Array.from(
                new Set([...(source.styleConfig?.styleAvoid ?? []), ...(plan.styleAvoid ?? [])])
              ).slice(0, 20),
            },
          }
        : {}),
      ...(source.targetAudience
        ? { targetAudience: structuredClone(source.targetAudience) }
        : {}),
      ...(canon ? { canon } : {}),
      ...(source.terms ? { terms: structuredClone(source.terms) } : {}),
      ...(promptSetId ? { promptSetId } : {}),
      ...(source.humanizationLevel ? { humanizationLevel: source.humanizationLevel } : {}),
      pipeline: volumePipeline(source.pipeline),
      ...(source.finaleConfig
        ? {
            finaleConfig: {
              ...source.finaleConfig,
              lastPlan: undefined,
              earlyPlanDone: undefined,
            },
          }
        : {}),
      seriesId,
      ...(volume.period?.trim() ? { seriesPeriod: volume.period.trim() } : {}),
      continuedFrom: { bookId: previous.id, title: previous.title },
      generationConfig: {
        ...(source.generationConfig ?? {}),
        steps: [...SERIES_STEPS],
        targetChapterCount: chapters.length,
        pauseBetweenChapters: false,
        channel: 'pipeline',
        chapterWordRange: volumeWordRange(chapters.length, options),
      },
    }));
  });
  return created;
}

/** Годы периода: «2027–2031», «2027-2031», «2027». */
export function parseSeriesPeriod(period?: string): { from: number; to: number } | null {
  const text = (period || '').replace(/\s+/g, '');
  if (!text) return null;
  const range = /^(\d{4})[–—-](\d{4})$/.exec(text);
  if (range) {
    const from = Number(range[1]);
    const to = Number(range[2]);
    return from <= to ? { from, to } : null;
  }
  const single = /^(\d{4})$/.exec(text);
  return single ? { from: Number(single[1]), to: Number(single[1]) } : null;
}

/**
 * Предупреждения плана серии: не блокируют создание, но автор видит их до него.
 * Даты — главная беда режима: вторая книга легко «сжимается» в тот же год.
 * Разнообразие битов проверяет отдельный слой `storyVariety`.
 */
export function seriesPlanWarnings(plan: SeriesPlan): string[] {
  const warnings: string[] = [...seriesPlanVarietyWarnings(plan).map(w => w.message)];
  if (!plan.seriesArcs?.length) warnings.push('Не заданы сквозные линии серии (seriesArcs).');
  let previous: { from: number; to: number } | null = null;
  plan.volumes.forEach((volume, index) => {
    const period = parseSeriesPeriod(volume.period);
    if (!volume.period?.trim()) {
      warnings.push(`Том ${index + 1}: не указан период действия.`);
    } else if (!period) {
      warnings.push(`Том ${index + 1}: период «${volume.period}» не читается как годы.`);
    } else if (previous && period.from <= previous.to) {
      warnings.push(
        `Том ${index + 1}: период «${volume.period}» пересекается или идёт не по возрастанию.`
      );
    }
    if (period) previous = period;
    const missingVoice = (volume.canonEntities?.characters ?? []).filter(
      character => !character.voice?.trim()
    );
    if (missingVoice.length > 0) {
      warnings.push(
        `Том ${index + 1}: без голоса — ${missingVoice.map(c => c.name).join(', ')}.`
      );
    }
  });
  return warnings;
}

export interface SeriesPlanStats {
  volumes: number;
  chapters: number;
  /** Оценка знаков: план задаёт число глав, а не фактический текст. */
  estimatedChars: number;
  authorSheets: number;
}

/** Оценка объёма плана для превью: 6 знаков на слово — та же оценка, что в промпте. */
export function seriesPlanStats(plan: SeriesPlan, options: SeriesVolumeOptions = {}): SeriesPlanStats {
  const chapters = plan.volumes.reduce((sum, volume) => sum + volume.chapters.length, 0);
  const estimatedChars = plan.volumes.reduce((sum, volume) => {
    const { min, max } = volumeWordRange(volume.chapters.length, options);
    return sum + volume.chapters.length * ((min + max) / 2) * 6;
  }, 0);
  return {
    volumes: plan.volumes.length,
    chapters,
    estimatedChars,
    authorSheets: Math.round((estimatedChars / AUTHOR_SHEET_CHARS) * 10) / 10,
  };
}

export interface SeriesCanonSuggestionItem {
  name: string;
  description: string;
  voice?: string;
  facts?: string[];
}

export interface SeriesCanonSuggestion {
  characters: SeriesCanonSuggestionItem[];
  locations: SeriesCanonSuggestionItem[];
  items: SeriesCanonSuggestionItem[];
}

/** Единый канон серии для модели: имена, описания и голоса без глав. */
export function buildSeriesCanonPrompt(books: Book[]): string {
  const volumeLines = books.map((book, index) => {
    const period = book.seriesPeriod ? ` (${book.seriesPeriod})` : '';
    return `${index + 1}. «${book.title}»${period}: ${book.synopsis || 'без синопсиса'}`;
  });
  const canonLines: string[] = [];
  for (const book of books) {
    for (const character of book.entities.characters) {
      const voice = character.voice?.trim() ? ` — голос: ${character.voice.trim()}` : '';
      canonLines.push(
        `- Персонаж: ${character.fullName || character.name} — ${character.description || 'без описания'}${voice}`
      );
    }
    for (const location of book.entities.locations) {
      canonLines.push(`- Локация: ${location.name} — ${location.description || 'без описания'}`);
    }
    for (const item of book.entities.items) {
      canonLines.push(`- Предмет: ${item.name} — ${item.description || 'без описания'}`);
    }
  }
  return `[КАНОН СЕРИИ]
${volumeLines.join('\n')}

[УЖЕ ИЗВЕСТНО]
${canonLines.length > 0 ? canonLines.join('\n') : 'Канон пока пуст.'}

[ЗАДАЧА]
Собери единый канон серии: персонажи, локации и предметы, которые важны для всех томов. Не выдумывай новых героев без опоры на синопсисы; не переименовывай известных. Для каждого персонажа дай короткое описание (1–2 предложения) и голос: ритм, лексикон, обращения. locations и items — с коротким назначением.

Верни строго один JSON-объект без markdown:
{
  "characters": [{ "name": "…", "description": "…", "voice": "…", "facts": ["…"] }],
  "locations": [{ "name": "…", "description": "…" }],
  "items": [{ "name": "…", "description": "…" }]
}`;
}

function parseSuggestionItem(value: unknown): SeriesCanonSuggestionItem | null {
  const record = asRecord(value);
  if (!record) return null;
  const name = asString(record.name);
  if (!name) return null;
  const description =
    asString(record.description) || asString(record.role) || asString(record.note);
  const voice = asString(record.voice);
  const rawFacts = Array.isArray(record.facts) ? record.facts : [];
  const facts = rawFacts.map(asString).filter(Boolean).slice(0, 12);
  return {
    name,
    description,
    ...(voice ? { voice } : {}),
    ...(facts.length > 0 ? { facts } : {}),
  };
}

/** Разбор ответа «канон серии» из API или внешнего чата. */
export function parseSeriesCanonSuggestion(text: string): SeriesCanonSuggestion | null {
  if (!(text || '').trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObject(text));
  } catch {
    return null;
  }
  const record = asRecord(parsed);
  const source = asRecord(record?.canonEntities) ?? record;
  if (!source) return null;
  const read = (key: string) =>
    (Array.isArray(source[key]) ? source[key] : [])
      .map(parseSuggestionItem)
      .filter((item): item is SeriesCanonSuggestionItem => item !== null)
      .slice(0, 120);
  const characters = read('characters');
  const locations = read('locations');
  const items = read('items');
  if (characters.length + locations.length + items.length === 0) return null;
  return { characters, locations, items };
}
