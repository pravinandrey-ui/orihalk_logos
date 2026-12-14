/**
 * Каталог провайдеров изображений.
 *
 * Аналогично текстовым API: у каждого провайдера свой адрес, модель и правило
 * ключа. Приложению не нужно знать, FLUX это или OpenAI Images, — оба говорят
 * на OpenAI Images (`POST /v1/images/generations`).
 */
import type { ImageProvider, ImageSettings } from '../types/api';

export interface ImageProviderInfo {
  id: ImageProvider;
  label: string;
  note: string;
  defaultBaseUrl: string;
  defaultModel: string;
  requiresKey: boolean;
  docsUrl?: string;
}

export const IMAGE_PROVIDERS: ImageProviderInfo[] = [
  {
    id: 'local',
    label: 'Локальный FLUX',
    note: 'OpenAI-совместимый сервер на этом устройстве. Ключ не нужен; FLUX.2 [klein] — быстрый вариант семейства FLUX.2.',
    defaultBaseUrl: 'http://127.0.0.1:19002',
    defaultModel: 'FLUX.2-klein-4B',
    requiresKey: false,
    docsUrl: 'https://docs.bfl.ai/flux_2/flux2_text_to_image',
  },
  {
    id: 'openai',
    label: 'OpenAI Images',
    note: 'gpt-image-1 через официальный API. Нужен ключ OpenAI.',
    defaultBaseUrl: 'https://api.openai.com',
    defaultModel: 'gpt-image-1',
    requiresKey: true,
    docsUrl: 'https://platform.openai.com/docs/guides/images',
  },
  {
    id: 'custom',
    label: 'Свой OpenAI-совместимый',
    note: 'Любой сервер с /v1/images/generations: свой прокси, облако или локальная сборка.',
    defaultBaseUrl: '',
    defaultModel: '',
    requiresKey: false,
  },
];

export function imageProviderInfo(id: ImageProvider): ImageProviderInfo {
  return IMAGE_PROVIDERS.find(provider => provider.id === id) ?? IMAGE_PROVIDERS[0];
}

/** Дефолт настроек: локальный FLUX уже работает на 19002. */
export function defaultImageSettings(): ImageSettings {
  const local = imageProviderInfo('local');
  const openai = imageProviderInfo('openai');
  return {
    provider: 'local',
    local: {
      apiKey: '',
      model: local.defaultModel,
      baseUrl: local.defaultBaseUrl,
      timeoutMs: 120_000,
    },
    openai: {
      apiKey: '',
      model: openai.defaultModel,
      baseUrl: openai.defaultBaseUrl,
      timeoutMs: 120_000,
    },
    custom: {
      apiKey: '',
      model: '',
      baseUrl: '',
      timeoutMs: 120_000,
    },
  };
}
