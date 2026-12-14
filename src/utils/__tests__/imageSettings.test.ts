import { describe, expect, it } from 'vitest';
import { defaultImageSettings, imageProviderInfo, IMAGE_PROVIDERS } from '../../data/imageProviders';

describe('imageProviders', () => {
  it('не предполагает конкретную локальную модель', () => {
    const settings = defaultImageSettings();
    expect(settings.provider).toBe('local');
    expect(settings.local.baseUrl).toBe('');
    expect(settings.local.model).toBe('');
    expect(imageProviderInfo('local').requiresKey).toBe(false);
    expect(imageProviderInfo('openai').requiresKey).toBe(true);
  });

  it('каталог не содержит дублей и пустых адресов', () => {
    expect(new Set(IMAGE_PROVIDERS.map(item => item.id)).size).toBe(IMAGE_PROVIDERS.length);
    for (const provider of IMAGE_PROVIDERS.filter(item => item.id === 'openai')) {
      expect(provider.defaultBaseUrl).toMatch(/^https?:\/\//);
      expect(provider.defaultModel.length).toBeGreaterThan(0);
    }
    expect(imageProviderInfo('local').defaultBaseUrl).toBe('');
    expect(imageProviderInfo('local').defaultModel).toBe('');
  });
});
