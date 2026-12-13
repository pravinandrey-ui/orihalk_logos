import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  ADAPTATION_BLOCKED_AGENTS,
  adaptPrompts,
  filterAdaptableAgents,
  filterAdaptedPrompts,
  isAdaptableAgent,
  PROMPT_ADAPTER_MIN_RATIO,
  runPromptAdapter,
} from '../runner';
import { PromptAdapterResultSchema } from '../schemas';
import { makeBook } from '../../test/factories';
import type { AgentConfig } from '../../types/agent';

/** Ответ адаптера подменён: проверяем отправленный запрос, а не модель. */
const callSpy = vi.hoisted(() => vi.fn());

/** Ответ-заглушка адаптера: валидный JSON с промптом одного агента. */
function adaptedResponse(): string {
  const adapted = 'Адаптированный промпт писателя под эту книгу. '.repeat(4).trim();
  return JSON.stringify({ writer: { systemPrompt: adapted } });
}

vi.mock('../runner/call', async importOriginal => {
  const actual = await importOriginal<typeof import('../runner/call')>();
  return { ...actual, callWithFallback: callSpy };
});

function makeAgent(id: string, systemPrompt: string): AgentConfig {
  return {
    id,
    name: `Агент ${id}`,
    role: 'Писатель',
    description: '',
    responseFormat: 'text',
    systemPrompt,
    temperature: 0.7,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

// `restoreMocks` в конфиге гасит реализацию перед каждым кейсом — ставим заново.
beforeEach(() => {
  callSpy.mockReset();
  callSpy.mockImplementation(async () => adaptedResponse());
});

describe('filterAdaptedPrompts', () => {
  it('keeps adaptations that are long enough', () => {
    const agents = [makeAgent('writer', 'Очень длинный исходный промпт писателя '.repeat(4))];
    const adapted = 'Переработанный промпт под эту книгу '.repeat(4).trim();

    const result = filterAdaptedPrompts(agents, { writer: { systemPrompt: adapted } });

    expect(result.writer.systemPrompt).toBe(adapted);
  });

  it('отклоняет усечённый ответ и называет причину', () => {
    const agents = [makeAgent('critic', 'Длинный исходный промпт критика '.repeat(10))];

    const { accepted, rejected } = adaptPrompts(agents, {
      critic: { systemPrompt: 'Короткий огрызок.' },
    });

    expect(accepted.critic).toBeUndefined();
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toContain('80%');
  });

  it('ignores agents that are absent from the adapter response', () => {
    const agents = [
      makeAgent('writer', 'Исходный промпт писателя '.repeat(6)),
      makeAgent('editor', 'Исходный промпт редактора '.repeat(6)),
    ];

    const result = filterAdaptedPrompts(agents, {
      writer: { systemPrompt: 'Адаптированный промпт писателя '.repeat(6).trim() },
    });

    expect(Object.keys(result)).toEqual(['writer']);
  });

  it('drops blank adaptations', () => {
    const agents = [makeAgent('writer', 'Исходный промпт писателя '.repeat(6))];

    const result = filterAdaptedPrompts(agents, { writer: { systemPrompt: '   ' } });

    expect(result.writer).toBeUndefined();
  });
});

describe('порог 80% и сборка из правок по якорям', () => {
  /** Исходник с уникальным первым правилом: повторяющаяся цитата дала бы отказ. */
  const source =
    'Правило первое: держи тон. ' + 'Правило второе: не сокращай сцены и диалоги. '.repeat(6);

  it('79% исходного отклоняется, 81% принимается', () => {
    const agents = [makeAgent('writer', source)];

    const low = adaptPrompts(agents, {
      writer: { systemPrompt: 'ж'.repeat(Math.floor(source.length * 0.79)) },
    });
    expect(low.accepted.writer).toBeUndefined();

    const high = adaptPrompts(agents, {
      writer: { systemPrompt: 'ж'.repeat(Math.ceil(source.length * 0.81)) },
    });
    expect(high.accepted.writer.systemPrompt).toHaveLength(Math.ceil(source.length * 0.81));
    expect(PROMPT_ADAPTER_MIN_RATIO).toBe(0.8);
  });

  it('собирает промпт из правок и помечает режим', () => {
    const agents = [makeAgent('writer', source)];

    const { accepted } = adaptPrompts(agents, {
      writer: {
        edits: [
          {
            find: 'Правило первое: держи тон.',
            replace: 'Правило первое: держи сухой тон и не сентиментальничай.',
          },
        ],
      },
    });

    expect(accepted.writer.mode).toBe('patched');
    expect(accepted.writer.systemPrompt).toContain('держи сухой тон');
    // Остальной текст остался дословным — ради этого и нужны правки.
    expect(accepted.writer.systemPrompt).toContain('Правило второе: не сокращай сцены');
  });

  it('промах якоря не даёт полуправки: агент отклонён с причиной', () => {
    const agents = [makeAgent('writer', source)];

    const { accepted, rejected } = adaptPrompts(agents, {
      writer: { edits: [{ find: 'Такой фразы в промпте нет', replace: 'и не будет' }] },
    });

    expect(accepted.writer).toBeUndefined();
    expect(rejected[0].reason).toContain('не сошлась');
  });
});

describe('режим правок в раннере', () => {
  const source =
    'Правило первое: держи тон. ' + 'Правило второе: не сокращай сцены и диалоги. '.repeat(6);

  it('по умолчанию просит правки и принимает их', async () => {
    const book = makeBook({ kind: 'book' });
    const agents = [makeAgent('writer', source)];
    callSpy.mockImplementation(async () =>
      JSON.stringify({
        writer: {
          edits: [
            {
              find: 'Правило первое: держи тон.',
              replace: 'Правило первое: держи сухой тон и не сентиментальничай.',
            },
          ],
        },
      })
    );

    const result = await runPromptAdapter(book, agents);

    const userPrompt = String((callSpy.mock.calls[0] as unknown[])[1] ?? '');
    expect(userPrompt).toContain('[РЕЖИМ]');
    expect(userPrompt).toContain('edits');
    expect(result.writer.mode).toBe('patched');
  });

  it('в режиме полного текста просит промпт целиком', async () => {
    const book = makeBook({ kind: 'book' });
    const agents = [makeAgent('writer', source)];

    await runPromptAdapter(book, agents, { patchMode: false });

    const userPrompt = String((callSpy.mock.calls[0] as unknown[])[1] ?? '');
    expect(userPrompt).toContain('полный обновлённый systemPrompt');
    expect(userPrompt).not.toContain('"edits"');
  });

  it('промах якоря добирается полным текстом, а не остаётся без адаптации', async () => {
    const book = makeBook({ kind: 'book' });
    const agents = [makeAgent('writer', source)];
    const full = 'Переработанный под книгу промпт писателя. '.repeat(6).trim();

    callSpy
      .mockImplementationOnce(async () =>
        JSON.stringify({ writer: { edits: [{ find: 'Нет такой цитаты', replace: 'и не будет' }] } })
      )
      .mockImplementationOnce(async () => JSON.stringify({ writer: { systemPrompt: full } }));

    const result = await runPromptAdapter(book, agents);

    expect(callSpy).toHaveBeenCalledTimes(2);
    expect(result.writer.mode).toBe('full');
    expect(result.writer.systemPrompt).toBe(full);
  });
});

describe('адаптация: агенты со строгой JSON-схемой не переписываются', () => {
  it.each(ADAPTATION_BLOCKED_AGENTS)('%s адаптировать нельзя', id => {
    expect(isAdaptableAgent(id)).toBe(false);
  });

  it('обычные агенты адаптируются, фильтр срезает заблокированных', () => {
    expect(isAdaptableAgent('writer')).toBe(true);
    expect(isAdaptableAgent('critic')).toBe(true);

    const agents = [
      makeAgent('entityExtractor', 'Исходный промпт хранителя мира '.repeat(6)),
      makeAgent('writer', 'Исходный промпт писателя '.repeat(6)),
    ];

    expect(filterAdaptableAgents(agents).map(a => a.id)).toEqual(['writer']);
  });

  it('раннер зовёт модель один раз и не отправляет заблокированного агента', async () => {
    const book = makeBook({ kind: 'book' });
    const agents = [
      makeAgent('entityExtractor', 'Исходный промпт хранителя мира '.repeat(6)),
      makeAgent('writer', 'Исходный промпт писателя '.repeat(6)),
    ];

    const result = await runPromptAdapter(book, agents);

    expect(callSpy).toHaveBeenCalledTimes(1);
    const userPrompt = String((callSpy.mock.calls[0] as unknown[])[1] ?? '');
    expect(userPrompt).toContain('[АГЕНТЫ ДЛЯ АДАПТАЦИИ]');
    expect(userPrompt).toContain('writer');
    expect(userPrompt).not.toContain('entityExtractor');
    expect(Object.keys(result)).toEqual(['writer']);
  });

  it('если адаптировать нечего — модель не зовётся', async () => {
    const book = makeBook({ kind: 'book' });
    const agents = [makeAgent('continuityChecker', 'Исходный промпт контролёра '.repeat(6))];

    const result = await runPromptAdapter(book, agents);

    expect(result).toEqual({});
    expect(callSpy).not.toHaveBeenCalled();
  });
});

describe('сенсорная деталь: адаптация не возвращает квоту', () => {
  /**
   * Исходник с правилом-критерием: адаптация обязана его сохранить, а квоту —
   * не добавить. Это шов кода, а не пожелание в тексте адаптера: принятый ответ
   * становится промптом книги, и вернуть норму «не меньше двух» нечем.
   */
  const sensorySource =
    'Сенсорная деталь — инструмент, а не квота: она либо сообщает что-то о сцене, либо её нет. ' +
    'Правило второе: не сокращай сцены и диалоги. '.repeat(4);

  it('ответ с фразой-квотой отклоняется и объясняет причину', () => {
    const agents = [makeAgent('writer', sensorySource)];

    const { accepted, rejected } = adaptPrompts(agents, {
      writer: {
        systemPrompt: `${sensorySource} В каждой ключевой сцене — не меньше двух невизуальных ощущений (звук, запах).`,
      },
    });

    expect(accepted.writer).toBeUndefined();
    expect(rejected[0].reason).toContain('квоту сенсорных деталей');
  });

  it('ответ, выбросивший правило сенсорной детали, отклоняется', () => {
    const agents = [makeAgent('writer', sensorySource)];

    const { accepted, rejected } = adaptPrompts(agents, {
      writer: {
        systemPrompt:
          'Пиши под эту книгу: сухая манера, короткие фразы и никакой лирики. '.repeat(6),
      },
    });

    expect(accepted.writer).toBeUndefined();
    expect(rejected[0].reason).toContain('убрала правило сенсорной детали');
  });

  it('переформулированное правило принимается', () => {
    const agents = [makeAgent('writer', sensorySource)];

    const { accepted } = adaptPrompts(agents, {
      writer: {
        systemPrompt:
          'Сенсорная деталь работает на смысл, а не на количество: нет смысла — нет детали. ' +
          'Пиши под эту книгу: сухая манера и короткие фразы. '.repeat(4),
      },
    });

    expect(accepted.writer.systemPrompt).toContain('Сенсорная деталь');
  });
});

describe('PromptAdapterResultSchema', () => {
  it('accepts a valid record of agents', () => {
    const parsed = PromptAdapterResultSchema.parse({
      writer: { systemPrompt: 'Новый промпт' },
      critic: { systemPrompt: 'Новый промпт критика' },
    });

    expect('systemPrompt' in parsed.writer && parsed.writer.systemPrompt).toBe('Новый промпт');
    expect(Object.keys(parsed)).toHaveLength(2);
  });

  it('accepts edits as the second contract', () => {
    const parsed = PromptAdapterResultSchema.parse({
      writer: { edits: [{ find: 'Правило первое: держи тон.', replace: 'Держи сухой тон.' }] },
    });

    expect('edits' in parsed.writer).toBe(true);
  });

  it('rejects an entry without systemPrompt', () => {
    expect(() => PromptAdapterResultSchema.parse({ writer: {} })).toThrow();
  });

  it('accepts an empty edits list as a no-op', () => {
    const parsed = PromptAdapterResultSchema.parse({ writer: { edits: [] } });

    expect('edits' in parsed.writer).toBe(true);
  });

  it('rejects an empty systemPrompt', () => {
    expect(() => PromptAdapterResultSchema.parse({ writer: { systemPrompt: '' } })).toThrow();
  });

  it('rejects a non-object payload', () => {
    expect(() => PromptAdapterResultSchema.parse('не json')).toThrow();
  });
});
