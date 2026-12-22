import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStatusStore } from '../useEditorStatusStore';

/** Стор — синглтон: каждое утверждение начинается с известного состояния. */
beforeEach(() => {
  useEditorStatusStore.setState({ statuses: {} });
});

describe('useEditorStatusStore', () => {
  it('хранит статус каждой главы отдельно', () => {
    useEditorStatusStore.getState().setSaveStatus('ch-1', 'saving');
    useEditorStatusStore.getState().setSaveStatus('ch-2', 'saved');
    expect(useEditorStatusStore.getState().statusOf('ch-1')).toBe('saving');
    expect(useEditorStatusStore.getState().statusOf('ch-2')).toBe('saved');
    expect(useEditorStatusStore.getState().statuses['ch-1']).toBe('saving');

    useEditorStatusStore.getState().setSaveStatus('ch-1', 'saved');
    expect(useEditorStatusStore.getState().statusOf('ch-1')).toBe('saved');
  });

  it('reset переводит главу в «Сохранено», не трогая соседнюю', () => {
    useEditorStatusStore.getState().setSaveStatus('ch-1', 'saving');
    useEditorStatusStore.getState().reset('ch-2');
    expect(useEditorStatusStore.getState().statusOf('ch-1')).toBe('saving');
    expect(useEditorStatusStore.getState().statusOf('ch-2')).toBe('saved');
  });

  it('статус одной главы не подмешивается в другую', () => {
    useEditorStatusStore.getState().setSaveStatus('ch-1', 'saving');
    expect(useEditorStatusStore.getState().statusOf('ch-2')).toBe('saved');
    expect(useEditorStatusStore.getState().statusOf('ch-1')).toBe('saving');
  });
});
