import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  AGENTS_BACKUP_FORMAT,
  AGENTS_BACKUP_VERSION,
  BOOK_BACKUP_FORMAT,
  BOOK_BACKUP_VERSION,
  BOOKS_BACKUP_FORMAT,
  BOOKS_BACKUP_VERSION,
  WORKSPACE_BACKUP_FORMAT,
  WORKSPACE_BACKUP_VERSION,
  LEGACY_AGENTS_BACKUP_FORMAT,
  LEGACY_BOOKS_BACKUP_FORMAT,
  LEGACY_BOOK_BACKUP_FORMAT,
  LEGACY_LIBRARY_OVERLAY_FORMAT,
  LEGACY_WORKSPACE_BACKUP_FORMAT,
  detectImport,
  exportAgentsBackupJson,
  exportBookBackupJson,
  exportBooksJson,
  exportWorkspaceJson,
  findBooksImportCollisions,
  importAgentsJson,
  importBookJson,
  importBooksJson,
  importWorkspaceJson,
  readAgentsBackup,
  readBookBackup,
  readBooksBackup,
} from '../workspaceTransfer';
import { getBookById, getBookList, saveBookToStorage } from '../storage';
import {
  normalizeExternalPromptTemplates,
  useSettingsStore,
} from '../../stores/useSettingsStore';
import { useThemeStore } from '../../stores/useThemeStore';
import { useApiStatsStore, type ApiCallRecord } from '../../stores/useApiStatsStore';
import { getString } from '../localStore';
import { STORAGE_KEYS } from '../storageKeys';
import { DEFAULT_EXTERNAL_PROMPT_TEMPLATE } from '../externalPrompt';
import { DEFAULT_PIPELINE_ID } from '../../types/pipeline';
import type { Book } from '../../types/book';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeBook, makeChapter } from '../../test/factories';
import { AGENTS, BOOK, agentsEnvelope } from '../../test/factories/backup';
import { importLibraryOverlayJson } from '../libraryOverlayTransfer';
import { LIBRARY_OVERLAY_FORMAT } from '../backupFormats';
import { useLibraryStore } from '../../stores/useLibraryStore';
import { useBookStore } from '../../stores/useBookStore';

beforeEach(() => {
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('book backup: конверт format/version/exportedAt', () => {
  it('оборачивает книгу в версионированный конверт', () => {
    const parsed = JSON.parse(exportBookBackupJson(BOOK)) as Record<string, unknown>;

    expect(parsed.format).toBe(BOOK_BACKUP_FORMAT);
    expect(parsed.version).toBe(BOOK_BACKUP_VERSION);
    expect(typeof parsed.exportedAt).toBe('number');
    expect((parsed.book as Book).id).toBe(BOOK.id);
    expect((parsed.book as Book).chapters).toHaveLength(1);
  });

  it('compact не добавляет переводы строк, но остаётся тем же конвертом', () => {
    const compact = exportBookBackupJson(BOOK, { compact: true });
    expect(compact).not.toContain('\n');
    expect(JSON.parse(compact).book.id).toBe(BOOK.id);
  });

  it('detectImport распознаёт конверт и показывает версию', () => {
    const detection = detectImport(exportBookBackupJson(BOOK));

    expect(detection.kind).toBe('book');
    expect(detection.summary).toContain('Тестовая книга');
    expect(detection.summary).toContain(`${BOOK_BACKUP_FORMAT} v${BOOK_BACKUP_VERSION}`);
  });

  it('detectImport по-прежнему понимает «сырой» JSON книги', () => {
    const detection = detectImport(JSON.stringify(BOOK));

    expect(detection.kind).toBe('book');
    expect(detection.summary).toContain('Тестовая книга');
    expect(detection.summary).not.toContain(BOOK_BACKUP_FORMAT);
  });

  it('readBookBackup читает и конверт, и сырой вид, и отвергает чужой JSON', () => {
    expect(readBookBackup(JSON.parse(exportBookBackupJson(BOOK)))?.id).toBe(BOOK.id);
    expect(readBookBackup(BOOK)?.id).toBe(BOOK.id);
    expect(readBookBackup({ foo: 1 })).toBeNull();
    // Конверт с чужой полезной нагрузкой книгой не считается.
    expect(readBookBackup({ format: BOOK_BACKUP_FORMAT, version: 1, book: { id: 'x' } })).toBeNull();
  });

  it('отвергает конверт книги из будущей или нулевой версии', () => {
    const envelope = JSON.parse(exportBookBackupJson(BOOK)) as Record<string, unknown>;
    expect(readBookBackup({ ...envelope, version: BOOK_BACKUP_VERSION + 1 })).toBeNull();
    expect(readBookBackup({ ...envelope, version: 0 })).toBeNull();
    expect(readBookBackup({ ...envelope, version: 1.5 })).toBeNull();
    expect(readBookBackup({ ...envelope, version: BOOK_BACKUP_VERSION })).not.toBeNull();
  });

  it('импортирует книгу и из конверта, и из сырого JSON прошлых версий', () => {
    expect(importBookJson(exportBookBackupJson(BOOK)).success).toBe(true);
    expect(getBookById(BOOK.id)?.title).toBe('Тестовая книга');

    // Сырой JSON того же id снова импортируется как копия — ошибки нет.
    expect(importBookJson(JSON.stringify(BOOK)).success).toBe(true);
  });

  it('возвращает понятные ошибки для чужого и битого JSON', () => {
    expect(importBookJson('{"foo":1}')).toEqual({
      success: false,
      error: 'Файл не похож на резервную копию книги',
    });
    expect(importBookJson('{broken').success).toBe(false);
  });
});

describe('agents backup: конверт и совместимость', () => {
  it('exportAgentsBackupJson кладёт конфиги агентов в конверт', () => {
    const parsed = JSON.parse(exportAgentsBackupJson()) as Record<string, unknown>;

    expect(parsed.format).toBe(AGENTS_BACKUP_FORMAT);
    expect(parsed.version).toBe(AGENTS_BACKUP_VERSION);
    expect(typeof parsed.exportedAt).toBe('number');
    expect(parsed.agents).toBeTypeOf('object');
  });

  it('detectImport распознаёт и конверт, и сырой JSON агентов', () => {
    expect(detectImport(agentsEnvelope()).kind).toBe('agents');
    expect(detectImport(agentsEnvelope()).summary).toContain(
      `${AGENTS_BACKUP_FORMAT} v${AGENTS_BACKUP_VERSION}`
    );

    const raw = detectImport(JSON.stringify(AGENTS));
    expect(raw.kind).toBe('agents');
    expect(raw.summary).not.toContain(AGENTS_BACKUP_FORMAT);
  });

  it('импортирует промпты агентов из конверта и из сырого JSON', () => {
    expect(importAgentsJson(agentsEnvelope()).success).toBe(true);
    expect(importAgentsJson(JSON.stringify(AGENTS)).success).toBe(true);
    expect(importAgentsJson('{"nope":1}')).toEqual({
      success: false,
      error: 'Файл не похож на промпты агентов',
    });
  });

  it('readAgentsBackup достаёт агентов и отвергает посторонний объект', () => {
    // Плоский конверт читается как набор `base` — форма ответа поэтому union;
    // в тесте интересует сам факт разбора и текст агента.
    const fromEnvelope = readAgentsBackup(JSON.parse(agentsEnvelope())) as Record<
      string,
      { systemPrompt: string }
    >;
    const fromRaw = readAgentsBackup(AGENTS) as Record<string, { systemPrompt: string }>;

    expect(readAgentsBackup({ foo: 1 })).toBeNull();
    expect(fromEnvelope.writer.systemPrompt).toBe('Ты писатель.');
    expect(fromRaw.writer.systemPrompt).toBe('Ты писатель.');
  });
});

describe('шаблоны «Промпт-мастерской» в бэкапах', () => {
  // Шаблоны — часть общих настроек стора, поэтому после каждого теста
  // возвращаем их к дефолтам, чтобы не влиять на соседние проверки.
  afterEach(() => {
    useSettingsStore.setState({
      externalPromptTemplate: normalizeExternalPromptTemplates(undefined),
      briefPromptTemplate: null,
      stylePromptTemplate: null,
    });
  });

  it('выгружает обёртку, промпт идей и промпт стиля в конверт агентов и полный бэкап', async () => {
    const store = useSettingsStore.getState();
    store.setExternalPromptGlobal('ОБЁРТКА {{system}} {{user}}');
    store.setBriefPromptTemplate('ИДЕИ {{title}}');
    store.setStylePromptTemplate('СТИЛЬ {{name}}');

    const agents = JSON.parse(exportAgentsBackupJson()) as {
      externalPromptTemplate: { global: string };
      briefPromptTemplate: string | null;
      stylePromptTemplate: string | null;
    };
    expect(agents.externalPromptTemplate.global).toBe('ОБЁРТКА {{system}} {{user}}');
    expect(agents.briefPromptTemplate).toBe('ИДЕИ {{title}}');
    expect(agents.stylePromptTemplate).toBe('СТИЛЬ {{name}}');

    const workspace = JSON.parse(await exportWorkspaceJson()) as {
      briefPromptTemplate: string | null;
      stylePromptTemplate: string | null;
    };
    expect(workspace.briefPromptTemplate).toBe('ИДЕИ {{title}}');
    expect(workspace.stylePromptTemplate).toBe('СТИЛЬ {{name}}');
  });

  it('манифест бэкапа честно называет книги, главы и выключенные истории', async () => {
    saveBookToStorage(makeBook({ chapters: [makeChapter({ number: 1 }), makeChapter({ number: 2 })] }));
    const full = JSON.parse(await exportWorkspaceJson()) as {
      manifest: { books: number; chapters: number; assets: number; omitted: string[] };
    };
    expect(full.manifest.books).toBe(1);
    expect(full.manifest.chapters).toBe(2);
    expect(full.manifest.assets).toBe(0);
    expect(full.manifest.omitted).toEqual([]);

    const short = JSON.parse(
      await exportWorkspaceJson({ histories: false })
    ) as { manifest: { omitted: string[] } };
    expect(short.manifest.omitted).toEqual(['истории версий']);
  });

  it('манифест перечисляет нечитаемые книги, а не выдаёт неполный бэкап за полный', async () => {
    saveBookToStorage(BOOK);
    const index = JSON.parse(localStorage.getItem(STORAGE_KEYS.booksIndex) ?? '[]') as unknown[];
    index.push({
      id: 'ghost-book',
      title: 'Пропавшая книга',
      chapterCount: 1,
      totalWords: 0,
      createdAt: 0,
      updatedAt: 0,
      hasSummaries: false,
    });
    localStorage.setItem(STORAGE_KEYS.booksIndex, JSON.stringify(index));

    const parsed = JSON.parse(await exportWorkspaceJson()) as {
      books: Book[];
      manifest: { omitted: string[]; missingBooks?: Array<{ id: string; title: string }> };
    };

    expect(parsed.books.map(book => book.id)).toEqual([BOOK.id]);
    expect(parsed.manifest.missingBooks).toEqual([{ id: 'ghost-book', title: 'Пропавшая книга' }]);
    expect(parsed.manifest.omitted.join(' ')).toContain('нечитаемые книги: 1');
  });

  it('манифест называет недоступные вложения', async () => {
    saveBookToStorage(
      makeBook({
        chapters: [
          makeChapter({ number: 1, content: 'Текст.\n![[img:missing-asset|Маяк]]' }),
        ],
      })
    );
    const parsed = JSON.parse(await exportWorkspaceJson()) as {
      manifest: { omitted: string[] };
    };
    expect(parsed.manifest.omitted.join(' ')).toContain('недоступные вложения: 1');
  });

  it('старый конверт без шаблонов не трогает настройки мастерской', () => {
    useSettingsStore.getState().setBriefPromptTemplate('СОХРАНЕНО {{title}}');

    expect(importAgentsJson(agentsEnvelope()).success).toBe(true);

    const store = useSettingsStore.getState();
    expect(store.briefPromptTemplate).toBe('СОХРАНЕНО {{title}}');
    expect(store.externalPromptTemplate.global).toBe(DEFAULT_EXTERNAL_PROMPT_TEMPLATE);
  });

  it('импортирует и применяет шаблоны мастерской из конверта агентов', () => {
    const envelope = JSON.stringify({
      format: AGENTS_BACKUP_FORMAT,
      version: AGENTS_BACKUP_VERSION,
      exportedAt: 1,
      agents: AGENTS,
      externalPromptTemplate: {
        global: 'ОБЁРТКА {{user}}',
        perChat: { deepseek: 'ЧАТ {{user}}' },
        perAgent: { entityExtractor: 'АГЕНТ {{user}}' },
      },
      briefPromptTemplate: 'ИДЕИ {{title}}',
      stylePromptTemplate: 'СТИЛЬ {{name}}',
    });

    expect(importAgentsJson(envelope).success).toBe(true);

    const store = useSettingsStore.getState();
    expect(store.briefPromptTemplate).toBe('ИДЕИ {{title}}');
    expect(store.stylePromptTemplate).toBe('СТИЛЬ {{name}}');
    expect(store.externalPromptTemplate.global).toBe('ОБЁРТКА {{user}}');
    // Разрешение сохраняет приоритет per-agent → per-chat → global.
    expect(store.getExternalPromptTemplate('deepseek', 'entityExtractor')).toBe('АГЕНТ {{user}}');
    expect(store.getExternalPromptTemplate('kimi', 'writer')).toBe('ОБЁРТКА {{user}}');
  });

  it('импортирует шаблоны мастерской и из полного бэкапа рабочего пространства', () => {
    const envelope = JSON.stringify({
      format: WORKSPACE_BACKUP_FORMAT,
      version: WORKSPACE_BACKUP_VERSION,
      exportedAt: 1,
      books: [],
      agents: AGENTS,
      pipelines: { pipelines: [], activePresetId: DEFAULT_PIPELINE_ID },
      library: {},
      stats: {},
      briefPromptTemplate: 'ИДЕИ ИЗ БЭКАПА {{title}}',
      stylePromptTemplate: 'СТИЛЬ ИЗ БЭКАПА {{name}}',
    });

    expect(importWorkspaceJson(envelope).success).toBe(true);

    const store = useSettingsStore.getState();
    expect(store.briefPromptTemplate).toBe('ИДЕИ ИЗ БЭКАПА {{title}}');
    expect(store.stylePromptTemplate).toBe('СТИЛЬ ИЗ БЭКАПА {{name}}');
  });
});

describe('набор книг: конверт books', () => {
  const BOOK2 = makeBook({ ...BOOK, id: 'book-2', title: 'Вторая книга' });

  it('exportBooksJson собирает единый конверт', () => {
    const parsed = JSON.parse(exportBooksJson([BOOK, BOOK2])) as Record<string, unknown>;
    expect(parsed.format).toBe(BOOKS_BACKUP_FORMAT);
    expect(parsed.version).toBe(BOOKS_BACKUP_VERSION);
    expect(parsed.books).toHaveLength(2);
  });

  it('detectImport распознаёт набор книг и показывает формат', () => {
    const detection = detectImport(exportBooksJson([BOOK, BOOK2]));
    expect(detection.kind).toBe('books');
    expect(detection.summary).toContain('2');
    expect(detection.summary).toContain(`${BOOKS_BACKUP_FORMAT} v${BOOKS_BACKUP_VERSION}`);
  });

  it('readBooksBackup достаёт книги и отвергает чужой JSON', () => {
    expect(readBooksBackup(JSON.parse(exportBooksJson([BOOK, BOOK2])))).toHaveLength(2);
    expect(readBooksBackup({ foo: 1 })).toBeNull();
  });

  it('импортирует книги копиями, не затирая существующие', () => {
    saveBookToStorage(BOOK);
    expect(getBookList()).toHaveLength(1);

    const result = importBooksJson(exportBooksJson([BOOK, BOOK2]));
    expect(result.success).toBe(true);

    const list = getBookList();
    expect(list).toHaveLength(3);
    // Оригинал на месте, дубль добавлен копией с новым id.
    expect(list.find(b => b.id === BOOK.id)?.title).toBe('Тестовая книга');
    expect(list.filter(b => b.title.includes('копия'))).toHaveLength(1);
  });

  /**
   * Повторный импорт набора книг: раньше он молча создавал копии, и автор не
   * знал, что в библиотеке уже есть эта книга. Теперь совпадения видны до
   * применения, а стратегия — выбор автора; по умолчанию поведение прежнее.
   */
  it('находит совпадения по id и по названию', () => {
    saveBookToStorage(BOOK);
    saveBookToStorage(makeBook({ id: 'book-3', title: 'Третья книга' }));

    const sameId = findBooksImportCollisions(exportBooksJson([BOOK]));
    expect(sameId).toEqual([{ incomingId: BOOK.id, title: BOOK.title, match: 'id' }]);

    const sameTitle = findBooksImportCollisions(
      exportBooksJson([makeBook({ id: 'book-other', title: 'Третья книга' })])
    );
    expect(sameTitle).toEqual([
      { incomingId: 'book-other', title: 'Третья книга', match: 'title' },
    ]);

    // Новых книг в библиотеке нет — блока совпадений в мастере не будет.
    expect(
      findBooksImportCollisions(exportBooksJson([makeBook({ id: 'book-new', title: 'Новая' })]))
    ).toEqual([]);
  });

  it('названия сравниваются целиком: разные книги не считаются совпадением', () => {
    saveBookToStorage(makeBook({ id: 'book-4', title: 'Война и мир' }));

    const collisions = findBooksImportCollisions(
      exportBooksJson([makeBook({ id: 'book-5', title: 'Война и мир. Том второй' })])
    );
    expect(collisions).toEqual([]);
  });

  it('стратегия `update` перезаписывает книгу с тем же id', () => {
    saveBookToStorage(BOOK);
    const rewritten = makeBook({ ...BOOK, title: 'Тестовая книга (из файла)' });

    const result = importBooksJson(exportBooksJson([rewritten]), { onCollision: 'update' });

    expect(result.success).toBe(true);
    expect(result.summary).toContain('обновлено');
    expect(getBookList()).toHaveLength(1);
    expect(getBookById(BOOK.id)?.title).toBe('Тестовая книга (из файла)');
  });

  it('стратегия `update` при совпадении по названию заменяет книгу, а не создаёт дубль', () => {
    saveBookToStorage(
      makeBook({
        id: 'book-old',
        title: 'Третья книга',
        chapters: [makeChapter({ content: 'Старый текст.' })],
      })
    );
    const incoming = makeBook({
      id: 'book-file',
      title: 'Третья книга',
      chapters: [makeChapter({ content: 'Новый текст.' })],
    });

    const result = importBooksJson(exportBooksJson([incoming]), { onCollision: 'update' });

    expect(result.success).toBe(true);
    expect(getBookList()).toHaveLength(1);
    expect(getBookById('book-old')?.chapters[0].content).toBe('Новый текст.');
    expect(getBookById('book-file')).toBeNull();
  });

  it('по умолчанию книги по-прежнему добавляются копиями', () => {
    saveBookToStorage(BOOK);

    const result = importBooksJson(exportBooksJson([BOOK]));

    expect(result.success).toBe(true);
    expect(getBookList()).toHaveLength(2);
    expect(getBookById(BOOK.id)?.title).toBe('Тестовая книга');
    expect(getBookList().filter(meta => meta.title.includes('копия'))).toHaveLength(1);
  });

  it('обратная совместимость: старые конверты читаются как раньше', () => {
    expect(detectImport(exportBookBackupJson(BOOK)).kind).toBe('book');
    expect(detectImport(JSON.stringify(BOOK)).kind).toBe('book');
    expect(detectImport(agentsEnvelope()).kind).toBe('agents');
  });

  it('возвращает понятную ошибку на посторонний JSON', () => {
    expect(importBooksJson('{"foo":1}')).toEqual({
      success: false,
      error: 'Файл не похож на резервную копию книг',
    });
  });

  it('не сообщает успех, если книгу не удалось сохранить', () => {
    const local = localStorage as Storage;
    vi.spyOn(local, 'setItem').mockImplementation(() => {
      throw new Error('квота исчерпана');
    });

    const result = importBooksJson(exportBooksJson([BOOK]));

    expect(result.success).toBe(false);
    expect(result.error).toContain('Книги не импортированы');
  });

  it('не угадывает книгу при неоднозначном совпадении названий', () => {
    saveBookToStorage(makeBook({ id: 'same-1', title: 'Одинаковая' }));
    saveBookToStorage(makeBook({ id: 'same-2', title: 'Одинаковая' }));
    const incoming = makeBook({ id: 'same-incoming', title: 'Одинаковая' });

    const result = importBooksJson(exportBooksJson([incoming]), { onCollision: 'update' });

    expect(result.success).toBe(false);
    expect(result.error).toContain('несколько книг с таким названием');
  });

  it('восстанавливает все шесть тем из preferences', () => {
    for (const theme of ['light', 'paper', 'contrast', 'dark', 'slate', 'depth'] as const) {
      useThemeStore.getState().setTheme('light');
      const envelope = JSON.parse(exportBooksJson([BOOK], { extras: { preferences: true } }));
      envelope.preferences.theme = theme;
      expect(importBooksJson(JSON.stringify(envelope)).success).toBe(true);
      expect(useThemeStore.getState().theme).toBe(theme);
    }
  });
});

describe('исторические конверты (ai-author-*) продолжают импортироваться', () => {
  /**
   * Ребрендинг переименовал форматы в `orichalc-logos-*`, но бэкапы, сделанные
   * прежней версией, обязаны открываться. Обратная совместимость односторонняя:
   * старый код новый конверт не прочитает — это осознанно.
   */
  const legacy = (format: string, payload: Record<string, unknown>) =>
    JSON.stringify({ format, version: 1, exportedAt: 1, ...payload });

  it('detectImport распознаёт старую книгу, набор книг, агентов и Библиотеку', () => {
    expect(detectImport(legacy(LEGACY_BOOK_BACKUP_FORMAT, { book: BOOK })).kind).toBe('book');
    expect(detectImport(legacy(LEGACY_BOOKS_BACKUP_FORMAT, { books: [BOOK] })).kind).toBe('books');
    expect(detectImport(legacy(LEGACY_AGENTS_BACKUP_FORMAT, { agents: AGENTS })).kind).toBe(
      'agents'
    );
    expect(
      detectImport(
        legacy(LEGACY_LIBRARY_OVERLAY_FORMAT, {
          library: { customAuthors: [{ name: 'Свой автор' }] },
        })
      ).kind
    ).toBe('library');
  });

  it('старый конверт книги импортируется в хранилище', () => {
    const result = importBookJson(legacy(LEGACY_BOOK_BACKUP_FORMAT, { book: BOOK }));
    expect(result.success).toBe(true);
    expect(getBookList()).toHaveLength(1);
  });

  it('полный цикл экспорт → импорт в чистый профиль сохраняет кириллицу, ё и разметку', async () => {
    const content =
      '«Ёж вышел — посмотреть, где тут пробелы.\u00a0И всё пошло не так.»\n\n***\n\n**Вывод:** тире — вот.';
    const source = makeBook({
      ...BOOK,
      id: 'roundtrip-book',
      title: 'Ёлочка и пробелы',
      chapters: [
        makeChapter({ id: 'roundtrip-ch', number: 1, title: 'Глава ё', plan: '', content }),
      ],
    });
    saveBookToStorage(source);
    const json = await exportWorkspaceJson();

    // Чистый профиль: storage пуст, открытой книги нет.
    stubWebStorage();
    useBookStore.setState({ currentBook: null, bookList: [] });
    const result = importWorkspaceJson(json);

    expect(result.success).toBe(true);
    const restored = getBookById(source.id);
    expect(restored?.title).toBe(source.title);
    expect(restored?.chapters).toHaveLength(1);
    expect(restored?.chapters[0].content).toBe(content);

    // Повторная выгрузка восстановленного проекта даёт тот же текст.
    const reexported = JSON.parse(await exportWorkspaceJson()) as {
      books: Array<{ chapters: Array<{ content: string }> }>;
    };
    expect(reexported.books[0].chapters[0].content).toBe(content);
  });

  it('старый полный бэкап применяется целиком', () => {
    const result = importWorkspaceJson(
      legacy(LEGACY_WORKSPACE_BACKUP_FORMAT, {
        books: [BOOK],
        agents: AGENTS,
        pipelines: { pipelines: [], activePresetId: DEFAULT_PIPELINE_ID },
        library: {},
      })
    );
    expect(result.success).toBe(true);
    expect(getBookById(BOOK.id)?.title).toBe(BOOK.title);
  });

  it('актуальные форматы несут новый slug', () => {
    expect(BOOK_BACKUP_FORMAT).toBe('orichalc-logos-book');
    expect(BOOKS_BACKUP_FORMAT).toBe('orichalc-logos-books');
    expect(AGENTS_BACKUP_FORMAT).toBe('orichalc-logos-agents');
    expect(WORKSPACE_BACKUP_FORMAT).toBe('orichalc-logos-workspace');
  });
});

describe('дополнительные данные (extras)', () => {
  it('настройки выгружаются без ключей API', () => {
    useSettingsStore
      .getState()
      .updateProviderConfig('openai', { apiKey: 'sk-secret-123', model: 'gpt-4o' });

    const parsed = JSON.parse(exportBooksJson([BOOK], { extras: { settings: true } })) as {
      settings: {
        providers: Record<string, { model?: string; apiKey?: string }>;
        connectionMode?: string;
      };
    };

    expect(parsed.settings.providers.openai.model).toBe('gpt-4o');
    expect(parsed.settings.providers.openai.apiKey).toBeUndefined();
    expect(exportBooksJson([BOOK], { extras: { settings: true } })).not.toContain('sk-secret-123');
    expect(parsed.settings.connectionMode).toBeUndefined();

    useSettingsStore.getState().updateProviderConfig('openai', { apiKey: '' });
  });

  it('без выбора extras их нет в конверте', () => {
    const parsed = JSON.parse(exportBooksJson([BOOK])) as Record<string, unknown>;
    expect(parsed.settings).toBeUndefined();
    expect(parsed.preferences).toBeUndefined();
    expect(parsed.journal).toBeUndefined();
  });

  it('preferences несут тему, избранный чат, онбординг и решения о сохранности', () => {
    const parsed = JSON.parse(exportBooksJson([BOOK], { extras: { preferences: true } })) as {
      preferences: Record<string, unknown>;
    };
    expect(parsed.preferences).toHaveProperty('theme');
    expect(parsed.preferences).toHaveProperty('externalFavoriteChat');
    expect(parsed.preferences).toHaveProperty('workspaceOnboarded');
    // Объявленные в `collectBackupKeys` решения действительно уезжают.
    expect(parsed.preferences).toHaveProperty('mirrorEnabled');
    expect(parsed.preferences).toHaveProperty('workspaceCopy');
    expect(parsed.preferences).toHaveProperty('mirrorFolderLabel');
  });

  it('journal переносит записи из стора статистики', () => {
    useApiStatsStore.setState({
      history: [{ id: 'rec-1', timestamp: 1 } as ApiCallRecord],
    });
    const parsed = JSON.parse(exportBooksJson([BOOK], { extras: { journal: true } })) as {
      journal: ApiCallRecord[];
    };
    expect(parsed.journal).toHaveLength(1);
    expect(parsed.journal[0].id).toBe('rec-1');

    useApiStatsStore.setState({ history: [] });
  });

  it('импорт применяет extras: настройки, тему и флаги', () => {
    const envelope = JSON.stringify({
      format: BOOKS_BACKUP_FORMAT,
      version: BOOKS_BACKUP_VERSION,
      exportedAt: 1,
      books: [{ ...BOOK, id: 'imported-book' }],
      settings: { connectionMode: 'proxy', contextDepth: 5 },
      preferences: {
        theme: 'dark',
        externalFavoriteChat: 'deepseek',
        workspaceOnboarded: true,
        mirrorEnabled: false,
        workspaceCopy: false,
        mirrorFolderLabel: 'Книги/Маяк',
      },
      journal: [{ id: 'j-1', timestamp: 1 }],
    });

    expect(importBooksJson(envelope).success).toBe(true);

    const settings = useSettingsStore.getState();
    // Старое поле connectionMode из бэкапа игнорируется, остальные настройки применяются.
    expect('connectionMode' in settings).toBe(false);
    expect(settings.contextDepth).toBe(5);
    expect(useThemeStore.getState().theme).toBe('dark');
    expect(getString(STORAGE_KEYS.externalFavoriteChat)).toBe('deepseek');
    expect(getString(STORAGE_KEYS.workspaceOnboarded)).toBe('1');
    expect(getString(STORAGE_KEYS.mirrorEnabled)).toBe('0');
    expect(getString(STORAGE_KEYS.workspaceCopy)).toBe('0');
    expect(getString(STORAGE_KEYS.mirrorFolderLabel)).toBe('Книги/Маяк');
    expect(useApiStatsStore.getState().history[0]?.id).toBe('j-1');
  });

  it('импорт настроек не трогает ключи API', () => {
    useSettingsStore.getState().updateProviderConfig('openai', { apiKey: 'sk-keep-me' });
    useSettingsStore.getState().importNonSecretSettings({
      settings: { providers: { openai: { apiKey: 'sk-attack', model: 'gpt-4o' } } },
      providers: { openai: { model: 'gpt-4o', apiKey: 'sk-attack' } },
    });
    expect(useSettingsStore.getState().settings.openai.apiKey).toBe('sk-keep-me');
    expect(useSettingsStore.getState().settings.openai.model).toBe('gpt-4o');
    useSettingsStore.getState().updateProviderConfig('openai', { apiKey: '' });
  });
});

describe('импорт Библиотеки: устойчивость к битому файлу', () => {
  it('отбрасывает не-строки, битые манеры и пустые детали', () => {
    const json = JSON.stringify({
      format: LIBRARY_OVERLAY_FORMAT,
      version: 1,
      exportedAt: 1,
      library: {
        customGenres: ['Нуар', 42, '', null],
        hiddenGenres: [null, 'Хоррор'],
        popularGenres: ['Нуар', 7],
        stylePresets: [
          { id: 'p1', name: 'Нуар' },
          { name: 'без id' },
          null,
        ],
        genreDetails: { Нуар: { description: 'Тёмный жанр.' }, bad: null },
      },
    });

    expect(importLibraryOverlayJson(json).success).toBe(true);
    const overlay = useLibraryStore.getState().overlay;
    expect(overlay.customGenres).toEqual(['Нуар']);
    expect(overlay.hiddenGenres).toEqual(['Хоррор']);
    expect(overlay.popularGenres).toEqual(['Нуар']);
    expect(overlay.stylePresets.map(preset => preset.id)).toEqual(['p1']);
    expect(Object.keys(overlay.genreDetails)).toEqual(['Нуар']);
  });
});
