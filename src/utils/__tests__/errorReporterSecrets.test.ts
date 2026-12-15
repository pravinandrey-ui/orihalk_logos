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
  getErrorLog,
  reportError,
  resetErrorReporter,
} from '../errorReporter';

const SECRET = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789';
const showErrorMock = vi.mocked(showError);

beforeEach(() => {
  stubWebStorage();
  resetErrorReporter();
  showErrorMock.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reportError: секреты не уходят в вывод', () => {
  it('чистит сообщение в журнале, сессии, тосте и консоли', () => {
    const log = silenceConsole();

    reportError(new Error(`Сбой провайдера: Authorization: Bearer ${SECRET}`), 'provider.call');

    const journal = getErrorLog();
    expect(journal).toHaveLength(1);
    expect(journal[0].message).not.toContain(SECRET);
    expect(sessionStorage.getItem(STORAGE_KEYS.errorLog)).not.toContain(SECRET);
    expect(showErrorMock.mock.calls.join(' ')).not.toContain(SECRET);
    expect(log.error.mock.calls.join(' ')).not.toContain(SECRET);
    expect(journal[0].message).toContain('Сбой провайдера');
  });

  it('чистит сырую причину с заголовками перед console.error', () => {
    const log = silenceConsole();
    const cause = {
      name: 'FetchError',
      message: 'Запрос не прошёл',
      headers: { Authorization: `Bearer ${SECRET}` },
    };

    reportError(new Error('Не удалось вызвать модель'), 'runner.call', { silent: true });
    // Причина с заголовками приходит отдельным аргументом, как в llmClient.
    reportError(Object.assign(new Error('Отказ'), { cause }), 'runner.call', { silent: true });

    expect(log.error.mock.calls.join(' ')).not.toContain(SECRET);
  });

  it('переписывает уже сохранённые записи с ключом при чтении журнала', async () => {
    const { session } = stubWebStorage();
    session.setItem(
      STORAGE_KEYS.errorLog,
      JSON.stringify([
        {
          id: 'old',
          at: 1,
          code: 'network',
          message: `Сбой: apiKey: ${SECRET}`,
          scope: 'boot',
          stack: `Error: ${SECRET}\n    at boot (main.ts:1:1)`,
        },
      ])
    );
    vi.resetModules();
    const fresh = await import('../errorReporter');

    const entry = fresh.getErrorLog()[0];
    expect(entry.message).not.toContain(SECRET);
    expect(entry.stack).not.toContain(SECRET);
  });
});
