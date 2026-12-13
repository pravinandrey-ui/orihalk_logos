import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';
import { silenceConsole } from '../../test/silenceConsole';

vi.mock('../toast', () => ({
  showError: vi.fn(),
  showSuccess: vi.fn(),
}));

import { showError } from '../toast';
import { STORAGE_KEYS } from '../storageKeys';
import {
  clearErrorLog,
  getErrorLog,
  installGlobalErrorHandlers,
  reportError,
  resetErrorReporter,
  subscribeErrorLog,
} from '../errorReporter';

const showErrorMock = vi.mocked(showError);

beforeEach(() => {
  stubWebStorage();
  resetErrorReporter();
  showErrorMock.mockClear();
  // `reportError` всегда пишет в консоль — здесь это ожидаемый след, а не сигнал.
  silenceConsole();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reportError: журнал и показ', () => {
  it('пишет ошибку в журнал с кодом и местом', () => {
    reportError(new Error('Не удалось прочитать книгу'), 'projects.select-book');

    const entries = getErrorLog();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      scope: 'projects.select-book',
      message: 'Не удалось прочитать книгу',
      code: 'unknown',
    });
    expect(showErrorMock).toHaveBeenCalledWith('Не удалось прочитать книгу');
  });

  it('отмена (abort) не попадает ни в журнал, ни в тост', () => {
    reportError(Object.assign(new Error('aborted'), { name: 'AbortError' }), 'runner.attempt');

    expect(getErrorLog()).toEqual([]);
    expect(showErrorMock).not.toHaveBeenCalled();
  });

  it('silent — только журнал, без тоста', () => {
    reportError(new Error('Сбой отрисовки'), 'react.boundary.panel', { silent: true });

    expect(getErrorLog()).toHaveLength(1);
    expect(showErrorMock).not.toHaveBeenCalled();
  });

  it('одинаковые ошибки подряд не дублируются в журнале', () => {
    reportError(new Error('Один и тот же сбой'), 'workspace.run');
    reportError(new Error('Один и тот же сбой'), 'workspace.run');

    expect(getErrorLog()).toHaveLength(1);
  });

  it('журнал ограничен и отдаётся подписчикам', () => {
    const seen: number[] = [];
    const unsubscribe = subscribeErrorLog(entries => seen.push(entries.length));

    reportError(new Error('раз'), 'a');
    reportError(new Error('два'), 'b');
    unsubscribe();
    reportError(new Error('три'), 'c');

    expect(seen).toEqual([1, 2]);
    expect(getErrorLog()).toHaveLength(3);
    clearErrorLog();
    expect(getErrorLog()).toEqual([]);
  });

  it('журнал переживает перезагрузку (sessionStorage)', () => {
    reportError(new Error('Сбой перед перезагрузкой'), 'boot');
    // Ключ берём из реестра: префикс бренда — не константа в тестах.
    const raw = sessionStorage.getItem(STORAGE_KEYS.errorLog);
    expect(raw).toContain('Сбой перед перезагрузкой');
  });
});

describe('installGlobalErrorHandlers: ошибки вне React', () => {
  it('ловит unhandledrejection и ошибки окна, отписка работает', () => {
    const listeners: Record<string, Array<(event: unknown) => void>> = {};
    const fakeWindow = {
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        (listeners[type] ??= []).push(handler);
      },
      removeEventListener: (type: string, handler: (event: unknown) => void) => {
        listeners[type] = (listeners[type] ?? []).filter(item => item !== handler);
      },
    };
    vi.stubGlobal('window', fakeWindow);

    const uninstall = installGlobalErrorHandlers();

    listeners['unhandledrejection']?.forEach(handler => handler({ reason: new Error('упало в проде') }));
    listeners['error']?.forEach(handler =>
      handler({ error: new Error('сломался обработчик'), message: 'boom' })
    );

    const messages = getErrorLog().map(entry => entry.message);
    expect(messages).toContain('упало в проде');
    expect(messages).toContain('сломался обработчик');
    expect(getErrorLog().map(entry => entry.scope)).toEqual(
      expect.arrayContaining(['window.unhandledrejection', 'window.error'])
    );

    uninstall();
    expect(listeners['unhandledrejection']).toHaveLength(0);
    expect(listeners['error']).toHaveLength(0);
  });

  it('ресурсные ошибки без error/message игнорируются', () => {
    const listeners: Record<string, Array<(event: unknown) => void>> = {};
    vi.stubGlobal('window', {
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        (listeners[type] ??= []).push(handler);
      },
      removeEventListener: () => {},
    });
    installGlobalErrorHandlers();

    listeners['error']?.forEach(handler => handler({}));

    expect(getErrorLog()).toEqual([]);
    expect(showErrorMock).not.toHaveBeenCalled();
  });
});
