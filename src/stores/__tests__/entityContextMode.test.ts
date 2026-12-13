import { beforeEach, describe, expect, it } from 'vitest';
import { useBookStore } from '../useBookStore';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
  useBookStore.getState().createNewBook('Контекст', 'Мистика', 'Идея');
});

describe('setEntityContextMode', () => {
  it('закрепляет, исключает и возвращает авто', () => {
    const store = useBookStore.getState();
    store.setEntityContextMode('c1', 'pinned');
    expect(useBookStore.getState().currentBook!.contextOverrides?.pinned).toEqual(['c1']);

    store.setEntityContextMode('c1', 'excluded');
    expect(useBookStore.getState().currentBook!.contextOverrides).toMatchObject({
      excluded: ['c1'],
    });
    expect(useBookStore.getState().currentBook!.contextOverrides?.pinned).toBeUndefined();

    store.setEntityContextMode('c1', 'auto');
    expect(useBookStore.getState().currentBook!.contextOverrides).toBeUndefined();
  });
});
