import { describe, expect, it } from 'vitest';
import { defaultImageSettings, imageProviderInfo, IMAGE_PROVIDERS } from '../../data/imageProviders';

describe('imageProviders', () => {
  it('локальный FLUX — дефолт без ключа', () => {
    const settings = defaultImageSettings();
    expect(settings.provider).toBe('local');
    expect(settings.local.baseUrl).toBe('http://127.0.0.1:19002');
    expect(settings.local.model).toBe('FLUX.2-klein-4B');
    expect(imageProviderInfo('local').requiresKey).toBe(false);
    expect(imageProviderInfo('openai').requiresKey).toBe(true);
  });

  it('каталог не содержит дублей и пустых адресов', () => {
    expect(new Set(IMAGE_PROVIDERS.map(item => item.id)).size).toBe(IMAGE_PROVIDERS.length);
    for (const provider of IMAGE_PROVIDERS.filter(item => item.id !== 'custom')) {
      expect(provider.defaultBaseUrl).toMatch(/^https?:\/\//);
      expect(provider.defaultModel.length).toBeGreaterThan(0);
    }
  });
});
