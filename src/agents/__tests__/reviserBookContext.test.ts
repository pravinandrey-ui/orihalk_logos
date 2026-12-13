import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runReviser, consumeQuotaFallback } from '../runner';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { Book, ChapterWordRange } from '../../types/book';
import type { PipelineStage } from '../../types/pipeline';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * Ревизия — единственный этап, где книга раньше терялась: `runReviser` вызывал
 * конфиг без неё, и override из пайплайна книги + диапазон объёма молча
 * подменялись дефолтами. Тест смотрит на фактическое тело HTTP-запроса, а не на
 * промежуточные хелперы: так он поймает и потерю книги, и забытую подстановку
 * `{{chapterWords}}`.
 */

function makeBook(chapterWordRange?: ChapterWordRange): Book {
  return {
    id: 'book-1',
    title: 'Пепел и сталь',
    genre: 'Фэнтези',
    synopsis: 'Герои ищут утраченный город.',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      {
        id: 'c1',
        number: 1,
        title: 'Начало',
        plan: 'План первой главы',
        content: 'Черновик главы.',
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 2,
      },
    ],
    createdAt: 0,
    updatedAt: 0,
    generationConfig: {
      steps: ['plan', 'text', 'world'],
      targetChapterCount: 5,
      pauseBetweenChapters: true,
      ...(chapterWordRange ? { chapterWordRange } : {}),
    },
  } as Book;
}

/** Этап ревизии книги с собственным системным промптом (мастер настройки). */
function makeReviserStage(systemPromptOverride: string): PipelineStage {
  return {
    id: 'revision',
    agentId: 'reviser',
    kind: 'revision',
    label: 'Ревизия',
    icon: 'wand',
    enabled: true,
    systemPromptOverride,
  };
}

function providerOk(text: string): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: text } }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

/** Сообщения из тела первого запроса к провайдеру. */
function requestMessages(fetchMock: { mock: { calls: unknown[][] } }): Array<{
  role: string;
  content: string;
}> {
  const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
  const body = JSON.parse(String(init?.body ?? '{}'));
  return Array.isArray(body.messages) ? body.messages : [];
}

function collect(messages: Array<{ role: string; content: string }>, role: string): string {
  return messages
    .filter(m => m.role === role)
    .map(m => m.content)
    .join('\n');
}

beforeEach(() => {
  stubWebStorage();
  useSettingsStore.getState().setConnectionMode('browser');
  useSettingsStore.getState().updateProviderConfig('deepseek', { apiKey: 'test-key' });
  // История и кэш префикса добавляют сообщения в запрос — для проверки тела
  // промпта они не нужны и только мешают читать результат.
  useSettingsStore.setState({ contextReuse: false, promptCaching: false });
  consumeQuotaFallback();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  consumeQuotaFallback();
});

describe('ревизия видит книгу', () => {
  it('уходит в API с объёмом книги и подставленным override', async () => {
    const fetchMock = vi.fn(async () => providerOk('Переписанный текст главы.'));
    vi.stubGlobal('fetch', fetchMock);

    const book = makeBook({ min: 500, max: 900 });
    book.pipeline = {
      id: 'book-pipeline',
      name: 'Книжный',
      stages: [makeReviserStage('Правь только перечисленное. Объём главы книги: {{chapterWords}} слов.')],
    };

    const result = await runReviser(book, 1, 'Черновик главы.', 'Слишком много воды.');
    // Модель ответила не патчами, а текстом: `rawText` — сигнал «это полный
    // текст», по нему `revisionAccept` предлагает его автору, а не пишет сам.
    expect(result.text).toBe('Переписанный текст главы.');
    expect(result.rawText).toBe(true);

    const messages = requestMessages(fetchMock);
    const system = collect(messages, 'system');
    const user = collect(messages, 'user');

    // Override книги доехал до запроса, плейсхолдеры подставлены из книги: это
    // авторский текст, его интерполировать можно (дефолт — нет).
    expect(system).toContain('Правь только перечисленное. Объём главы книги: 500–900 слов.');
    expect(system).not.toContain('{{chapterWords}}');

    // Цифры приезжают ещё и блоком `[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]`: это единственный дом
    // книжных величин в задании (system статичен ради кэша промпта).
    expect(user).toContain('[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]');
    expect(user).toContain('500–900');
  });

  it('дефолтный промпт ревизора получает объём книги заданием, а не system', async () => {
    const fetchMock = vi.fn(async () => providerOk('Готово.'));
    vi.stubGlobal('fetch', fetchMock);

    const book = makeBook({ min: 1200, max: 1800 });

    await runReviser(book, 1, 'Черновик главы.', 'Замечание.');

    const messages = requestMessages(fetchMock);
    const system = collect(messages, 'system');
    const user = collect(messages, 'user');

    // Дефолтный system статичен: в нём нет ни цифр, ни плейсхолдеров — иначе
    // кэш префикса промахивался бы на каждой главе.
    expect(system).not.toContain('1200–1800');
    expect(system).not.toContain('{{chapterWord');
    // Объём книги приезжает блоком `[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]` в задании.
    expect(user).toContain('1200–1800');
  });
});
