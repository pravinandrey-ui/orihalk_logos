import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useDebugProbesStore } from '../useDebugProbesStore';
import type { DebugProbe } from '../../types/debugProbe';

// Тост и журнал ошибок проверяются в своих тестах; здесь важно, что ошибка
// применения не ломает очередь.
vi.mock('../../utils/toast', () => ({
  showError: vi.fn(),
  showSuccess: vi.fn(),
  showInfo: vi.fn(),
  showActionToast: vi.fn(),
}));
vi.mock('../../utils/errorReporter', () => ({ reportError: vi.fn() }));

type ProbePayload = Omit<DebugProbe, 'id' | 'at'>;

function makeProbe(partial: Partial<ProbePayload> = {}): ProbePayload {
  return {
    agentId: 'bibleCompactor',
    agentName: 'Сжатие Библии',
    bookId: 'book-1',
    target: 'Персонаж: Ивар',
    targetKey: 'character:c1',
    model: 'Локальная · qwen2.5:7b',
    fields: [{ label: 'Описание', before: 'старое', after: 'новое' }],
    apply: vi.fn(),
    ...partial,
  };
}

beforeEach(() => {
  useDebugProbesStore.setState({ probes: [] });
  vi.clearAllMocks();
});

describe('useDebugProbesStore', () => {
  it('ставит пробу в очередь и выдаёт ей id и время', () => {
    useDebugProbesStore.getState().push(makeProbe());

    const [probe] = useDebugProbesStore.getState().probes;
    expect(probe.id).toBeTruthy();
    expect(probe.at).toBeGreaterThan(0);
    expect(probe.target).toBe('Персонаж: Ивар');
  });

  it('дедуплицирует по книге, агенту и цели: новая заменяет старую', () => {
    const store = useDebugProbesStore.getState();
    store.push(makeProbe({ fields: [{ label: 'Описание', before: 'a', after: 'b' }] }));
    store.push(makeProbe({ bookId: 'book-2' }));
    store.push(makeProbe({ targetKey: 'character:c2' }));
    store.push(makeProbe({ fields: [{ label: 'Описание', before: 'a', after: 'c' }] }));

    const probes = useDebugProbesStore.getState().probes;
    // book-1/c1 (перезаписана), book-2/c1, book-1/c2 — три пробы, не четыре.
    expect(probes).toHaveLength(3);
    const refreshed = probes.find(probe => probe.bookId === 'book-1' && probe.targetKey === 'character:c1');
    expect(refreshed?.fields[0].after).toBe('c');
  });

  it('apply вызывает замыкание один раз и убирает пробу', async () => {
    const apply = vi.fn();
    useDebugProbesStore.getState().push(makeProbe({ apply }));
    const id = useDebugProbesStore.getState().probes[0].id;

    await useDebugProbesStore.getState().apply(id);

    expect(apply).toHaveBeenCalledTimes(1);
    expect(useDebugProbesStore.getState().probes).toHaveLength(0);
  });

  it('ошибка применения не ломает очередь и уходит в журнал', async () => {
    const { reportError } = await import('../../utils/errorReporter');
    const apply = vi.fn(() => {
      throw new Error('мутатор отказал');
    });
    useDebugProbesStore.getState().push(makeProbe({ apply }));
    const id = useDebugProbesStore.getState().probes[0].id;

    await useDebugProbesStore.getState().apply(id);

    expect(reportError).toHaveBeenCalled();
    // Решение автора не потеряно: проба осталась в очереди.
    expect(useDebugProbesStore.getState().probes).toHaveLength(1);
  });

  it('dismissAll очищает очередь, clearForBook — только чужую книгу', () => {
    const store = useDebugProbesStore.getState();
    store.push(makeProbe());
    store.push(makeProbe({ bookId: 'book-2' }));
    expect(useDebugProbesStore.getState().probes).toHaveLength(2);

    store.clearForBook('book-2');
    expect(useDebugProbesStore.getState().probes).toHaveLength(1);

    store.dismissAll();
    expect(useDebugProbesStore.getState().probes).toHaveLength(0);
  });

  it('applyAll применяет каждую пробу из снимка очереди', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const store = useDebugProbesStore.getState();
    store.push(makeProbe({ apply: first }));
    store.push(makeProbe({ targetKey: 'character:c2', apply: second }));

    await useDebugProbesStore.getState().applyAll();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(useDebugProbesStore.getState().probes).toHaveLength(0);
  });
});
