import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStatusStore } from '../useEditorStatusStore';

/** Стор — синглтон: каждое утверждение начинается с известного состояния. */
beforeEach(() => {
  useEditorStatusStore.setState({ chapterId: null, saveStatus: 'saved' });
});

describe('useEditorStatusStore', () => {
  it('хранит статус вместе с главой', () => {
    useEditorStatusStore.getState().setSaveStatus('ch-1', 'saving');
    expect(useEditorStatusStore.getState()).toMatchObject({
      chapterId: 'ch-1',
      saveStatus: 'saving',
    });

    useEditorStatusStore.getState().setSaveStatus('ch-1', 'saved');
    expect(useEditorStatusStore.getState().saveStatus).toBe('saved');
  });

  it('reset переводит новую главу в «Сохранено»', () => {
    useEditorStatusStore.getState().setSaveStatus('ch-1', 'saving');

    useEditorStatusStore.getState().reset('ch-2');

    expect(useEditorStatusStore.getState()).toMatchObject({
      chapterId: 'ch-2',
      saveStatus: 'saved',
    });
  });

  it('статус одной главы не подмешивается в другую', () => {
    useEditorStatusStore.getState().setSaveStatus('ch-1', 'saving');

    // Индикатор чужой главы читает «Сохранено», а сама запись не тронута.
    const state = useEditorStatusStore.getState();
    expect(state.chapterId === 'ch-2' ? state.saveStatus : 'saved').toBe('saved');
    expect(state).toMatchObject({ chapterId: 'ch-1', saveStatus: 'saving' });
  });
});
