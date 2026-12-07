import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBookStore } from '../../../stores/useBookStore';
import { stubWebStorage } from '../../../test/helpers/storage';
import type { Book } from '../../../types/book';
import type { RunContext } from '../useRunContext';
import type { ProposalsApi } from '../useProposals';
import type { WriterChannelBridge } from '../workspaceTypes';
import { useWriterRun, type WriterRunApi } from '../useWriterRun';

/**
 * Один запуск Writer.
 *
 * Аудит подтвердил окно: `checkKeyBeforeRun()` → `await ensureBibleFresh()` →
 * `setIsBusy(true)`. Второй клик в этом окне запускал второй прогон, то есть
 * второй расход токенов. Теперь занятость проверяется первой строкой, а
 * `setIsBusy(true)` ставится до любого `await` и снимается в `finally`.
 */

vi.mock('../../../utils/toast', () => ({
  showActionToast: vi.fn(),
  showError: vi.fn(),
  showInfo: vi.fn(),
  showSuccess: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { warning: vi.fn(), error: vi.fn() }) }));

function makeCtx(overrides: Record<string, unknown> = {}): RunContext {
  return {
    isBusy: false,
    checkKeyBeforeRun: vi.fn(() => true),
    setIsBusy: vi.fn(),
    setBusyAgentName: vi.fn(),
    ensureBibleFresh: vi.fn(async () => true),
    streamHandler: vi.fn(),
    emptyOutputMessage: vi.fn(() => 'пусто'),
    reportAgentError: vi.fn(),
    triggerBibleFreshnessAfterWrite: vi.fn(),
    ...overrides,
  } as unknown as RunContext;
}

/**
 * Рендер хука без DOM: `renderToStaticMarkup` выполняет тело хука и отдаёт API.
 *
 * Книга приходит аргументом, а не из селектора: на серверном рендере zustand v5
 * отдаёт `getInitialState()`, где `currentBook === null`, и проба увидела бы
 * «книги нет» вместо того состояния, которое проверяет кейс.
 */
function renderWriterRun(ctx: RunContext, currentBook: Book | null): WriterRunApi {
  const holder: { api: WriterRunApi | null } = { api: null };
  const Probe = () => {
    holder.api = useWriterRun({
      ctx,
      proposals: {} as unknown as ProposalsApi,
      book: { currentBook, activeChapter: currentBook?.chapters[0] },
      bridge: { current: null as WriterChannelBridge | null },
    });
    return null;
  };
  renderToStaticMarkup(createElement(Probe));
  if (!holder.api) throw new Error('Хук не отрендерился');
  return holder.api;
}

describe('Writer: второй клик не стартует второй прогон', () => {
  let book: Book;

  beforeEach(() => {
    stubWebStorage();
    book = useBookStore.getState().createNewBook('Книга', 'Мистика', 'Идея книги');
  });

  it('при занятости не проверяет ключ и не начинает прогон', async () => {
    const ctx = makeCtx({ isBusy: true });
    const api = renderWriterRun(ctx, book);

    await api.runWriterViaApi();
    api.handleRunWriter();

    expect(ctx.checkKeyBeforeRun).not.toHaveBeenCalled();
    expect(ctx.setIsBusy).not.toHaveBeenCalled();
    expect(ctx.ensureBibleFresh).not.toHaveBeenCalled();
  });

  it('гасит кнопку до проверки свежести Библии и снимает занятость в finally', async () => {
    const order: string[] = [];
    const ctx = makeCtx({
      setIsBusy: vi.fn((value: boolean) => order.push(`busy:${String(value)}`)),
      ensureBibleFresh: vi.fn(async () => {
        order.push('freshness');
        return false;
      }),
    });
    const api = renderWriterRun(ctx, book);

    await api.runWriterViaApi();

    // Отказ от свежести Библии — не повод оставить кнопку погашенной.
    expect(order).toEqual(['busy:true', 'freshness', 'busy:false']);
  });
});
