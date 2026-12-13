/**
 * Реестр бесплатных внешних чат-ботов для смешанного режима пайплайна.
 *
 * Этап с `mode: 'external'` выполняется не через наш API, а вручную: пользователь
 * копирует собранный промпт в выбранный чат и вставляет ответ обратно. Поэтому
 * здесь только метаданные: ссылка, подсказка, доступность и «какие агенты
 * раскрываются лучше всего» (`bestFor`).
 *
 * Чаты разбиты на две группы по доступности: `ru` — открываются без прокси,
 * `restricted` — требуют прокси или недоступны в регионе.
 */

/** Доступность чата: открывается напрямую или требует прокси/смены региона. */
type ChatAvailability = 'ru' | 'restricted';

export interface ExternalChat {
  id: string;
  name: string;
  url: string;
  note: string;
  /** Какие агенты лучше всего работают в этом чате. */
  bestFor: string[];
  /** Поддерживаемые языки. */
  languages: string[];
  availability: ChatAvailability;
  /** Страна владельца сервиса. */
  ownerCountry: string;
  /** Есть ли русский интерфейс. */
  russianInterface: boolean;
  /** Есть ли бесплатный тариф. */
  freeTier: boolean;
  /**
   * Ориентировочный лимит ответа чата в токенах (если известен). Помогает
   * предупредить, что длинная глава может обрезаться. Не задан — лимит неизвестен.
   */
  outputTokenLimit?: number;
}

/** Открываются напрямую, без прокси. */
const CHATS_RU: ExternalChat[] = [
  {
    id: 'giga',
    name: 'GigaChat',
    url: 'https://giga.chat',
    note: 'Бесплатно, чат-бот Сбера, русский интерфейс из коробки.',
    bestFor: ['writer', 'editor', 'outliner', 'betaReader'],
    languages: ['ru'],
    availability: 'ru',
    ownerCountry: 'РФ',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'alice',
    name: 'Алиса AI',
    url: 'https://alice.yandex.ru',
    note: 'Бесплатно, YandexGPT 5 Pro, хорош для стилистики.',
    bestFor: ['editor', 'betaReader', 'outliner'],
    languages: ['ru'],
    availability: 'ru',
    ownerCountry: 'РФ',
    russianInterface: true,
    freeTier: true,
    outputTokenLimit: 2000,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    url: 'https://chat.deepseek.com',
    note: 'Бесплатно, лучший для прозы. 1M контекст.',
    bestFor: ['writer', 'reviser', 'editor', 'outliner'],
    languages: ['ru', 'en', 'zh'],
    availability: 'ru',
    ownerCountry: 'Китай',
    russianInterface: true,
    freeTier: true,
    outputTokenLimit: 4000,
  },
  {
    id: 'qwen',
    name: 'Qwen Chat',
    url: 'https://chat.qwen.ai',
    note: 'Бесплатно, длинный контекст, поддержка русского.',
    bestFor: ['writer', 'outliner', 'bookArchitect'],
    languages: ['ru', 'en', 'zh'],
    availability: 'ru',
    ownerCountry: 'Китай',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'kimi',
    name: 'Kimi',
    url: 'https://kimi.com',
    note: 'Бесплатно, сверхдлинный контекст (2.8T параметров).',
    bestFor: ['writer', 'bookArchitect', 'reviser'],
    languages: ['ru', 'en', 'zh'],
    availability: 'ru',
    ownerCountry: 'Китай',
    russianInterface: true,
    freeTier: true,
    outputTokenLimit: 8000,
  },
  {
    id: 'chatglm',
    name: 'ChatGLM',
    url: 'https://chatglm.cn',
    note: 'Бесплатно, двуязычный (китайский/английский), без русского UI.',
    bestFor: ['outliner', 'betaReader'],
    languages: ['en', 'zh'],
    availability: 'ru',
    ownerCountry: 'Китай',
    russianInterface: false,
    freeTier: true,
  },
  {
    id: 'doubao',
    name: 'Doubao',
    url: 'https://www.doubao.com',
    note: 'Бесплатно, самый популярный в Китае, ассистент для письма.',
    bestFor: ['writer', 'editor'],
    languages: ['zh', 'en'],
    availability: 'ru',
    ownerCountry: 'Китай',
    russianInterface: false,
    freeTier: true,
  },
  {
    id: 'perplexity',
    name: 'Perplexity AI',
    url: 'https://perplexity.ai',
    note: 'Бесплатно, поиск со ссылками на источники — полезен для факт-чека.',
    bestFor: ['continuityChecker', 'critic', 'outliner'],
    languages: ['ru', 'en'],
    availability: 'ru',
    ownerCountry: 'США',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'mistral',
    name: 'Mistral Le Chat',
    url: 'https://chat.mistral.ai',
    note: 'Бесплатно, европейский чат-бот с русским интерфейсом.',
    bestFor: ['writer', 'editor', 'reviser'],
    languages: ['ru', 'en', 'fr'],
    availability: 'ru',
    ownerCountry: 'Франция',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'you',
    name: 'You.com',
    url: 'https://you.com',
    note: 'Бесплатно, поиск и несколько моделей в одном аккаунте.',
    bestFor: ['outliner', 'critic'],
    languages: ['ru', 'en'],
    availability: 'ru',
    ownerCountry: 'США',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'huggingchat',
    name: 'HuggingChat',
    url: 'https://huggingface.co/chat',
    note: 'Бесплатно, открытые модели, интерфейс только на английском.',
    bestFor: ['writer', 'outliner'],
    languages: ['en'],
    availability: 'ru',
    ownerCountry: 'США',
    russianInterface: false,
    freeTier: true,
  },
  {
    id: 'duck',
    name: 'Duck.ai',
    url: 'https://duck.ai',
    note: 'Бесплатно, приватный доступ к моделям, без русского UI.',
    bestFor: ['betaReader', 'critic'],
    languages: ['en'],
    availability: 'ru',
    ownerCountry: 'США',
    russianInterface: false,
    freeTier: true,
  },
  {
    id: 'poe',
    name: 'Poe',
    url: 'https://poe.com',
    note: 'Бесплатно, агрегатор моделей, интерфейс на английском.',
    bestFor: ['betaReader', 'outliner'],
    languages: ['en'],
    availability: 'ru',
    ownerCountry: 'США',
    russianInterface: false,
    freeTier: true,
  },
  {
    id: 'character',
    name: 'Character.AI',
    url: 'https://character.ai',
    note: 'Бесплатно, отыгрыш персонажей — полезен для бета-отзыва.',
    bestFor: ['betaReader', 'outliner'],
    languages: ['ru', 'en'],
    availability: 'ru',
    ownerCountry: 'США',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'omni',
    name: 'Omni AI',
    url: 'https://omni.ai',
    note: 'Бесплатно, российский агрегатор моделей с русским интерфейсом.',
    bestFor: ['betaReader', 'critic'],
    languages: ['ru'],
    availability: 'ru',
    ownerCountry: 'РФ',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'iskra',
    name: 'ИскраБот',
    url: 'https://iskrabot.ru',
    note: 'Бесплатно, российский бот для текстов, русский интерфейс.',
    bestFor: ['editor', 'outliner'],
    languages: ['ru'],
    availability: 'ru',
    ownerCountry: 'РФ',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'chad',
    name: 'Чад ИИ',
    url: 'https://chadgpt.ru',
    note: 'Бесплатно, русскоязычный чат-бот, открывается напрямую.',
    bestFor: ['editor', 'betaReader'],
    languages: ['ru'],
    availability: 'ru',
    ownerCountry: 'РФ',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'ded',
    name: 'ДедИИ',
    url: 'приложение',
    note: 'Бесплатное мобильное приложение, русского интерфейса хватает для правок.',
    bestFor: ['editor', 'betaReader'],
    languages: ['ru'],
    availability: 'ru',
    ownerCountry: 'РФ',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'bloha',
    name: 'Блоха',
    url: 'приложение',
    note: 'Бесплатное приложение-ассистент для текстов, без прокси.',
    bestFor: ['betaReader', 'critic'],
    languages: ['ru'],
    availability: 'ru',
    ownerCountry: 'РФ',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'mintalk',
    name: 'MINTalk',
    url: 'RuStore',
    note: 'Бесплатно, доступен в RuStore, русский интерфейс.',
    bestFor: ['betaReader', 'outliner'],
    languages: ['ru'],
    availability: 'ru',
    ownerCountry: 'РФ',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'chatty',
    name: 'Chatty',
    url: 'RuStore',
    note: 'Бесплатно, доступен в RuStore, русский интерфейс.',
    bestFor: ['betaReader', 'outliner'],
    languages: ['ru'],
    availability: 'ru',
    ownerCountry: 'РФ',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'chatbot',
    name: 'ChatBot — AI Chat',
    url: 'RuStore',
    note: 'Бесплатно, доступен в RuStore, русский интерфейс.',
    bestFor: ['betaReader', 'outliner'],
    languages: ['ru'],
    availability: 'ru',
    ownerCountry: 'РФ',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'grom',
    name: 'Grom',
    url: 'GPTunneL',
    note: 'Бесплатный бот в мессенджере GPTunneL, русский язык.',
    bestFor: ['editor', 'critic'],
    languages: ['ru'],
    availability: 'ru',
    ownerCountry: 'РФ',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    url: 'https://chat.minimax.io',
    note: 'Бесплатно, длинный контекст, русского UI нет.',
    bestFor: ['writer', 'outliner'],
    languages: ['en', 'zh'],
    availability: 'ru',
    ownerCountry: 'Китай',
    russianInterface: false,
    freeTier: true,
  },
  {
    id: 'yuanbao',
    name: 'Tencent Yuanbao',
    url: 'https://yuanbao.tencent.com',
    note: 'Бесплатно, длинный контекст, интерфейс без русского.',
    bestFor: ['writer', 'bookArchitect'],
    languages: ['en', 'zh'],
    availability: 'ru',
    ownerCountry: 'Китай',
    russianInterface: false,
    freeTier: true,
  },
  {
    id: 'afu',
    name: 'Ant Afu',
    url: 'https://afu.alipay.com',
    note: 'Бесплатно, китайский ассистент, интерфейс без русского.',
    bestFor: ['outliner', 'betaReader'],
    languages: ['zh', 'en'],
    availability: 'ru',
    ownerCountry: 'Китай',
    russianInterface: false,
    freeTier: true,
  },
];

/** Требуют корпоративного прокси или смены региона. */
const CHATS_RESTRICTED: ExternalChat[] = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    url: 'https://chat.openai.com',
    note: 'Бесплатно, эталон для прозы и редактуры, доступ через прокси.',
    bestFor: ['writer', 'editor', 'reviser', 'bookArchitect'],
    languages: ['ru', 'en'],
    availability: 'restricted',
    ownerCountry: 'США',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    url: 'https://gemini.google.com',
    note: 'Бесплатно, большой контекст, доступ только через прокси или из другого региона.',
    bestFor: ['outliner', 'critic', 'bookArchitect'],
    languages: ['ru', 'en'],
    availability: 'restricted',
    ownerCountry: 'США',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'claude',
    name: 'Claude',
    url: 'https://claude.ai',
    note: 'Бесплатно, сильная длинная проза и редактура, нужен прокси.',
    bestFor: ['writer', 'editor', 'reviser', 'betaReader'],
    languages: ['ru', 'en'],
    availability: 'restricted',
    ownerCountry: 'США',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'grok',
    name: 'Grok',
    url: 'https://grok.com',
    note: 'Бесплатно, живой поиск — годится для факт-чека, доступен через прокси.',
    bestFor: ['critic', 'continuityChecker'],
    languages: ['ru', 'en'],
    availability: 'restricted',
    ownerCountry: 'США',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'copilot',
    name: 'Microsoft Copilot',
    url: 'https://copilot.microsoft.com',
    note: 'Бесплатно, интеграция с поиском, требуется прокси.',
    bestFor: ['outliner', 'editor'],
    languages: ['ru', 'en'],
    availability: 'restricted',
    ownerCountry: 'США',
    russianInterface: true,
    freeTier: true,
  },
  {
    id: 'meta',
    name: 'Meta AI (LLaMA)',
    url: 'https://meta.ai',
    note: 'Бесплатно, открытая модель LLaMA, доступ только через прокси.',
    bestFor: ['writer', 'betaReader'],
    languages: ['en'],
    availability: 'restricted',
    ownerCountry: 'США',
    russianInterface: false,
    freeTier: true,
  },
];


/**
 * Вес агента для «применимости к прозе». Порядок выбран по тому, насколько
 * агент работает с художественным текстом: писатель и ревизор важнее
 * планировщика, а критика и проверка непрерывности — вспомогательные.
 */
const PROSE_AGENT_WEIGHTS: Record<string, number> = {
  writer: 5,
  reviser: 4,
  editor: 3,
  outliner: 2,
  bookArchitect: 2,
  betaReader: 1,
  critic: 1,
  continuityChecker: 0.5,
};

/**
 * Насколько чат пригоден для прозы: сумма весов агентов из `bestFor`.
 * Не «рейтинг сервиса», а подсказка порядка — доступность остаётся отдельным
 * ключом сортировки.
 */
export function chatProseScore(chat: ExternalChat): number {
  return chat.bestFor.reduce((sum, agentId) => sum + (PROSE_AGENT_WEIGHTS[agentId] ?? 0), 0);
}

/**
 * Порядок чатов: сначала открывающиеся без прокси, внутри — по пользе для
 * прозы, затем по имени. Один компаратор на все списки чатов.
 */
export function compareExternalChats(a: ExternalChat, b: ExternalChat): number {
  if (a.availability !== b.availability) return a.availability === 'ru' ? -1 : 1;
  const byProse = chatProseScore(b) - chatProseScore(a);
  if (byProse !== 0) return byProse;
  return a.name.localeCompare(b.name, 'ru');
}

/** Все чаты: сначала доступные напрямую, затем требующие прокси. */
export const EXTERNAL_CHATS: ExternalChat[] = [...CHATS_RU, ...CHATS_RESTRICTED];

/** Чат по умолчанию для этапов, переключённых в внешний режим. */
export const DEFAULT_EXTERNAL_CHAT_ID = 'deepseek';

/** Псевдо-id профиля для своего адреса встроенного браузера. */
export const CUSTOM_CHAT_ID = 'custom';

/**
 * Сколько чатов показывать в свёрнутом виде: любимый (или выбранный) чат и
 * первый подходящий агенту. Остальные — по кнопке «Показать все (N)».
 *
 * Живёт в реестре, а не в сборке промпта: это свойство каталога, и его
 * используют все списки чатов (диалог, «Пайплайны», мастера).
 */
export const RECOMMENDED_CHATS_COLLAPSED_COUNT = 2;

/** Чат-бот по id; для неизвестного id возвращает чат по умолчанию. */
export function getExternalChat(id: string): ExternalChat {
  return (
    EXTERNAL_CHATS.find(chat => chat.id === id) ??
    EXTERNAL_CHATS.find(chat => chat.id === DEFAULT_EXTERNAL_CHAT_ID) ??
    EXTERNAL_CHATS[0]
  );
}

/** Чаты одной группы доступности (`ru` — напрямую, `restricted` — через прокси). */
export function getChatsByAvailability(availability: ChatAvailability): ExternalChat[] {
  return EXTERNAL_CHATS.filter(chat => chat.availability === availability);
}

/** Рекомендованные для агента чаты: сначала доступные напрямую, потом через прокси. */
export function getRecommendedChats(agentId: string): ExternalChat[] {
  return EXTERNAL_CHATS.filter(chat => chat.bestFor.includes(agentId)).sort(compareExternalChats);
}

/**
 * Свёрнутый список чатов: сначала выбранный (любимый) чат, затем подходящие
 * агенту и ближайшие доступные в РФ. Длина — не больше
 * `RECOMMENDED_CHATS_COLLAPSED_COUNT`, при этом выбранный чат в списке всегда
 * присутствует: он первым идёт в приоритете.
 */
export function getCollapsedChats(
  agentId?: string,
  preferredId?: string,
  limit: number = RECOMMENDED_CHATS_COLLAPSED_COUNT
): ExternalChat[] {
  const result: ExternalChat[] = [];
  const push = (chat: ExternalChat | undefined) => {
    if (!chat || result.length >= limit) return;
    if (result.some(item => item.id === chat.id)) return;
    result.push(chat);
  };

  if (preferredId) push(EXTERNAL_CHATS.find(chat => chat.id === preferredId));
  if (agentId) {
    for (const chat of getRecommendedChats(agentId)) push(chat);
  }
  for (const chat of getChatsByAvailability('ru').slice().sort(compareExternalChats)) push(chat);
  for (const chat of getChatsByAvailability('restricted').slice().sort(compareExternalChats)) {
    push(chat);
  }

  return result;
}

/**
 * Ведёт ли чат на внешний сайт. У нескольких ботов (RuStore-приложения,
 * мессенджер) есть только подпись вместо URL — их показываем текстом.
 */
export function isChatLink(chat: ExternalChat): boolean {
  return chat.url.startsWith('https://');
}
