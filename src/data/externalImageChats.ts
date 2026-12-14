/**
 * Внешние чаты для генерации изображений.
 *
 * Аналог `externalChats` для текста: приложение не рисует облаком без ключа, но
 * даёт готовый промпт и ссылки на сервисы. Карточки честно помечают бесплатный
 * тариф, русский интерфейс и необходимость прокси.
 */
export type ImageChatAvailability = 'ru' | 'restricted';

export interface ExternalImageChat {
  id: string;
  name: string;
  url: string;
  note: string;
  availability: ImageChatAvailability;
  freeTier: boolean;
  russianInterface: boolean;
  supportsNegativePrompt: boolean;
  supportsAspectRatio: boolean;
}

export const EXTERNAL_IMAGE_CHATS: ExternalImageChat[] = [
  {
    id: 'chatgpt-images',
    name: 'ChatGPT Images',
    url: 'https://chatgpt.com/',
    note: 'GPT-4o/5 Images: понимает длинный промпт и правки по картинке.',
    availability: 'restricted',
    freeTier: true,
    russianInterface: true,
    supportsNegativePrompt: false,
    supportsAspectRatio: true,
  },
  {
    id: 'gemini-images',
    name: 'Gemini',
    url: 'https://gemini.google.com/',
    note: 'Imagen через Gemini: бесплатный лимит, хорошо держит композицию.',
    availability: 'restricted',
    freeTier: true,
    russianInterface: true,
    supportsNegativePrompt: false,
    supportsAspectRatio: true,
  },
  {
    id: 'midjourney',
    name: 'Midjourney',
    url: 'https://www.midjourney.com/',
    note: 'Лучшая стилизация, но нужна подписка и Discord/веб-аккаунт.',
    availability: 'restricted',
    freeTier: false,
    russianInterface: false,
    supportsNegativePrompt: true,
    supportsAspectRatio: true,
  },
  {
    id: 'ideogram',
    name: 'Ideogram',
    url: 'https://ideogram.ai/',
    note: 'Сильнее всех в тексте на изображении; есть бесплатный лимит.',
    availability: 'restricted',
    freeTier: true,
    russianInterface: false,
    supportsNegativePrompt: true,
    supportsAspectRatio: true,
  },
  {
    id: 'leonardo',
    name: 'Leonardo AI',
    url: 'https://leonardo.ai/',
    note: 'Игровые и книжные иллюстрации, много стилей и бесплатный тариф.',
    availability: 'restricted',
    freeTier: true,
    russianInterface: false,
    supportsNegativePrompt: true,
    supportsAspectRatio: true,
  },
  {
    id: 'recraft',
    name: 'Recraft',
    url: 'https://www.recraft.ai/',
    note: 'Векторные и книжные иллюстрации, аккуратная типографика.',
    availability: 'restricted',
    freeTier: true,
    russianInterface: false,
    supportsNegativePrompt: true,
    supportsAspectRatio: true,
  },
  {
    id: 'krea',
    name: 'Krea',
    url: 'https://www.krea.ai/',
    note: 'Быстрый бесплатный режим и апскейл; хорош для черновиков.',
    availability: 'restricted',
    freeTier: true,
    russianInterface: false,
    supportsNegativePrompt: true,
    supportsAspectRatio: true,
  },
  {
    id: 'playground',
    name: 'Playground',
    url: 'https://playground.com/',
    note: 'Простой редактор кадра: генерация, расширение, замена фона.',
    availability: 'restricted',
    freeTier: true,
    russianInterface: false,
    supportsNegativePrompt: true,
    supportsAspectRatio: true,
  },
  {
    id: 'bing-designer',
    name: 'Bing Image Creator',
    url: 'https://designer.microsoft.com/image-creator',
    note: 'DALL·E через Microsoft: бесплатно, но нужен аккаунт Microsoft.',
    availability: 'restricted',
    freeTier: true,
    russianInterface: true,
    supportsNegativePrompt: false,
    supportsAspectRatio: true,
  },
  {
    id: 'shedevrum',
    name: 'Шедеврум',
    url: 'https://shedevrum.ai/',
    note: 'Яндекс: русский интерфейс, бесплатная генерация по описанию.',
    availability: 'ru',
    freeTier: true,
    russianInterface: true,
    supportsNegativePrompt: false,
    supportsAspectRatio: false,
  },
  {
    id: 'kandinsky',
    name: 'Kandinsky / Fusion Brain',
    url: 'https://fusionbrain.ai/',
    note: 'Русский генератор, бесплатный тариф, есть режим стилей.',
    availability: 'ru',
    freeTier: true,
    russianInterface: true,
    supportsNegativePrompt: true,
    supportsAspectRatio: true,
  },
  {
    id: 'kling',
    name: 'Kling AI',
    url: 'https://klingai.com/',
    note: 'Изображения и видео; бесплатный лимит, интерфейс на английском.',
    availability: 'restricted',
    freeTier: true,
    russianInterface: false,
    supportsNegativePrompt: true,
    supportsAspectRatio: true,
  },
];

export function getExternalImageChat(id: string): ExternalImageChat | undefined {
  return EXTERNAL_IMAGE_CHATS.find(chat => chat.id === id);
}

export const DEFAULT_EXTERNAL_IMAGE_CHAT_ID = EXTERNAL_IMAGE_CHATS[0].id;
