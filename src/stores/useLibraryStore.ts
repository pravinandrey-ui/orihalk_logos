import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { zustandStorage } from '../utils/storage/zustandStorage';
import { canonicalizeGenre } from '../data/genreAliases';
import type { AuthorStylePreset } from '../data/schemas';
import { STORAGE_KEYS } from '../utils/storageKeys';
import { LIBRARY_SCHEMA_VERSION, migrateLibrary } from '../utils/storageMigrations';
import {
  EMPTY_OVERLAY,
  GenreDetail,
  LibraryOverlay,
  normalizeOverlay,
  syntheticProfileFromPreset,
} from '../utils/catalogOverlay';
import { POPULAR_GENRES } from '../data/genreCatalogue';

/**
 * Глубина стека отмены оверлея. Ограничен, чтобы не держать в памяти лишнее:
 * достаточно откатить последние правки (в т.ч. случайное удаление своего пресета).
 */
const OVERLAY_HISTORY_LIMIT = 20;

function generateId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).substring(2, 8)}${Date.now().toString(36)}`;
}

/** Пустые метаданные жанра не храним: запись считается «обогащённой» только если есть данные. */
function cleanGenreDetail(detail: GenreDetail): GenreDetail | null {
  const result: GenreDetail = {};
  if (typeof detail.description === 'string' && detail.description.trim()) {
    result.description = detail.description.trim();
  }
  const landmarks = (detail.landmarks ?? []).map(item => item.trim()).filter(Boolean);
  if (landmarks.length > 0) result.landmarks = landmarks;
  if (typeof detail.family === 'string' && detail.family.trim()) {
    result.family = detail.family.trim();
  }
  return Object.keys(result).length > 0 ? result : null;
}

interface LibraryState {
  /** Единственное персистируемое поле: оверлей Библиотеки (жанры и манеры). */
  overlay: LibraryOverlay;
  /**
   * Стек предыдущих состояний оверлея (новое — в начале). Не персистится:
   * это история правок текущей сессии, а не данные пользователя.
   */
  history: LibraryOverlay[];

  /** Откатить последнюю правку оверлея. `false` — откатывать нечего. */
  undo: () => boolean;
  /** Очистить историю правок (например, после импорта оверлея). */
  clearHistory: () => void;
  /**
   * Заменить оверлей целиком: точка входа для массовых операций и импорта
   * оверлея. Идёт через общий `set` — значит, попадает в историю отмены.
   */
  applyOverlay: (overlay: LibraryOverlay) => void;

  /** Добавляет свой жанр (значение нормализуется через GENRE_ALIASES). */
  addCustomGenre: (genre: string) => string | null;
  /** Добавляет свой жанр вместе с метаданными (описание/ориентиры/семейство). */
  addCustomGenreWithDetails: (genre: string, detail?: GenreDetail) => string | null;
  /** Дополняет метаданные жанра (своего или встроенного — обогащение). */
  setGenreDetails: (genre: string, detail: GenreDetail) => void;
  /** Убирает метаданные жанра. */
  removeGenreDetails: (genre: string) => void;
  /** Удаляет свой жанр. */
  removeCustomGenre: (genre: string) => void;
  /** Скрывает/показывает жанр. */
  setGenreHidden: (genre: string, hidden: boolean) => void;
  /** Переключает жанр в «популярной» полке селектора жанров. */
  togglePopularGenre: (genre: string) => void;

  /** Создаёт переиспользуемую манеру (пресет) — единственный носитель стиля. */
  addPreset: (preset: Omit<AuthorStylePreset, 'id'>) => AuthorStylePreset;
  /** Массово добавляет манеры (импорт батчем). */
  addPresets: (presets: Array<Omit<AuthorStylePreset, 'id'>>) => AuthorStylePreset[];
  /** Правит манеру по id. */
  updatePreset: (id: string, preset: Omit<AuthorStylePreset, 'id'>) => void;
  /** Удаляет манеру. */
  removePreset: (id: string) => void;

  /** Полный сброс локального оверлея. */
  resetOverlay: () => void;
}

export const useLibraryStore = create<LibraryState>()(
  persist(
    (rawSet, get) => {
      /**
       * `set` с записью истории: **любое** изменение `overlay` кладёт предыдущее
       * состояние в стек (кроме самой отмены и холостых записей `state === state`).
       * Так «Отменить» не требует править каждый экшен отдельно.
       */
      const set: typeof rawSet = (partial, replace) => {
        rawSet(
          state => {
            const next =
              typeof partial === 'function'
                ? (partial as (s: LibraryState) => Partial<LibraryState>)(state)
                : partial;
            if (!next || !('overlay' in next) || next.overlay === state.overlay) return next;
            return {
              ...next,
              history: [state.overlay, ...state.history].slice(0, OVERLAY_HISTORY_LIMIT),
            };
          },
          replace as never
        );
      };

      return {
        overlay: EMPTY_OVERLAY,
        history: [],

        // Отмена пишет напрямую (`rawSet`): иначе предыдущее состояние снова
        // попало бы в стек и кнопка «Отменить» зациклилась бы.
        undo: () => {
          const [previous, ...rest] = get().history;
          if (!previous) return false;
          rawSet({ overlay: previous, history: rest });
          return true;
        },

        clearHistory: () => rawSet({ history: [] }),

        applyOverlay: overlay => set({ overlay }),

        addCustomGenre: genre => {
          const canonical = canonicalizeGenre(genre);
          if (!canonical) return null;
          set(state => {
            if (
              state.overlay.customGenres.includes(canonical) ||
              state.overlay.hiddenGenres.includes(canonical)
            ) {
              return state;
            }
            return { overlay: { ...state.overlay, customGenres: [...state.overlay.customGenres, canonical] } };
          });
          return canonical;
        },

        addCustomGenreWithDetails: (genre, detail) => {
          const canonical = canonicalizeGenre(genre);
          if (!canonical) return null;
          const cleaned = detail ? cleanGenreDetail(detail) : null;
          set(state => {
            const overlay = { ...state.overlay };
            if (
              !overlay.customGenres.includes(canonical) &&
              !overlay.hiddenGenres.includes(canonical)
            ) {
              overlay.customGenres = [...overlay.customGenres, canonical];
            }
            if (cleaned) {
              const details = overlay.genreDetails ?? {};
              overlay.genreDetails = {
                ...details,
                [canonical]: { ...details[canonical], ...cleaned },
              };
            }
            return { overlay };
          });
          return canonical;
        },

        setGenreDetails: (genre, detail) => {
          const canonical = canonicalizeGenre(genre);
          if (!canonical) return;
          const cleaned = cleanGenreDetail(detail);
          set(state => {
            const next = { ...state.overlay.genreDetails };
            if (cleaned) next[canonical] = { ...next[canonical], ...cleaned };
            else delete next[canonical];
            return { overlay: { ...state.overlay, genreDetails: next } };
          });
        },

        removeGenreDetails: genre => {
          const canonical = canonicalizeGenre(genre) || genre;
          set(state => {
            const details = state.overlay.genreDetails ?? {};
            if (!details[canonical]) return state;
            const next = { ...details };
            delete next[canonical];
            return { overlay: { ...state.overlay, genreDetails: next } };
          });
        },

        removeCustomGenre: genre => {
          set(state => ({
            overlay: {
              ...state.overlay,
              customGenres: state.overlay.customGenres.filter(item => item !== genre),
              hiddenGenres: state.overlay.hiddenGenres.filter(item => item !== genre),
              genreDetails: Object.fromEntries(
                Object.entries(state.overlay.genreDetails ?? {}).filter(([key]) => key !== genre)
              ),
              popularGenres: state.overlay.popularGenres?.filter(item => item !== genre) ?? null,
            },
          }));
        },

        setGenreHidden: (genre, hidden) => {
          set(state => {
            const current = new Set(state.overlay.hiddenGenres);
            if (hidden) current.add(genre);
            else current.delete(genre);
            return { overlay: { ...state.overlay, hiddenGenres: Array.from(current) } };
          });
        },

        togglePopularGenre: genre => {
          set(state => {
            const current = state.overlay.popularGenres ?? POPULAR_GENRES;
            const next = current.includes(genre)
              ? current.filter(item => item !== genre)
              : [...current, genre];
            return { overlay: { ...state.overlay, popularGenres: next } };
          });
        },

        addPreset: preset => {
          const created: AuthorStylePreset = { ...preset, id: generateId('preset') };
          set(state => ({
            overlay: { ...state.overlay, stylePresets: [...state.overlay.stylePresets, created] },
          }));
          return created;
        },

        addPresets: presets => {
          const created: AuthorStylePreset[] = presets.map(preset => ({
            ...preset,
            id: generateId('preset'),
          }));
          set(state => ({
            overlay: { ...state.overlay, stylePresets: [...state.overlay.stylePresets, ...created] },
          }));
          return created;
        },

        updatePreset: (id, preset) => {
          set(state => ({
            overlay: {
              ...state.overlay,
              stylePresets: state.overlay.stylePresets.map(item =>
                item.id === id ? { ...item, ...preset } : item
              ),
            },
          }));
        },

        removePreset: id => {
          set(state => ({
            overlay: {
              ...state.overlay,
              stylePresets: state.overlay.stylePresets.filter(item => item.id !== id),
            },
          }));
        },

        resetOverlay: () => set({ overlay: EMPTY_OVERLAY }),
      };
    },
    {
      name: STORAGE_KEYS.library,
      // Оверлей ходит через общий слой хранения (IndexedDB + in-memory кэш).
      storage: createJSONStorage(() => zustandStorage),
      partialize: state => ({ overlay: state.overlay }),
      version: LIBRARY_SCHEMA_VERSION,
      migrate: (persisted, version) => migrateLibrary(persisted, version) as { overlay: LibraryOverlay },
      // Гидратация нормализует оверлей: `migrate` пропускается для записей без
      // версии или с текущей версией, поэтому «сырые» данные (например, без
      // `genreDetails`) достраиваются здесь, а не падают при чтении.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as { overlay?: Partial<LibraryOverlay> };
        return { ...current, overlay: normalizeOverlay(saved.overlay) };
      },
    }
  )
);

/** Оверлей для не-React кода (миграции книг, разовая подгрузка справочника). */
export function getLibraryOverlay(): LibraryOverlay {
  return useLibraryStore.getState().overlay;
}

/** Синтетический профиль манеры (единая точка для UI и промпта). */
export { syntheticProfileFromPreset };
