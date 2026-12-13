import type { AuthorStylePreset, AuthorStyleProfile } from '../../data/schemas';
import type { AuthorStyleSelection, BookStyleConfig } from '../../types/book';
import type { PromptSetId } from '../../agents/prompts/sets/types';
import { promptSetForGenres } from '../../data/genreSets';
import { GENRE_STYLE_PRESET_NAMES, genreStylePresetForSet } from '../../data/genreStylePresets';
import { syntheticProfileFromPreset } from '../../utils/catalogOverlay';

/**
 * Выбор манеры книги: **одна** манера вместо комбинации авторов с весами.
 *
 * Манера — это пресет (`AuthorStylePreset`): жанровый (парный набору промптов),
 * свой из Библиотеки или собранный моделью. Все входы применяют её одним путём:
 * `selectedAuthors` получает ровно один элемент — снимок профиля, поэтому книга
 * не зависит от реестра пресетов и переживает его правку.
 *
 * Старые книги с 2–4 записями читаются как есть; блок промпта берёт первую
 * запись со снимком профиля (`buildStyleInstruction`).
 */

/** Состояние стиля книги — общее для мастера, модалки стиля и Библии. */
export interface MannerValue {
  selectedAuthors: AuthorStyleSelection[];
  selectedGenres: string[];
  customToneInstructions: string;
  userQuotes: Record<string, string>;
}

/** Минимальный снимок «что стоит у книги»: имя, профиль и признак жанровой. */
export interface MannerView {
  name: string;
  profile: AuthorStyleProfile | null;
  /** Манера пришла из жанрового пресета набора промптов. */
  isGenreManner: boolean;
}

/** Создаёт одну запись стиля книги из пресета. */
export function selectionFromPreset(preset: AuthorStylePreset): AuthorStyleSelection {
  const profile = syntheticProfileFromPreset(preset);
  return {
    authorName: profile.name,
    weight: 100,
    ...(preset.genre ? { genres: [preset.genre] } : {}),
    styleProfile: profile,
  };
}

/** Применяет манеру к конфигу стиля книги — единственная форма записи. */
export function applyMannerToStyleConfig(
  styleConfig: BookStyleConfig | undefined,
  preset: AuthorStylePreset
): BookStyleConfig {
  const base: BookStyleConfig = styleConfig ?? {
    selectedGenres: preset.genre ? [preset.genre] : [],
    selectedAuthors: [],
  };
  const selection = selectionFromPreset(preset);
  const quotes = base.userQuotes;

  return {
    ...base,
    selectedAuthors: [selection],
    ...(quotes
      ? {
          userQuotes: Object.fromEntries(
            Object.entries(quotes).filter(([authorName]) => authorName === selection.authorName)
          ),
        }
      : {}),
  };
}

export interface MannerSelection extends MannerValue {
  /** Текущая манера книги (первая запись со снимком профиля). */
  manner: MannerView | null;
  genres: string[];
  tone: string;
  /** Поставить манеру вместо текущей. */
  applyManner: (preset: AuthorStylePreset) => void;
  /** Поставить жанровую манеру, парную текущим жанрам (если она есть). */
  applyGenreManner: (setId?: PromptSetId | null) => void;
  /** Убрать манеру: жанры, тон и правила книги остаются. */
  clearManner: () => void;
  toggleGenre: (genre: string) => void;
  setTone: (value: string) => void;
  setQuote: (name: string, quote: string) => void;
}

interface UseMannerSelectionArgs {
  value: MannerValue;
  /** Правка состояния: частичное обновление (как в мастере и модалке стиля). */
  onChange: (patch: Partial<MannerValue>) => void;
}

/** Манера книги: одна, без весов и синтеза. */
export function useMannerSelection({ value, onChange }: UseMannerSelectionArgs): MannerSelection {
  const { selectedAuthors, selectedGenres, customToneInstructions, userQuotes } = value;

  const current = selectedAuthors.find(author => author.styleProfile);
  const manner: MannerView | null = current
    ? {
        name: current.authorName,
        profile: current.styleProfile ?? null,
        isGenreManner: GENRE_STYLE_PRESET_NAMES.includes(current.authorName),
      }
    : null;

  const applyManner = (preset: AuthorStylePreset) => {
    const selection = selectionFromPreset(preset);
    // Образцы, привязанные к этой же манере, не выбрасываем: ручной путь
    // (`applyMannerToStyleConfig`) их сохраняет, и два пути не должны расходиться.
    onChange({
      selectedAuthors: [selection],
      userQuotes: Object.fromEntries(
        Object.entries(userQuotes).filter(([name]) => name === selection.authorName)
      ),
    });
  };

  const applyGenreManner = (setId?: PromptSetId | null) => {
    const resolved = setId ?? promptSetForGenres(selectedGenres);
    if (!resolved) return;
    const preset = genreStylePresetForSet(resolved);
    if (preset) applyManner(preset);
  };

  const clearManner = () => onChange({ selectedAuthors: [], userQuotes: {} });

  return {
    selectedAuthors,
    selectedGenres,
    customToneInstructions,
    userQuotes,
    manner,
    genres: selectedGenres,
    tone: customToneInstructions,

    applyManner,
    applyGenreManner,
    clearManner,

    toggleGenre: genre => {
      const nextGenres = selectedGenres.includes(genre)
        ? selectedGenres.filter(item => item !== genre)
        : [...selectedGenres, genre];
      const patch: Partial<MannerValue> = { selectedGenres: nextGenres };
      // Пустая манера + выбранный жанр → сразу парный жанровый пресет: новичок
      // не остаётся перед пустым экраном, а «манера жанра» — обычный чип.
      // Ориентир — текущая манера, а не длина списка: старая запись без снимка
      // профиля не должна блокировать парную манеру жанра.
      if (!current) {
        const setId = promptSetForGenres(nextGenres);
        const preset = setId ? genreStylePresetForSet(setId) : undefined;
        if (preset) patch.selectedAuthors = [selectionFromPreset(preset)];
      }
      onChange(patch);
    },

    setTone: tone => onChange({ customToneInstructions: tone }),

    setQuote: (name, quote) => {
      const next = { ...userQuotes };
      if (quote.trim()) next[name] = quote;
      else delete next[name];
      onChange({ userQuotes: next });
    },
  };
}
