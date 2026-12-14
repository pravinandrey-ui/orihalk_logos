/**
 * Обложка книги и вложения (иллюстрации, сами обложки).
 *
 * Обложка в книге — это **шапка**: id вложения и строки текста. Байты картинки
 * живут отдельным ленивым store (`utils/storage/assetStore.ts`), потому что шапка
 * книги пишется на каждое сохранение текста — сотни килобайт base64 в ней были бы
 * наказанием за каждую правку абзаца.
 *
 * Приложение картинки **не генерирует**: промпт-агент готовит заказ внешнему
 * генератору изображений, а результат автор загружает сюда.
 */

type CoverTextPosition = 'bottom' | 'top';
type CoverTextAlign = 'center' | 'left';
type CoverInk = 'light' | 'dark';
/** Откуда взялся текущий промпт: ответ агента, ручная правка или шаблон. */
export type CoverPromptSource = 'ai' | 'manual' | 'template';

export interface BookCover {
  /** Изображение в `assets` (kind: 'cover'). */
  assetId?: string;
  /** Текст на обложке: по умолчанию — название книги. */
  title?: string;
  author?: string;
  /** Строка-крючок под названием. */
  tagline?: string;
  showText: boolean;
  position: CoverTextPosition;
  align: CoverTextAlign;
  ink: CoverInk;
  /** Затемнение под текстом — читаемость на светлой картинке. */
  scrim: boolean;
  prompt?: string;
  negativePrompt?: string;
  promptSource?: CoverPromptSource;
  /** Заметка агента: почему кадр выбран и чего избегать. */
  styleNotes?: string;
  updatedAt: number;
}

export type BookAssetKind = 'cover' | 'cover-thumb' | 'illustration' | 'entity-image';

export interface BookAsset {
  id: string;
  bookId: string;
  kind: BookAssetKind;
  /** `image/jpeg` или `image/png`. */
  mime: string;
  name?: string;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: number;
  /** base64 без префикса `data:`. */
  data: string;
}

/** Частичная обложка из ответа агента: текст без оформления. */
export interface CoverPromptSuggestion {
  imagePrompt: string;
  negativePrompt: string;
  title: string;
  author: string;
  tagline: string;
  styleNotes: string;
}

/** Обложка по умолчанию: текст включён, снизу, светлый на скриме. */
export function defaultCover(title?: string): BookCover {
  return {
    title: title ?? '',
    author: '',
    tagline: '',
    showText: true,
    position: 'bottom',
    align: 'center',
    ink: 'light',
    scrim: true,
    updatedAt: Date.now(),
  };
}

const POSITIONS: CoverTextPosition[] = ['bottom', 'top'];
const ALIGNS: CoverTextAlign[] = ['center', 'left'];
const INKS: CoverInk[] = ['light', 'dark'];
const SOURCES: CoverPromptSource[] = ['ai', 'manual', 'template'];

function pickString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function pickEnum<T extends string>(value: unknown, allowed: T[], fallback: T): T {
  return typeof value === 'string' && (allowed as string[]).includes(value) ? (value as T) : fallback;
}

/**
 * Терпимое чтение обложки из сохранённой книги: неизвестные значения падают на
 * дефолт, а не ломают открытие книги. Поля нет — обложки нет (`undefined`).
 */
export function normalizeCover(raw: unknown): BookCover | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Record<string, unknown>;
  const cover: BookCover = {
    showText: typeof value.showText === 'boolean' ? value.showText : true,
    position: pickEnum(value.position, POSITIONS, 'bottom'),
    align: pickEnum(value.align, ALIGNS, 'center'),
    ink: pickEnum(value.ink, INKS, 'light'),
    scrim: typeof value.scrim === 'boolean' ? value.scrim : true,
    updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : Date.now(),
  };
  const assetId = pickString(value.assetId);
  if (assetId) cover.assetId = assetId;
  const title = pickString(value.title);
  if (title) cover.title = title;
  const author = pickString(value.author);
  if (author) cover.author = author;
  const tagline = pickString(value.tagline);
  if (tagline) cover.tagline = tagline;
  const prompt = pickString(value.prompt);
  if (prompt) cover.prompt = prompt;
  const negativePrompt = pickString(value.negativePrompt);
  if (negativePrompt) cover.negativePrompt = negativePrompt;
  const styleNotes = pickString(value.styleNotes);
  if (styleNotes) cover.styleNotes = styleNotes;
  const promptSource = pickString(value.promptSource);
  if (promptSource && (SOURCES as string[]).includes(promptSource)) {
    cover.promptSource = promptSource as CoverPromptSource;
  }
  return cover;
}

/** `data:`-URI картинки вложения — для превью, редактора и экспорта. */
export function assetDataUri(asset: Pick<BookAsset, 'mime' | 'data'>): string {
  return `data:${asset.mime};base64,${asset.data}`;
}
