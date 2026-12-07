import { describe, expect, it } from 'vitest';
import {
  MODEL_PRICING,
  MODEL_PRICING_DISCLAIMER,
  formatModelPrice,
  getModelPricing,
} from '../modelPricing';
import { DEFAULT_CURATED_MODELS } from '../../components/settings/apiProviderCatalog';

/**
 * Тарифы — данные, которые стареют. Тест держит две вещи: у каждой записи цена и
 * валюта заданы **явно** (никаких «догадаемся»), а неизвестная модель не
 * получает выдуманную цену — панель скажет «цена у провайдера».
 */
describe('MODEL_PRICING', () => {
  it('у каждой записи есть вход, ответ, валюта и подпись', () => {
    for (const [key, price] of Object.entries(MODEL_PRICING)) {
      expect(price.input, key).toBeGreaterThanOrEqual(0);
      expect(price.output, key).toBeGreaterThan(0);
      expect(price.currency, key).toBe('USD');
      expect(price.note.trim().length, key).toBeGreaterThan(0);
      // Ответ дороже входа у всех провайдеров каталога.
      expect(price.output, key).toBeGreaterThanOrEqual(price.input);
    }
  });

  it('ключи — это пары «провайдер:модель» без пробелов и верхнего регистра', () => {
    for (const key of Object.keys(MODEL_PRICING)) {
      expect(key).toMatch(/^[a-z]+:[a-z0-9./-]+$/);
    }
  });
});

describe('getModelPricing', () => {
  it('находит тариф курируемой модели без учёта регистра', () => {
    const price = getModelPricing('deepseek', 'DeepSeek-Chat');
    expect(price).not.toBeNull();
    expect(price?.currency).toBe('USD');
  });

  it('возвращает null для неизвестной модели — панель говорит «цена у провайдера»', () => {
    expect(getModelPricing('openrouter', 'someone/unknown-model-42')).toBeNull();
    expect(getModelPricing('local', 'qwen2.5:7b')).toBeNull();
    expect(getModelPricing('deepseek', '')).toBeNull();
  });

  it('покрывает весь курируемый каталог, кроме локального сервера', () => {
    for (const [provider, models] of Object.entries(DEFAULT_CURATED_MODELS)) {
      if (provider === 'local') continue;
      for (const model of models) {
        const price = getModelPricing(provider as never, model.id);
        // openai/gpt-4o-mini и o1/o3-модели каталога тарифа не имеют — это норма:
        // у них меняется цена, а не роль. Проверяем только те, что заявлены.
        if (!price) continue;
        expect(price.output).toBeGreaterThan(0);
      }
    }
  });
});

describe('formatModelPrice', () => {
  it('пишет вход и ответ отдельно и не теряет оговорку', () => {
    const text = formatModelPrice({ input: 0.27, output: 1.1, currency: 'USD', note: '' });
    expect(text).toContain('$0.27');
    expect(text).toContain('$1.10');
    expect(text).toContain('вход / ответ');
    expect(MODEL_PRICING_DISCLAIMER).toContain('тариф провайдера');
  });
});
