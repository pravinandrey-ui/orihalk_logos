/**
 * Готовые, согласованные «паспорта» встроенного браузера чатов.
 *
 * Здесь нет random-сборки полей по отдельности: каждое окружение — одна
 * проверенная комбинация устройства, экрана, железа и WebGL. Из этих же записей
 * берутся пресеты и генераторы, поэтому Windows UA никогда не окажется рядом с
 * `MacIntel`, а Chrome 131 в UA совпадает с версией в client hints.
 */
import type { ChatBrowserProfile } from './chatBrowserProfile';

export type ChatUaPlatform = 'windows' | 'mac';
export type ChatUaBrowser = 'chrome' | 'edge';

export interface ChatUaEnvironment {
  id: string;
  /** Человекочитаемое имя устройства — показывается в подсказке генератора. */
  label: string;
  platform: ChatUaPlatform;
  browser: ChatUaBrowser;
  chromeVersion: string;
  /** У Edge собственный номер версии в `Edg/`, отличный от `Chrome/`. */
  edgeVersion?: string;
  settings: Omit<ChatBrowserProfile, 'preset' | 'userAgent'>;
}

const RU_LANGUAGES = ['ru-RU', 'ru', 'en-US', 'en'];

/**
 * Проверенные конфигурации: Windows 10/11 и macOS, Chrome и Edge. Версии
 * Chromium 131 — проверенное поколение, которое принимают чаты без белого экрана
 * (более новые номера в UA некоторые сервисы встречают пустой страницей);
 * `Win32`/`MacIntel` — то, что возвращает Chrome в этих ОС (на Apple Silicon
 * `navigator.platform` тоже равен `MacIntel`).
 */
export const CHAT_UA_ENVIRONMENTS: readonly ChatUaEnvironment[] = [
  {
    id: 'win11-office',
    label: 'Windows 11 · office desktop',
    platform: 'windows',
    browser: 'chrome',
    chromeVersion: '131.0.6778.86',
    settings: {
      platform: 'Win32',
      languages: [...RU_LANGUAGES],
      locale: 'ru-RU',
      timezone: 'Europe/Moscow',
      screenWidth: 1920,
      screenHeight: 1080,
      availWidth: 1920,
      availHeight: 1040,
      colorDepth: 24,
      pixelRatio: 1,
      hardwareConcurrency: 8,
      deviceMemory: 8,
      webglVendor: 'Google Inc. (Intel)',
      webglRenderer:
        'ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      doNotTrack: false,
    },
  },
  {
    id: 'win11-laptop',
    label: 'Windows 11 · ноутбук 1366×768',
    platform: 'windows',
    browser: 'chrome',
    chromeVersion: '131.0.6778.69',
    settings: {
      platform: 'Win32',
      languages: [...RU_LANGUAGES],
      locale: 'ru-RU',
      timezone: 'Europe/Moscow',
      screenWidth: 1366,
      screenHeight: 768,
      availWidth: 1366,
      availHeight: 728,
      colorDepth: 24,
      pixelRatio: 1,
      hardwareConcurrency: 4,
      deviceMemory: 8,
      webglVendor: 'Google Inc. (Intel)',
      webglRenderer:
        'ANGLE (Intel, Intel(R) HD Graphics 620 (0x00005906) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      doNotTrack: false,
    },
  },
  {
    id: 'win11-edge',
    label: 'Windows 11 · desktop c NVIDIA',
    platform: 'windows',
    browser: 'edge',
    chromeVersion: '131.0.6778.86',
    edgeVersion: '131.0.2903.86',
    settings: {
      platform: 'Win32',
      languages: [...RU_LANGUAGES],
      locale: 'ru-RU',
      timezone: 'Europe/Moscow',
      screenWidth: 2560,
      screenHeight: 1440,
      availWidth: 2560,
      availHeight: 1400,
      colorDepth: 24,
      pixelRatio: 1,
      hardwareConcurrency: 12,
      deviceMemory: 16,
      webglVendor: 'Google Inc. (NVIDIA)',
      webglRenderer:
        'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)',
      doNotTrack: false,
    },
  },
  {
    id: 'win10-home',
    label: 'Windows 10 · домашний ПК',
    platform: 'windows',
    browser: 'chrome',
    chromeVersion: '131.0.6778.86',
    settings: {
      platform: 'Win32',
      languages: [...RU_LANGUAGES],
      locale: 'ru-RU',
      timezone: 'Europe/Moscow',
      screenWidth: 1920,
      screenHeight: 1080,
      availWidth: 1920,
      availHeight: 1040,
      colorDepth: 24,
      pixelRatio: 1,
      hardwareConcurrency: 6,
      deviceMemory: 8,
      webglVendor: 'Google Inc. (Intel)',
      webglRenderer:
        'ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      doNotTrack: false,
    },
  },
  {
    id: 'macbook-pro-14',
    label: 'macOS 14 · MacBook Pro 14',
    platform: 'mac',
    browser: 'chrome',
    chromeVersion: '131.0.6778.86',
    settings: {
      platform: 'MacIntel',
      languages: [...RU_LANGUAGES],
      locale: 'ru-RU',
      timezone: 'Europe/Moscow',
      screenWidth: 1512,
      screenHeight: 982,
      availWidth: 1512,
      availHeight: 957,
      colorDepth: 24,
      pixelRatio: 2,
      hardwareConcurrency: 8,
      deviceMemory: 8,
      webglVendor: 'Google Inc. (Apple)',
      webglRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)',
      doNotTrack: false,
    },
  },
  {
    id: 'macbook-air-intel',
    label: 'macOS 14 · MacBook Air 13',
    platform: 'mac',
    browser: 'chrome',
    chromeVersion: '131.0.6778.69',
    settings: {
      platform: 'MacIntel',
      languages: [...RU_LANGUAGES],
      locale: 'ru-RU',
      timezone: 'Europe/Moscow',
      screenWidth: 1440,
      screenHeight: 900,
      availWidth: 1440,
      availHeight: 875,
      colorDepth: 24,
      pixelRatio: 2,
      hardwareConcurrency: 4,
      deviceMemory: 8,
      webglVendor: 'Google Inc. (Apple)',
      webglRenderer:
        'ANGLE (Apple, ANGLE Metal Renderer: Apple Intel Iris Plus Graphics, Unspecified Version)',
      doNotTrack: false,
    },
  },
  {
    id: 'macbook-edge',
    label: 'macOS 14 · MacBook Air c Edge',
    platform: 'mac',
    browser: 'edge',
    chromeVersion: '131.0.6778.86',
    edgeVersion: '131.0.2903.86',
    settings: {
      platform: 'MacIntel',
      languages: [...RU_LANGUAGES],
      locale: 'ru-RU',
      timezone: 'Europe/Moscow',
      screenWidth: 1440,
      screenHeight: 900,
      availWidth: 1440,
      availHeight: 875,
      colorDepth: 24,
      pixelRatio: 2,
      hardwareConcurrency: 8,
      deviceMemory: 16,
      webglVendor: 'Google Inc. (Apple)',
      webglRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)',
      doNotTrack: false,
    },
  },
];

export interface ChatUaGenerationOptions {
  platform?: ChatUaPlatform;
  browser?: ChatUaBrowser;
  /** Явно заданная версия Chrome — чтобы UA и client hints совпадали. */
  version?: string;
  edgeVersion?: string;
}

const VERSION_RE = /^\d+\.\d+\.\d+\.\d+$/;
/** Генератор не должен изобретать версии: только те, что есть в каталоге. */
const KNOWN_VERSIONS = new Set(
  CHAT_UA_ENVIRONMENTS.flatMap(env =>
    env.edgeVersion ? [env.chromeVersion, env.edgeVersion] : [env.chromeVersion]
  )
);

function versionOr(value: string | undefined, fallback: string): string {
  return value && VERSION_RE.test(value) ? value : fallback;
}

function knownVersionOr(value: string | undefined, fallback: string): string {
  return value && VERSION_RE.test(value) && KNOWN_VERSIONS.has(value) ? value : fallback;
}

function environmentFor(
  platform: ChatUaPlatform,
  browser: ChatUaBrowser | undefined,
  variant = 0
): ChatUaEnvironment {
  const samePlatform = CHAT_UA_ENVIRONMENTS.filter(item => item.platform === platform);
  const matching = browser ? samePlatform.filter(item => item.browser === browser) : [];
  const list = matching.length > 0 ? matching : samePlatform;
  const index = Math.abs(Math.trunc(variant)) % list.length;
  return list[index] ?? list[0];
}

/** UA целиком — платформа, браузер и версия всегда согласованы между собой. */
export function generateChatUserAgent(options: ChatUaGenerationOptions = {}): string {
  const platform: ChatUaPlatform = options.platform ?? 'windows';
  const browser: ChatUaBrowser = options.browser ?? 'chrome';
  const env = environmentFor(platform, browser);
  const version = knownVersionOr(options.version, env.chromeVersion);
  const platformToken =
    platform === 'mac' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'Windows NT 10.0; Win64; x64';
  const ua = `Mozilla/5.0 (${platformToken}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`;
  if (browser !== 'edge') return ua;
  return `${ua} Edg/${knownVersionOr(options.edgeVersion ?? env.edgeVersion, version)}`;
}

export interface ParsedChatUserAgent {
  platform: ChatUaPlatform | null;
  browser: ChatUaBrowser;
  /** Версия браузера: `Edg/x` для Edge, иначе `Chrome/x`. */
  version: string;
  chromeVersion: string;
}

/** Разбор нашего же UA — используется main для client hints и проверок в тестах. */
export function parseChatUserAgent(userAgent: string): ParsedChatUserAgent {
  const chrome = /Chrome\/([\d.]+)/i.exec(userAgent)?.[1] ?? '';
  const edge = /Edg\/([\d.]+)/i.exec(userAgent)?.[1] ?? '';
  let platform: ChatUaPlatform | null = null;
  if (/Macintosh|Mac OS X|MacIntel/i.test(userAgent)) platform = 'mac';
  else if (/Windows NT/i.test(userAgent)) platform = 'windows';
  return {
    platform,
    browser: edge ? 'edge' : 'chrome',
    version: edge || chrome,
    chromeVersion: chrome,
  };
}

/**
 * Платформа профиля. Смотрим на `platform`, затем на UA и preset: после правки
 * поля Platform UA пересобирается под новую ОС, а не наоборот.
 */
export function detectChatUaPlatform(
  source: string | Pick<ChatBrowserProfile, 'platform' | 'userAgent' | 'preset'>
): ChatUaPlatform {
  const platform = typeof source === 'string' ? source : source.platform;
  const ua = typeof source === 'string' ? '' : source.userAgent;
  const preset = typeof source === 'string' ? '' : source.preset;
  if (/mac/i.test(platform) || /Macintosh|Mac OS X|MacIntel/i.test(ua)) return 'mac';
  if (/win/i.test(platform) || /Windows NT/i.test(ua)) return 'windows';
  return preset === 'mac' ? 'mac' : 'windows';
}

/** UA, который main поставит для профиля. `system` ничего не подменяет. */
export function userAgentForChatProfile(profile: ChatBrowserProfile): string | null {
  if (profile.preset === 'system') return null;
  if (profile.preset === 'custom') return profile.userAgent.trim() || null;
  return generateChatUserAgent({ platform: detectChatUaPlatform(profile), browser: 'chrome' });
}

export interface ChatUaMetadata {
  brands: Array<{ brand: string; version: string }>;
  fullVersion: string;
  platform: 'Windows' | 'macOS';
  platformVersion: string;
  architecture: 'x86';
  model: string;
  mobile: boolean;
}

/** Client hints из фактического UA: `Edg/` не выдаёт себя за Google Chrome. */
export function chatUserAgentMetadata(
  userAgent: string,
  fallbackPlatform: ChatUaPlatform = 'windows'
): ChatUaMetadata {
  const parsed = parseChatUserAgent(userAgent);
  const platform = parsed.platform ?? fallbackPlatform;
  const version = versionOr(parsed.version, '131.0.6778.86');
  const major = version.split('.')[0];
  return {
    brands:
      parsed.browser === 'edge'
        ? [
            { brand: 'Chromium', version: major },
            { brand: 'Microsoft Edge', version: major },
          ]
        : [
            { brand: 'Chromium', version: major },
            { brand: 'Google Chrome', version: major },
          ],
    fullVersion: version,
    platform: platform === 'mac' ? 'macOS' : 'Windows',
    platformVersion: platform === 'mac' ? '14.0.0' : '10.0.0',
    architecture: 'x86',
    model: '',
    mobile: false,
  };
}

function cloneSettings(env: ChatUaEnvironment): ChatUaEnvironment['settings'] {
  return { ...env.settings, languages: [...env.settings.languages] };
}

/** Окружение без `platform`: пользователь может ещё печатать это поле. */
function environmentExceptPlatform(env: ChatUaEnvironment) {
  const { platform: _platform, ...rest } = cloneSettings(env);
  return rest;
}

/** Полный профиль пресета: все поля сразу, без «Win32 + Mac WebGL». */
export function presetChatBrowserProfile(preset: 'windows' | 'mac'): ChatBrowserProfile {
  const env = environmentFor(preset, 'chrome');
  return { preset, userAgent: '', ...cloneSettings(env) };
}

/** Целостное окружение из одного проверенного устройства. */
export function generateChatEnvironment(
  options: ChatUaGenerationOptions & { variant?: number } = {}
): ChatBrowserProfile {
  const platform = options.platform ?? 'windows';
  const env = environmentFor(platform, options.browser, options.variant ?? 0);
  return {
    preset: 'custom',
    userAgent: generateChatUserAgent({
      platform,
      browser: options.browser ?? env.browser,
      version: env.chromeVersion,
      edgeVersion: env.edgeVersion,
    }),
    ...cloneSettings(env),
  };
}

/**
 * Пользователь поправил поле окружения при выбранном пресете: переводим профиль
 * в `custom` и пересобираем UA под новую платформу, чтобы не осталось паспорта
 * «Windows UA + MacIntel».
 */
export function alignCustomUserAgent(profile: ChatBrowserProfile): ChatBrowserProfile {
  const platform = detectChatUaPlatform(profile);
  const parsed = parseChatUserAgent(profile.userAgent);
  const previousPlatform =
    parsed.platform ?? (profile.preset === 'mac' ? 'mac' : profile.preset === 'windows' ? 'windows' : null);
  // Сменили ОС — берём и рендерер из mac-профиля: иначе `MacIntel`
  // останется рядом с `ANGLE (Intel … D3D11)`.
  const swapped =
    previousPlatform && previousPlatform !== platform
      ? environmentFor(platform, parsed.browser)
      : null;
  return {
    ...profile,
    // Смена ОС — это смена всего паспорта: иначе MacIntel останется рядом с
    // windows-экраном и Direct3D-рендерером. Значения, которые пользователь
    // правил намеренно (например, ширину экрана), перетирает только смена ОС.
    ...(swapped ? environmentExceptPlatform(swapped) : {}),
    preset: 'custom',
    // Поле platform не трогаем: пользователь может ещё печатать это значение.
    userAgent: generateChatUserAgent({ platform, browser: parsed.browser }),
  };
}
