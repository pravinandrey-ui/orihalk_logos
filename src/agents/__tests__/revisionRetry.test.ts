import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runReviser, consumeQuotaFallback } from '../runner';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { Book } from '../../types/book';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * Ревизия без скрытого переписывания (пакет E).
 *
 * Три обещания:
 *  1. промах якоря даёт **один** ретрай по ненайденным цитатам — и только его;
 *  2. второй промах возвращает исходник и причины, а не переписанную главу;
 *  3. полная регенерация случается только по явному `mode: 'full'`.
 *
 * Тест смотрит на тело запросов к провайдеру: так видно и число вызовов, и
 * наличие блока `[НЕ НАЙДЕННЫЕ ЯКОРЯ]`.
 */

const ORIGINAL = 'Тьма сгущалась над лесом, и фонарь погас. Виктор шагнул в темноту.';
const MISSING = 'Такой фразы в этом тексте нет совсем.';

function makeBook(): Book {
  return {
    id: 'book-revision-retry',
    title: 'Проба ревизии',
    genre: 'Мистика',
    synopsis: 'Герой идёт в лес.',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      {
        id: 'c1',
        number: 1,
        title: 'Ночь',
        plan: 'Герой идёт в лес.',
        content: ORIGINAL,
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 8,
      },
    ],
    createdAt: 0,
    updatedAt: 0,
  } as Book;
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

function patchesResponse(find: string, replace: string): string {
  return JSON.stringify({ replacements: [{ find, replace }] });
}

/** Тело N-го запроса к провайдеру: `user`-сообщения одной строкой. */
function userPrompt(fetchMock: { mock: { calls: unknown[][] } }, index: number): string {
  const init = fetchMock.mock.calls[index]?.[1] as RequestInit | undefined;
  const body = JSON.parse(String(init?.body ?? '{}'));
  const messages = Array.isArray(body.messages) ? body.messages : [];
  return messages
    .filter((m: { role: string }) => m.role === 'user')
    .map((m: { content: string }) => m.content)
    .join('\n');
}

beforeEach(() => {
  stubWebStorage();
  useSettingsStore.getState().setConnectionMode('browser');
  useSettingsStore.getState().updateProviderConfig('deepseek', { apiKey: 'test-key' });
  useSettingsStore.setState({ contextReuse: false, promptCaching: false });
  consumeQuotaFallback();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  consumeQuotaFallback();
});

describe('ревизия: ретрай вместо полной регенерации', () => {
  it('после промаха просит патчи только по ненайденным якорям', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(providerOk(patchesResponse(MISSING, 'Что-то другое.')))
      .mockResolvedValueOnce(providerOk(patchesResponse('фонарь погас', 'фонарь захлебнулся')));
    vi.stubGlobal('fetch', fetchMock);

    const result = await runReviser(makeBook(), 1, ORIGINAL, 'Слишком гладко.');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retryPrompt = userPrompt(fetchMock, 1);
    expect(retryPrompt).toContain('[НЕ НАЙДЕННЫЕ ЯКОРЯ]');
    expect(retryPrompt).toContain('Такой фразы в этом тексте нет совсем');
    // Просьба ровно та, что нужна: патчи только для этих правок.
    expect(retryPrompt).toContain('не добавляй новых правок');

    expect(result.aborted).toBe(false);
    expect(result.calls).toBe(2);
    expect(result.text).toContain('фонарь захлебнулся');
  });

  it('второй промах возвращает исходник и причины, а не переписанную главу', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(providerOk(patchesResponse(MISSING, 'Что-то другое.')))
      .mockResolvedValueOnce(providerOk(patchesResponse(MISSING, 'Что-то третье.')));
    vi.stubGlobal('fetch', fetchMock);

    const result = await runReviser(makeBook(), 1, ORIGINAL, 'Слишком гладко.');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.aborted).toBe(true);
    expect(result.text).toBe(ORIGINAL);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].reason).toContain('не найдена');
  });

  it('оборванный JSON патчей не превращается в «полный текст» главы', async () => {
    const fetchMock = vi.fn(async () =>
      providerOk('{"replacements":[{"find":"Тьма сгущалась","replace":"Тьма')
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await runReviser(makeBook(), 1, ORIGINAL, 'Слишком гладко.');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.malformed).toBe(true);
    expect(result.rawText).toBe(false);
    // Исходник сохранён: вызывающий код не запишет обрывок в главу.
    expect(result.text).toBe(ORIGINAL);
  });

  it('явный mode: full — один вызов с блоком полного переписывания', async () => {
    const fetchMock = vi.fn(async () => providerOk('Переписанная глава целиком.'));
    vi.stubGlobal('fetch', fetchMock);

    const result = await runReviser(makeBook(), 1, ORIGINAL, 'Слишком гладко.', undefined, undefined, {
      mode: 'full',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(userPrompt(fetchMock, 0)).toContain('[РЕЖИМ: ПОЛНОЕ ПЕРЕПИСЫВАНИЕ]');
    expect(result.rawText).toBe(true);
    expect(result.text).toBe('Переписанная глава целиком.');
  });
});
