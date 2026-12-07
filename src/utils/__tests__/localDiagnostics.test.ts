import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnoseLocalEndpoint } from '../localDiagnostics';

/**
 * Диагностика локального сервера: пять шагов вместо догадок.
 *
 * Браузер не объясняет отказ запроса к `localhost` — «сервер не запущен», «нет
 * заголовков CORS» и «не тот путь» дают одинаковый `TypeError`. Тесты держат
 * именно эти различия: непрозрачный повтор отделяет CORS от молчащего сервера,
 * 404 уводит в подсказку про `/v1`, а рабочая модель проходит все шаги.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const MODELS_OK = { data: [{ id: 'llama3:latest' }] };
const CHAT_OK = { choices: [{ message: { content: 'готов' } }] };

/** Маршрутизатор запросов: список моделей и пробный чат идут на разные пути. */
function fetchFor(options: {
  models?: () => Response;
  chat?: () => Response;
  cors?: boolean;
}) {
  return vi.fn(async (url: unknown, init?: RequestInit) => {
    const target = String(url);
    if (init?.mode === 'no-cors') {
      if (options.cors) return new Response(null, { status: 200 });
      throw new TypeError('Failed to fetch');
    }
    // Сервер без заголовков CORS жив, но браузер не отдаёт ответ читателю:
    // любой обычный запрос падает `TypeError`. Без этой ветки сценарий «нет
    // CORS» неотличим от рабочего сервера и шаг `reachable` зеленеет зря.
    if (options.cors) throw new TypeError('Failed to fetch');
    if (target.includes('/v1/chat/completions')) {
      return options.chat ? options.chat() : jsonResponse(CHAT_OK);
    }
    if (target.endsWith('/v1/models') || target.endsWith('/api/tags')) {
      return options.models ? options.models() : jsonResponse(MODELS_OK);
    }
    throw new Error(`unexpected request: ${target}`);
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('успешная проверка', () => {
  it('проходит все пять шагов', async () => {
    vi.stubGlobal('fetch', fetchFor({}));

    const report = await diagnoseLocalEndpoint({
      baseUrl: 'http://localhost:11434/',
      model: 'llama3:latest',
    });

    expect(report.baseUrl).toBe('http://localhost:11434');
    expect(report.steps.map(step => step.id)).toEqual([
      'url',
      'protocol',
      'reachable',
      'models',
      'chat',
    ]);
    expect(report.steps.every(step => step.status === 'ok')).toBe(true);
    expect(report.status).toBe('ok');
  });
});

describe('сервер не отвечает', () => {
  it('отличает отсутствие CORS от выключенного сервера', async () => {
    vi.stubGlobal('fetch', fetchFor({ cors: true }));

    const report = await diagnoseLocalEndpoint({ baseUrl: 'http://localhost:11434', model: 'llama3' });

    const reachable = report.steps.find(step => step.id === 'reachable');
    expect(reachable?.status).toBe('error');
    expect(reachable?.detail).toContain('CORS');
    expect(reachable?.fixId).toBe('cors');
    // Проверять модель не на чем — шаг честно пропущен, а не «успешен».
    expect(report.steps.find(step => step.id === 'chat')?.status).toBe('skip');
    expect(report.status).toBe('error');
  });

  it('называет выключенный сервер и даёт команду запуска', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    );

    const report = await diagnoseLocalEndpoint({ baseUrl: 'http://localhost:11434', model: 'llama3' });

    const reachable = report.steps.find(step => step.id === 'reachable');
    expect(reachable?.status).toBe('error');
    expect(reachable?.detail).toContain('не отвечает');
    expect(reachable?.fixId).toBe('start');
  });
});

describe('адрес и путь', () => {
  it('пустой адрес — первый шаг падает, остальные пропущены', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const report = await diagnoseLocalEndpoint({ baseUrl: '   ', model: 'llama3' });

    expect(report.steps[0].status).toBe('error');
    expect(report.steps.slice(1).every(step => step.status === 'skip')).toBe(true);
    expect(report.status).toBe('error');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('неразобранный адрес подсказывает форму записи', async () => {
    vi.stubGlobal('fetch', vi.fn());

    const report = await diagnoseLocalEndpoint({ baseUrl: 'localhost:11434', model: 'llama3' });

    expect(report.steps[0].status).toBe('error');
    expect(report.steps[0].fixId).toBe('base-path');
  });

  it('404 на обоих путях — сервер жив, но адрес не тот', async () => {
    vi.stubGlobal('fetch', fetchFor({ models: () => new Response('', { status: 404 }) }));

    const report = await diagnoseLocalEndpoint({ baseUrl: 'http://localhost:1234', model: 'llama3' });

    const reachable = report.steps.find(step => step.id === 'reachable');
    expect(reachable?.status).toBe('error');
    expect(reachable?.detail).toContain('/v1/models');
    expect(reachable?.fixId).toBe('base-path');
  });

  it('401 — сервер требует авторизацию, командой это не лечится', async () => {
    vi.stubGlobal('fetch', fetchFor({ models: () => new Response('', { status: 401 }) }));

    const report = await diagnoseLocalEndpoint({ baseUrl: 'http://localhost:8080', model: 'llama3' });

    const reachable = report.steps.find(step => step.id === 'reachable');
    expect(reachable?.status).toBe('error');
    expect(reachable?.detail).toContain('авторизацию');
    expect(reachable?.fixId).toBeNull();
  });
});

describe('модели', () => {
  it('выбранной модели нет в списке сервера — предупреждение с подсказкой', async () => {
    vi.stubGlobal('fetch', fetchFor({}));

    const report = await diagnoseLocalEndpoint({
      baseUrl: 'http://localhost:11434',
      model: 'mistral',
    });

    const models = report.steps.find(step => step.id === 'models');
    expect(models?.status).toBe('warn');
    expect(models?.detail).toContain('«mistral»');
    expect(models?.fixId).toBe('model');
    expect(report.status).toBe('warn');
  });

  it('короткое имя и тег сервера считаются одной моделью', async () => {
    vi.stubGlobal('fetch', fetchFor({}));

    const report = await diagnoseLocalEndpoint({ baseUrl: 'http://localhost:11434', model: 'llama3' });

    expect(report.steps.find(step => step.id === 'models')?.status).toBe('ok');
  });

  it('пустой список моделей — не ошибка связи, а незагруженная модель', async () => {
    vi.stubGlobal('fetch', fetchFor({ models: () => jsonResponse({ data: [] }) }));

    const report = await diagnoseLocalEndpoint({ baseUrl: 'http://localhost:11434', model: 'llama3' });

    const models = report.steps.find(step => step.id === 'models');
    expect(models?.status).toBe('warn');
    expect(models?.fixId).toBe('model');
  });
});

describe('протокол страницы', () => {
  it('HTTPS-страница и HTTP-сервер вне localhost — предупреждение', async () => {
    vi.stubGlobal('window', { location: { protocol: 'https:' } });
    vi.stubGlobal('fetch', fetchFor({}));

    const report = await diagnoseLocalEndpoint({
      baseUrl: 'http://192.168.1.7:11434',
      model: 'llama3',
    });

    const protocol = report.steps.find(step => step.id === 'protocol');
    expect(protocol?.status).toBe('warn');
    expect(protocol?.detail).toContain('HTTPS');
  });
});
