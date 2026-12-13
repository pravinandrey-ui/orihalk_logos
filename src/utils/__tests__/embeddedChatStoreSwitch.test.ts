import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Переключение чата — один упорядоченный переход: закрыть старый view, открыть
 * новый, и только потом записать chatId в стор. Иначе React увидит новый id,
 * а в main ещё будет жить старый view с его bounds/состоянием.
 */
type MockFn = ReturnType<typeof vi.fn>;

const H = vi.hoisted(() => ({
  calls: [] as string[],
  bridge: null as unknown as {
    isDesktop: boolean;
    chat: { open: MockFn; openCustom: MockFn; close: MockFn };
  },
  showError: vi.fn(),
}));

vi.mock('../toast', () => ({
  showError: (...args: unknown[]) => H.showError(...args),
  showSuccess: vi.fn(),
}));

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: key => data.get(key) ?? null,
    key: index => [...data.keys()][index] ?? null,
    removeItem: key => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  } as Storage;
}

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

let store: typeof import('../../stores/useEmbeddedChatStore')['useEmbeddedChatStore'];

beforeEach(async () => {
  H.calls.length = 0;
  H.showError.mockClear();
  const chat = {
    open: vi.fn(async (id: string) => {
      H.calls.push(`open:${id}`);
      return { ok: true };
    }),
    openCustom: vi.fn(async (url: string) => {
      H.calls.push(`openCustom:${url}`);
      return { ok: true };
    }),
    close: vi.fn((id: string) => H.calls.push(`close:${id}`)),
  };
  H.bridge = { isDesktop: true, chat };
  vi.stubGlobal('window', { orihalkDesktop: H.bridge });
  vi.stubGlobal('localStorage', memoryStorage());
  vi.resetModules();
  store = (await import('../../stores/useEmbeddedChatStore')).useEmbeddedChatStore;
  store.setState({ chatId: null, customUrl: null, prompt: '', expanded: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useEmbeddedChatStore: порядок close → open → set', () => {
  it('перед открытием другого чата закрывает предыдущий, а chatId пишет после open', async () => {
    store.setState({ chatId: 'qwen', prompt: 'prompt', expanded: true });
    let finishOpen: ((result: { ok: boolean }) => void) | null = null;
    H.bridge.chat.open.mockImplementationOnce(
      (id: string) => {
        H.calls.push(`open:${id}`);
        return new Promise(resolve => {
          finishOpen = resolve;
        });
      }
    );

    const pending = store.getState().open('deepseek', 'новый промпт');
    await flush();
    expect(H.calls).toEqual(['close:qwen', 'open:deepseek']);
    expect(store.getState().chatId).toBe('qwen');

    finishOpen!({ ok: true });
    await pending;
    expect(store.getState()).toMatchObject({
      chatId: 'deepseek',
      customUrl: null,
      prompt: 'новый промпт',
      expanded: true,
    });
  });

  it('при переходе на свой адрес тоже сначала закрывает чат', async () => {
    store.setState({ chatId: 'qwen', prompt: 'p' });
    await expect(store.getState().openCustom('https://chat.example.com/')).resolves.toBe(true);
    expect(H.calls).toEqual(['close:qwen', 'openCustom:https://chat.example.com/']);
    expect(store.getState()).toMatchObject({
      chatId: 'custom',
      customUrl: 'https://chat.example.com/',
    });
  });

  it('тот же чат не закрывает', async () => {
    store.setState({ chatId: 'qwen' });
    await store.getState().open('qwen');
    expect(H.calls).toEqual(['open:qwen']);
  });

  it('если открытие после close не удалось, не оставляет id закрытого чата', async () => {
    store.setState({ chatId: 'qwen' });
    H.bridge.chat.open.mockImplementationOnce(async (id: string) => {
      H.calls.push(`open:${id}`);
      return { ok: false, reason: 'нет доступа' };
    });

    await expect(store.getState().open('deepseek')).resolves.toBe(false);
    expect(H.calls).toEqual(['close:qwen', 'open:deepseek']);
    expect(store.getState().chatId).toBeNull();
    expect(H.showError).toHaveBeenCalledWith('нет доступа');
  });

  it('applyProfile идёт через стор: обычный чат и свой адрес', async () => {
    store.setState({ chatId: 'qwen', prompt: 'p' });
    await expect(store.getState().applyProfile()).resolves.toBe(true);
    expect(H.calls).toEqual(['open:qwen']);

    H.calls.length = 0;
    store.setState({ chatId: 'custom', customUrl: 'https://chat.example.com/', prompt: 'p' });
    await expect(store.getState().applyProfile()).resolves.toBe(true);
    expect(H.calls).toEqual(['openCustom:https://chat.example.com/']);
    expect(store.getState().prompt).toBe('p');
  });
});
