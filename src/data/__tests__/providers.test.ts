import { describe, expect, it } from 'vitest';
import {
  canSelectModel,
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  PROVIDER_SHORT_LABELS,
} from '../providers';
import {
  DEFAULT_CURATED_MODELS,
  PROVIDER_METADATA,
} from '../../components/settings/apiProviderCatalog';
import { ROUTE_PROVIDER_LABELS } from '../../utils/stageModelRouting';

describe('PROVIDER_ORDER', () => {
  it('начинается с дешёвых источников: DeepSeek, локальная модель, OpenRouter', () => {
    expect(PROVIDER_ORDER.slice(0, 3)).toEqual(['deepseek', 'local', 'openrouter']);
  });

  it('не содержит дублей и покрыт подписями', () => {
    expect(new Set(PROVIDER_ORDER).size).toBe(PROVIDER_ORDER.length);

    for (const provider of PROVIDER_ORDER) {
      expect(PROVIDER_LABELS[provider]?.trim().length).toBeGreaterThan(0);
      expect(PROVIDER_SHORT_LABELS[provider]?.trim().length).toBeGreaterThan(0);
    }
  });

  it('покрывает ровно те источники, для которых есть метаданные', () => {
    expect([...PROVIDER_ORDER].sort()).toEqual(Object.keys(PROVIDER_METADATA).sort());
  });

  it('маршруты этапов берут короткие подписи из общего справочника', () => {
    expect(ROUTE_PROVIDER_LABELS).toEqual(PROVIDER_SHORT_LABELS);
  });
});

describe('PROVIDER_METADATA', () => {
  it('OpenRouter — обычный провайдер, без слова free в подписях', () => {
    expect(PROVIDER_METADATA.openrouter.name).toBe('OpenRouter');
    expect(PROVIDER_METADATA.openrouter.tabTitle).toBe('OpenRouter');
    // Ограничение «только бесплатные модели» снято целиком: ни в подсказке, ни
    // в подписи нет условия про `:free`.
    expect(PROVIDER_METADATA.openrouter.hint.toLowerCase()).not.toContain('бесплатн');
    expect(PROVIDER_METADATA.openrouter.hint).not.toContain(':free');
  });

  it('курируемый каталог OpenRouter содержит платные модели наравне с прочими', () => {
    const models = DEFAULT_CURATED_MODELS.openrouter;
    expect(models.length).toBeGreaterThan(0);
    // Хотя бы одна модель без суффикса `:free` — иначе список снова «только free».
    expect(models.some(model => !model.id.endsWith(':free'))).toBe(true);
    // Пометки «бесплатно» в модели больше нет: её подписывает суффикс `:free`.
    expect(models.every(model => !('isFree' in model))).toBe(true);
  });
});

describe('canSelectModel', () => {
  it('закрыт, пока источник не ответил', () => {
    expect(
      canSelectModel({ provider: 'deepseek', apiKey: 'sk-test', verified: false })
    ).toBe(false);
  });

  it('открыт после проверки — при введённом ключе', () => {
    expect(canSelectModel({ provider: 'deepseek', apiKey: 'sk-test', verified: true })).toBe(true);
    expect(canSelectModel({ provider: 'deepseek', apiKey: '   ', verified: true })).toBe(false);
  });

  it('локальной модели нужен адрес сервера, а не ключ', () => {
    expect(
      canSelectModel({ provider: 'local', apiKey: '', baseUrl: 'http://localhost:11434', verified: true })
    ).toBe(true);
    expect(canSelectModel({ provider: 'local', apiKey: '', baseUrl: '  ', verified: true })).toBe(
      false
    );
    expect(
      canSelectModel({ provider: 'local', apiKey: '', baseUrl: 'http://localhost:11434', verified: false })
    ).toBe(false);
  });

  it('снимается правкой ключа или адреса (подтверждение сбрасывается)', () => {
    const verifiedBefore = canSelectModel({
      provider: 'openrouter',
      apiKey: 'sk-or-v1-test',
      verified: true,
    });
    const verifiedAfterEdit = canSelectModel({
      provider: 'openrouter',
      apiKey: 'sk-or-v1-test-2',
      verified: true,
    });

    expect(verifiedBefore).toBe(true);
    // Правка ключа сбрасывает `verified` в модалке — без подтверждения гейт закрыт.
    expect(
      canSelectModel({ provider: 'openrouter', apiKey: 'sk-or-v1-test-2', verified: false })
    ).toBe(false);
    expect(verifiedAfterEdit).toBe(true);
  });
});
