import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * Канал веб-обновления: стор обязан различать «воркер ещё готовится» и «канала
 * нет». Второе не может обещать фоновую подготовку — карточка показывает причину
 * и ссылку на релиз.
 *
 * Модули импортируются динамически после `vi.resetModules()`: стор подписывается
 * на журнал ошибок, и тест должен посылать ошибку в тот же экземпляр репортёра.
 */

beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function loadStore() {
  const reporter = await import('../../utils/errorReporter');
  reporter.resetErrorReporter();
  const { useUpdateStore } = await import('../useUpdateStore');
  return { useUpdateStore, reporter };
}

describe('канал обновлений', () => {
  it('без service worker причина — unsupported', async () => {
    const { useUpdateStore } = await loadStore();
    expect(useUpdateStore.getState().webChannel).toEqual({
      available: false,
      reason: 'unsupported',
    });
  });

  it('в Electron причина — десктопная сборка, даже если origin безопасен', async () => {
    vi.stubEnv('PROD', true);
    vi.stubGlobal('window', {
      location: { protocol: 'http:', hostname: 'localhost' },
      orihalkDesktop: { isDesktop: true },
    });
    vi.stubGlobal('navigator', { serviceWorker: {} });

    const { useUpdateStore } = await loadStore();
    expect(useUpdateStore.getState().webChannel).toEqual({
      available: false,
      reason: 'desktop',
    });
  });

  it('отказ регистрации service worker делает канал недоступным', async () => {
    vi.stubEnv('PROD', true);
    vi.stubGlobal('window', { location: { protocol: 'https:', hostname: 'example.com' } });
    vi.stubGlobal('navigator', {
      serviceWorker: { register: async () => undefined },
    });

    const { useUpdateStore } = await loadStore();
    const web = await import('../../utils/updates/webChannel');
    // В проде на безопасном origin канал сначала считается доступным.
    useUpdateStore.setState({ webChannel: { available: true, reason: null } });
    await web.registerWebChannel();

    expect(useUpdateStore.getState().webChannel).toEqual({
      available: false,
      reason: 'registration-failed',
    });
  });

  it('опрос не объявляет канал недоступным до ошибки регистрации', async () => {
    vi.stubEnv('PROD', true);
    vi.stubGlobal('window', { location: { protocol: 'https:', hostname: 'example.com' } });
    // Пустой список в первый миг — это ещё не «канала нет»: регистрация могла
    // просто не завершиться. Недоступность сообщает само событие регистрации.
    vi.stubGlobal('navigator', {
      serviceWorker: { getRegistrations: async () => [] },
    });

    const { useUpdateStore } = await loadStore();
    expect(useUpdateStore.getState().webChannel.available).toBe(true);

    useUpdateStore.getState().refreshWebChannel();
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(useUpdateStore.getState().webChannel.available).toBe(true);
  });
});
