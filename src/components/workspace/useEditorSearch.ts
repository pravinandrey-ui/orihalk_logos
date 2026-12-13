import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  excludeStructuralMatches,
  findMatches,
  matchLabel,
  normalizeSearchProbe,
  replaceMatch,
  replaceMatches,
  type TextMatch,
} from '../../utils/textSearch';
import { isGlobalHotkeyBlocked } from '../../utils/globalHotkeys';

/**
 * Состояние поиска и замены в редакторе главы.
 *
 * Логика поиска — чистые функции `utils/textSearch.ts`: здесь только состояние
 * (запрос, активное совпадение, регистр), запись результата в книгу через
 * `onContentChange` и два побочных эффекта, которые иначе оседали бы в
 * `ChapterEditor`: перехват `Cmd/Ctrl+F` и подсветка активного совпадения.
 *
 * `active` хранится как индекс, но наружу отдаётся прижатым к длине списка:
 * после замены или правки текста число совпадений меняется, и «4 из 2» автор
 * видеть не должен.
 *
 * Почему подсветка в WYSIWYG — метода API, а не тег `<mark>`: служебный тег
 * попал бы в обратную сборку разметки и уехал бы в книгу
 * (`utils/editorDom.ts`, `findTextPosition`). Поэтому в режиме разметки
 * подсвечивает сам редактор по диапазонам, а в WYSIWYG совпадение выделяется.
 */
export interface EditorSearchController {
  isOpen: boolean;
  open: () => void;
  close: () => void;
  query: string;
  setQuery: (value: string) => void;
  replacement: string;
  setReplacement: (value: string) => void;
  caseSensitive: boolean;
  setCaseSensitive: (value: boolean) => void;
  /** Совпадения в текущем тексте главы (абсолютные диапазоны). */
  matches: TextMatch[];
  /** Номер активного совпадения (0-based, прижат к диапазону). */
  active: number;
  /** Подпись счётчика: «3 из 12». */
  label: string;
  next: () => void;
  prev: () => void;
  replaceCurrent: () => void;
  replaceAll: () => void;
}

/** Что хуку нужно от WYSIWYG-редактора: только подсветка совпадения. */
interface SearchHighlightApi {
  current: {
    highlightMatch: (probe: string, occurrence?: number, caseSensitive?: boolean) => boolean;
  } | null;
}

export function useEditorSearch(options: {
  content: string;
  onContentChange: (value: string) => void;
  /** Вернуть фокус в текст после закрытия панели. */
  focusEditor: () => void;
  /** Режим редактора: `rich` — WYSIWYG, остальные — режим разметки. */
  mode?: string;
  richApi?: SearchHighlightApi;
}): EditorSearchController {
  const { content, onContentChange, focusEditor, mode, richApi } = options;
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeRaw, setActiveRaw] = useState(0);

  /**
   * Запрос в том виде, в каком он существует в редакторе: в WYSIWYG маркеров
   * разметки в тексте нет, поэтому `**слово**` ищется как `слово` — и счётчик,
   * и подсветка считают один и тот же факт.
   */
  const probe = useMemo(
    () => (mode === 'rich' ? normalizeSearchProbe(query) : query),
    [mode, query]
  );
  const matches = useMemo(() => {
    const found = findMatches(content, probe, { caseSensitive });
    // В WYSIWYG структурные маркеры не видны; совпадение внутри них замена
    // сломала бы разметку (`![[img:…]]`, `[^1]`), поэтому исключаем.
    return mode === 'rich' ? excludeStructuralMatches(content, found) : found;
  }, [content, probe, caseSensitive, mode]);
  const active = matches.length === 0 ? 0 : Math.min(Math.max(activeRaw, 0), matches.length - 1);

  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => {
    setIsOpen(false);
    focusEditor();
  }, [focusEditor]);

  // `Cmd/Ctrl+F` открывает панель в любом из двух редакторов. Перехватываем на
  // уровне окна: фокус может стоять в названии главы, в эпиграфе или в панели.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'f') return;
      if (event.defaultPrevented) return;
      // Поверх диалога панель не открываем: она оказалась бы за ним, забрала бы
      // фокус, а браузерный поиск по тексту модала остался бы недоступен.
      // В диалоге не открываем панель, но и не глушим браузерный поиск по его
      // тексту: preventDefault только для нашего перехвата.
      if (isGlobalHotkeyBlocked(event)) return;
      event.preventDefault();
      open();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // WYSIWYG: активное совпадение подсвечивается выделением по тем же диапазонам.
  // `content` в зависимостях: при вводе текст меняется, и диапазон/вхождение
  // нужно пересчитать, иначе подсветка остаётся на старой позиции.
  useEffect(() => {
    if (mode !== 'rich' || !isOpen || !probe) return;
    richApi?.current?.highlightMatch(probe, active, caseSensitive);
  }, [mode, isOpen, probe, active, caseSensitive, richApi, content]);

  const next = useCallback(() => {
    if (matches.length === 0) return;
    setActiveRaw(current => (Math.min(current, matches.length - 1) + 1) % matches.length);
  }, [matches.length]);

  const prev = useCallback(() => {
    if (matches.length === 0) return;
    setActiveRaw(
      current => (Math.min(current, matches.length - 1) - 1 + matches.length) % matches.length
    );
  }, [matches.length]);

  const replaceCurrent = useCallback(() => {
    const result = replaceMatch(content, matches, active, replacement);
    if (!result.match) return;
    onContentChange(result.text);
    setActiveRaw(active);
  }, [active, content, matches, onContentChange, replacement]);

  const replaceAll = useCallback(() => {
    // Заменяем уже отфильтрованные совпадения: иначе повторный поиск снова
    // захватил бы текст внутри структурных маркеров.
    const result = replaceMatches(content, matches, replacement);
    if (result.count === 0) return;
    onContentChange(result.text);
    setActiveRaw(0);
  }, [content, matches, onContentChange, replacement]);

  return {
    isOpen,
    open,
    close,
    query,
    setQuery: value => {
      setQuery(value);
      setActiveRaw(0);
    },
    replacement,
    setReplacement,
    caseSensitive,
    setCaseSensitive: value => {
      setCaseSensitive(value);
      setActiveRaw(0);
    },
    matches,
    active,
    label: matchLabel(active + 1, matches.length),
    next,
    prev,
    replaceCurrent,
    replaceAll,
  };
}
