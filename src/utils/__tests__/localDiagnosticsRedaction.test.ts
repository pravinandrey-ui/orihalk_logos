import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnoseLocalEndpoint } from '../localDiagnostics';

const SECRET = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789';

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Отчёт диагностики можно скопировать в issue целиком. Ни адрес с ключом в
 * параметре, ни текст отказа провайдера не должны унести секрет с собой.
 */
describe('diagnoseLocalEndpoint: отчёт без секретов', () => {
  it('редактирует адрес и причину refusal в шагах', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown, init?: RequestInit) => {
        const target = String(url);
        if (init?.mode === 'no-cors') throw new TypeError('Failed to fetch');
        if (target.includes('/v1/chat/completions')) {
          throw new Error(`Провайдер ответил: Authorization: Bearer ${SECRET}`);
        }
        return new Response(JSON.stringify({ data: [{ id: 'llama3' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );

    const report = await diagnoseLocalEndpoint({
      baseUrl: `http://localhost:11434?api_key=${SECRET}`,
      model: 'llama3',
    });

    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(SECRET);
    expect(serialized).toContain('[REDACTED]');
  });
});
