/**
 * Регистрация жанра и манеры загруженной книги в Библиотеке.
 *
 * Импорт раньше заканчивался книгой: жанр и манера оставались внутри неё, а
 * справочник Библиотеки не знал ни того ни другого. Регистрация отвечает на
 * вопрос «продолжение этой книги — в том же жанре и той же манере?» и при этом
 * остаётся **отменяемой**: шаг «Готово» показывает тумблер, выключение снимает
 * ровно то, что было добавлено.
 *
 * Два правила, без которых регистрация стала бы порчей справочника:
 *  - **канонический жанр не становится «Своим».** `canonicalizeGenre` неизвестное
 *    возвращает как есть, поэтому в `customGenres` попадает только то, чего нет
 *    в справочнике: иначе встроенный жанр стал бы своей записью, и его можно
 *    было бы удалить;
 *  - **повторный импорт не плодит записи.** Жанр идемпотентен по имени, пресет —
 *    по имени `Манера: <название книги>`; уже существующие пропускаются.
 *
 * План, факт и применение разделены: `planImportLibrary` и
 * `findImportLibraryRecords` — чистые функции (их покрывает unit-тест без стора),
 * `applyImportLibraryEntry` / `removeImportLibraryRecords` /
 * `removeImportLibraryEntry` пишут через `useLibraryStore` — единственный путь
 * записи Библиотеки.
 */
import type { StyleOperators } from '../../data/schemas';
import { canonicalizeGenre } from '../../data/genreAliases';
import { useLibraryStore } from '../../stores/useLibraryStore';
import type { Book } from '../../types/book';
import { IMPORTED_STYLE_NAME } from './styleHints';
import type { LibraryOverlay } from '../catalogOverlay';

/** Префикс имени пресета: видно, откуда запись, без открытия панели. */
const IMPORT_PRESET_PREFIX = 'Манера: ';

/** Данные книги, которые нужны регистрации (структурно, без всего `Book`). */
interface ImportLibrarySource {
  title: string;
  genre: string;
  /** Операторы манеры; `null` — манера не определялась (канал без ИИ). */
  style: StyleOperators | null;
}

/** Повторяемость записи не несёт: `create` — добавлять ли в оверлей. */
interface ImportLibraryGenrePlan {
  name: string;
  create: boolean;
}

interface ImportLibraryPresetPlan {
  name: string;
  /** Подсказка-жанр пресета: та же, что у книги. */
  genre?: string;
  style: StyleOperators;
}

export interface ImportLibraryPlan {
  genre: ImportLibraryGenrePlan | null;
  preset: ImportLibraryPresetPlan | null;
}

/**
 * Что из этого импорта **уже лежит** в Библиотеке.
 *
 * Отвечает на вопрос «что можно снять», а не «что мы добавили»: провенанса у
 * оверлея нет (он хранит имя, а не историю), поэтому факт записи — единственное
 * честное основание и для кнопки, и для её действия. Канонический жанр в
 * `customGenres` не попадает никогда, поэтому в записях его не бывает.
 */
interface ImportLibraryRecords {
  genre: { name: string } | null;
  preset: { id: string; name: string } | null;
}

/** Имя пресета манеры по названию книги. */
export function importPresetName(title: string): string {
  const clean = title.trim();
  return `${IMPORT_PRESET_PREFIX}${clean || 'Загруженная книга'}`;
}

/**
 * Переименовать запись Библиотеки вслед за книгой. `true` — запись переименована.
 *
 * Три отказа, и все три осознанные:
 *  - **точное совпадение** `Манера: <старое название>`: похожая запись — чужая;
 *  - **свободное новое имя**: две записи с одним именем сделали бы ссылку из
 *    книги неоднозначной, а связь «книга → манера» держится на имени;
 *  - **записи нет** — писать нечего (книга не импортировалась этим путём или
 *    пресет уже удалён).
 */
export function renameImportPreset(oldTitle: string, newTitle: string): boolean {
  const from = importPresetName(oldTitle);
  const to = importPresetName(newTitle);
  if (from === to) return false;

  const store = useLibraryStore.getState();
  const preset = store.overlay.stylePresets.find(item => item.name === from);
  if (!preset) return false;
  if (store.overlay.stylePresets.some(item => item.name === to && item.id !== preset.id)) {
    return false;
  }

  store.updatePreset(preset.id, { ...preset, name: to });
  return true;
}

/** «Что из импорта уже в Библиотеке» — чистая функция по оверлею. */
export function findImportLibraryRecords(
  source: ImportLibrarySource,
  overlay: LibraryOverlay
): ImportLibraryRecords {
  const genreName = canonicalizeGenre(source.genre, { silent: true });
  const presetName = importPresetName(source.title);
  const preset = overlay.stylePresets.find(item => item.name === presetName);

  return {
    genre: genreName && overlay.customGenres.includes(genreName) ? { name: genreName } : null,
    preset: preset ? { id: preset.id, name: preset.name } : null,
  };
}

/** Снять записи импорта: жанр по имени, пресет по id. Канонический жанр не трогаем. */
export function removeImportLibraryRecords(records: ImportLibraryRecords): void {
  const store = useLibraryStore.getState();
  if (records.genre) store.removeCustomGenre(records.genre.name);
  if (records.preset) store.removePreset(records.preset.id);
}

/**
 * Что регистрация добавит. Чистая: оверлей и признак «жанр известен
 * справочнику» приходят аргументами, поэтому решение проверяется без стора.
 */
export function planImportLibrary(
  source: ImportLibrarySource,
  overlay: LibraryOverlay,
  isKnownGenre: (genre: string) => boolean
): ImportLibraryPlan {
  const genreName = canonicalizeGenre(source.genre, { silent: true });
  const genre: ImportLibraryGenrePlan | null = genreName
    ? {
        name: genreName,
        // Свой жанр уже есть — второй записи не нужно; канонический не трогаем.
        create: !isKnownGenre(genreName) && !overlay.customGenres.includes(genreName),
      }
    : null;

  const preset: ImportLibraryPresetPlan | null = source.style
    ? {
        name: importPresetName(source.title),
        ...(genreName ? { genre: genreName } : {}),
        style: source.style,
      }
    : null;

  return { genre, preset };
}

/** Применить план. Идемпотентно: существующие по имени записи пропускаются. */
export function applyImportLibraryEntry(plan: ImportLibraryPlan): void {
  const store = useLibraryStore.getState();

  if (plan.genre?.create) {
    // Жанр без метаданных: описание добавляется отдельно кнопкой «Обогатить».
    store.addCustomGenreWithDetails(plan.genre.name);
  }

  if (plan.preset) {
    const live = useLibraryStore.getState().overlay.stylePresets;
    if (!live.some(preset => preset.name === plan.preset!.name)) {
      store.addPresets([
        {
          name: plan.preset.name,
          ...(plan.preset.genre ? { genre: plan.preset.genre } : {}),
          style: plan.preset.style,
        },
      ]);
    }
  }
}

/**
 * Снять регистрацию по плану: возвращает Библиотеку к состоянию до неё.
 *
 * Снятие по плану — это снятие **по его факту**: `create: false` значит «записи
 * нет, и её не было», поэтому и удалять нечего; канонический жанр остаётся, чужая
 * одноимённая запись — тоже. Обе операции живут в `removeImportLibraryRecords`,
 * чтобы у снятия был один путь, а не два похожих.
 */
export function removeImportLibraryEntry(plan: ImportLibraryPlan): void {
  const preset = plan.preset
    ? useLibraryStore
        .getState()
        .overlay.stylePresets.find(item => item.name === plan.preset!.name)
    : undefined;

  removeImportLibraryRecords({
    genre: plan.genre?.create ? { name: plan.genre.name } : null,
    preset: preset ? { id: preset.id, name: preset.name } : null,
  });
}

/**
 * Данные книги для регистрации: жанр книги и снимок манеры.
 *
 * Манера берётся из `styleConfig` по имени синтетического профиля импорта:
 * правила и «избегать» — не манера, пресет несёт операторы, как и жанровый
 * шаблон Библиотеки.
 */
export function importLibrarySource(book: Book): ImportLibrarySource {
  const selected = book.styleConfig?.selectedAuthors.find(
    author => author.authorName === IMPORTED_STYLE_NAME
  );
  return {
    title: book.title,
    genre: book.genre ?? '',
    style: selected?.styleProfile?.style ?? null,
  };
}
