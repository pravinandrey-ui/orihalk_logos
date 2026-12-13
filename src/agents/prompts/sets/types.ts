/**
 * Идентификаторы наборов промптов.
 *
 * Набор — это полноценный комплект конфигов агентов в своём хранилище, а не
 * «дельта» поверх базового (см. `docs/prompts/registry.md`). Поэтому правка
 * базового промпта не меняет сборник, а правка набора сборника не меняет книгу.
 *
 * Наборов три породы:
 *  - `base` — книга и рассказ, универсальные тексты (ядро);
 *  - `collection` — сборник рассказов: своя дисциплина рассказов;
 *  - жанровые (`GENRE_SET_IDS`) — тексты писателя, контролёра канона и критика,
 *    настроенные под жанр. Жанровый набор выбирается по жанру книги как
 *    умолчание и переопределяется вручную.
 *
 * Файл намеренно без импортов: его читают и профиль типа произведения, и
 * реестр наборов, и сторы — циклов быть не должно.
 */

/**
 * Жанровые наборы промптов (18). Порядок — порядок приоритета в реестре жанров:
 * когда книга подходит сразу к нескольким наборам, побеждает объявленный раньше.
 */
export const GENRE_SET_IDS = [
  'darkFantasy',
  'epicFantasy',
  'urbanFantasy',
  'hardSciFi',
  'spaceOpera',
  'cyberpunk',
  'hopepunk',
  'postApocalypse',
  'litRPG',
  'military',
  'detective',
  'thriller',
  'horror',
  'romance',
  'historical',
  'easternFantasy',
  'ya',
  'children',
] as const;

export type GenrePromptSetId = (typeof GENRE_SET_IDS)[number];

/** Набор промптов: базовый, сборника или жанровый. */
export type PromptSetId = 'base' | 'collection' | GenrePromptSetId;

/** Все наборы: сначала типы произведения, затем жанровые. */
export const PROMPT_SET_IDS: PromptSetId[] = ['base', 'collection', ...GENRE_SET_IDS];

/** Порода набора — для группировки в селекторе «Агентов». */
type PromptSetGroup = 'type' | 'genre';

export const PROMPT_SET_GROUPS: Record<PromptSetId, PromptSetGroup> = {
  base: 'type',
  collection: 'type',
  darkFantasy: 'genre',
  epicFantasy: 'genre',
  urbanFantasy: 'genre',
  hardSciFi: 'genre',
  spaceOpera: 'genre',
  cyberpunk: 'genre',
  postApocalypse: 'genre',
  litRPG: 'genre',
  detective: 'genre',
  thriller: 'genre',
  horror: 'genre',
  romance: 'genre',
  historical: 'genre',
  easternFantasy: 'genre',
  ya: 'genre',
  children: 'genre',
  military: 'genre',
  hopepunk: 'genre',
};

/** Подписи набора в «Агентах» и реестре промптов. */
export const PROMPT_SET_LABELS: Record<PromptSetId, string> = {
  base: 'Базовый (универсальный)',
  collection: 'Сборник',
  darkFantasy: 'Тёмное фэнтези и гримдарк',
  epicFantasy: 'Эпическое фэнтези',
  urbanFantasy: 'Городское фэнтези',
  hardSciFi: 'Твёрдая научная фантастика',
  spaceOpera: 'Космоопера и хроноопера',
  cyberpunk: 'Киберпанк и стимпанк',
  postApocalypse: 'Постапокалипсис и антиутопия',
  litRPG: 'ЛитРПГ и боевое фэнтези',
  detective: 'Детектив и процедурал',
  thriller: 'Триллер и нуар',
  horror: 'Хоррор и мистика',
  romance: 'Любовный роман и ромэнтези',
  historical: 'Историческое и славянское фэнтези',
  easternFantasy: 'Сянься и восточное фэнтези',
  ya: 'Янг-эдалт',
  children: 'Детская литература',
  military: 'Военный роман и боевая фантастика',
  hopepunk: 'Утопия, хоуппанк и солярпанк',
};

/** `true`, если id — жанровый набор. */
export function isGenrePromptSetId(value: unknown): value is GenrePromptSetId {
  return typeof value === 'string' && (GENRE_SET_IDS as readonly string[]).includes(value);
}

/** `true`, если id — известный набор любого типа. */
export function isPromptSetId(value: unknown): value is PromptSetId {
  return typeof value === 'string' && (PROMPT_SET_IDS as string[]).includes(value);
}

/**
 * Терпимое чтение набора: неизвестное значение — базовый набор.
 *
 * Именно поэтому книга с удалённым жанровым набором продолжает открываться: она
 * работает на базовых текстах, а сохранённые данные не теряются.
 */
export function normalizePromptSetId(value: unknown): PromptSetId {
  return isPromptSetId(value) ? value : 'base';
}
