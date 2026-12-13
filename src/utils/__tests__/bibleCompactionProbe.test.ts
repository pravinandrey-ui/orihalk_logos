import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { compactEntities, type CompactionMutators } from '../bibleCompaction';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useDebugProbesStore } from '../../stores/useDebugProbesStore';
import { stubWebStorage } from '../../test/helpers/storage';
import type { Book } from '../../types/book';
import type { Character } from '../../types/entities';

vi.mock('../../agents/runner', async importOriginal => {
  const actual = await importOriginal<typeof import('../../agents/runner')>();
  return { ...actual, runBibleCompactor: vi.fn() };
});
vi.mock('../toast', () => ({ showActionToast: vi.fn() }));

const runnerModule = await import('../../agents/runner');
const runBibleCompactor = vi.mocked(runnerModule.runBibleCompactor);

function makeCharacter(): Character {
  return {
    id: 'c1',
    name: 'Ивар',
    description: 'Короткая сводка',
    // Лор заведомо длиннее порога сжатия — сущность попадёт в цели.
    details: 'д'.repeat(4000),
    canonFacts: ['Хранит клятву'],
    status: 'alive',
    role: 'главный герой',
  } as unknown as Character;
}

function makeBook(character: Character): Book {
  return {
    id: 'book-1',
    title: 'Книга',
    genre: 'Фэнтези',
    synopsis: '',
    createdAt: 0,
    updatedAt: 0,
    entities: { characters: [character], locations: [], items: [], plotLines: [] },
    chapters: [],
  } as unknown as Book;
}

function makeMutators(): CompactionMutators & { updateCharacter: ReturnType<typeof vi.fn> } {
  return {
    updateCharacter: vi.fn(),
    updateLocation: vi.fn(),
    updateItem: vi.fn(),
    updatePlotLine: vi.fn(),
  } as unknown as CompactionMutators & { updateCharacter: ReturnType<typeof vi.fn> };
}

beforeEach(() => {
  stubWebStorage();
  useDebugProbesStore.setState({ probes: [] });
  useSettingsStore.getState().setModelDebug({ enabled: false, agents: [] });
  runBibleCompactor.mockReset();
  runBibleCompactor.mockResolvedValue({
    description: 'Сжатая сводка',
    details: 'Свёрнутый лор',
    canonFacts: ['Хранит клятву'],
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('compactEntities — обычный путь', () => {
  it('пишет результат мутатором и не трогает очередь проб', async () => {
    const mutants = makeMutators();
    const summary = await compactEntities(makeBook(makeCharacter()), mutants);

    expect(mutants.updateCharacter).toHaveBeenCalledTimes(1);
    expect(summary.compacted).toBe(1);
    expect(summary.queued).toBe(0);
    expect(useDebugProbesStore.getState().probes).toHaveLength(0);
  });
});

describe('compactEntities — режим отладки', () => {
  it('не вызывает мутаторы и кладёт каждую сущность в пробы', async () => {
    useSettingsStore.getState().setModelDebug({ enabled: true, agents: ['bibleCompactor'] });
    const mutants = makeMutators();

    const summary = await compactEntities(makeBook(makeCharacter()), mutants);

    expect(mutants.updateCharacter).not.toHaveBeenCalled();
    expect(summary.compacted).toBe(0);
    expect(summary.queued).toBe(summary.total);

    const probes = useDebugProbesStore.getState().probes;
    expect(probes).toHaveLength(1);
    expect(probes[0].agentId).toBe('bibleCompactor');
    expect(probes[0].target).toContain('Ивар');
    expect(probes[0].fields.map(field => field.label)).toEqual(['Описание', 'Инварианты', 'Лор']);
  });

  it('применение пробы идёт тем же мутатором, что и обычная запись', async () => {
    useSettingsStore.getState().setModelDebug({ enabled: true, agents: ['bibleCompactor'] });
    const mutants = makeMutators();
    await compactEntities(makeBook(makeCharacter()), mutants);

    const [probe] = useDebugProbesStore.getState().probes;
    await useDebugProbesStore.getState().apply(probe.id);

    expect(mutants.updateCharacter).toHaveBeenCalledTimes(1);
    expect(useDebugProbesStore.getState().probes).toHaveLength(0);
  });
});
