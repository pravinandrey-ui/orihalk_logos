import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBookStore } from '../../../stores/useBookStore';
import { stubWebStorage } from '../../../test/helpers/storage';
import { silenceConsole } from '../../../test/silenceConsole';
import { rejectedToDiff } from '../../../types/revision';
import type { ExtractedEntityDiff } from '../../../types/agent';
import { usePipelineRun, type PipelineRunApi } from '../usePipelineRun';

/**
 * Глава результата, а не активная.
 *
 * Аудит подтвердил: «Мир» применялся к главе, открытой в момент применения, хотя
 * модель работала на главе, зафиксированной на старте. Диалог модальный, но
 * дерево глав — нет: автор мог переключить главу, пока Хранитель работал.
 *
 * Кейс проверяет именно развилку: при активной второй главе дифф уходит в
 * первую, а не туда, что открыта. Подстановка «активная глава» снова сделала бы
 * этот тест красным.
 */

vi.mock('../../../utils/toast', () => ({
  showActionToast: vi.fn(),
  showError: vi.fn(),
  showInfo: vi.fn(),
  showSuccess: vi.fn(),
}));

const EMPTY_DIFF: ExtractedEntityDiff = rejectedToDiff([], new Set());

/** Рендер хука без DOM: `renderToStaticMarkup` выполняет тело хука и отдаёт API. */
function renderPipeline(): PipelineRunApi {
  const holder: { api: PipelineRunApi | null } = { api: null };
  const Probe = () => {
    const book = useBookStore(state => state.currentBook);
    holder.api = usePipelineRun({
      agents: {} as never,
      writer: {} as never,
      external: { runStages: [] } as never,
      book: { currentBook: book, activeChapter: book?.chapters[1] },
      continuous: { isRunning: false, stop: vi.fn() } as never,
    });
    return null;
  };
  renderToStaticMarkup(createElement(Probe));
  if (!holder.api) throw new Error('Хук не отрендерился');
  return holder.api;
}

describe('applyWorldDiff: глава результата', () => {
  beforeEach(() => {
    stubWebStorage();
    silenceConsole();
  });

  it('применяет дифф к главе результата, а не к активной', () => {
    const first = useBookStore.getState().createNewBook('Книга', 'Мистика', 'Идея книги');
    const second = useBookStore.getState().addChapter('Вторая глава');
    if (second) useBookStore.getState().setActiveChapter(second.id);

    const api = renderPipeline();
    api.applyWorldDiff(EMPTY_DIFF, first.chapters[0].id);

    // «Мир» отмечен по первой главе — значит, дифф ушёл туда, а не в открытую.
    expect(useBookStore.getState().currentBook?.bibleActualizedThroughChapter).toBe(1);
  });

  it('главы результата уже нет — ничего не применяется к активной', () => {
    useBookStore.getState().createNewBook('Книга', 'Мистика', 'Идея книги');
    useBookStore.getState().addChapter('Вторая глава');

    const api = renderPipeline();
    api.applyWorldDiff(EMPTY_DIFF, 'chapter-missing');

    expect(useBookStore.getState().currentBook?.bibleActualizedThroughChapter).toBeUndefined();
  });
});
