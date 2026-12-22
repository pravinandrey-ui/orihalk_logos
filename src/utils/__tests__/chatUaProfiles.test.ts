import { describe, expect, it } from 'vitest';
import {
  CHAT_UA_ENVIRONMENTS,
  alignCustomUserAgent,
  chatUserAgentMetadata,
  detectChatUaPlatform,
  generateChatEnvironment,
  generateChatUserAgent,
  parseChatUserAgent,
  presetChatBrowserProfile,
  userAgentForChatProfile,
} from '../chatUaProfiles';
import { normalizeChatBrowserProfile } from '../chatBrowserProfile';

describe('chatUaProfiles', () => {
  it('держит проверенные окружения, и каждое поле согласовано', () => {
    expect(CHAT_UA_ENVIRONMENTS.length).toBeGreaterThanOrEqual(5);
    expect(CHAT_UA_ENVIRONMENTS.length).toBeLessThanOrEqual(8);

    for (const env of CHAT_UA_ENVIRONMENTS) {
      const ua = generateChatUserAgent({
        platform: env.platform,
        browser: env.browser,
        version: env.chromeVersion,
        edgeVersion: env.edgeVersion,
      });
      const parsed = parseChatUserAgent(ua);
      expect(parsed.platform, env.id).toBe(env.platform);
      expect(parsed.browser, env.id).toBe(env.browser);
      for (const version of [env.chromeVersion, ...(env.edgeVersion ? [env.edgeVersion] : [])]) {
        const major = Number(version.split('.')[0]);
        expect(major, env.id).toBeGreaterThanOrEqual(131);
        expect(major, env.id).toBeLessThanOrEqual(131);
        expect(CHAT_UA_ENVIRONMENTS.some(item => item.chromeVersion === version || item.edgeVersion === version), env.id).toBe(true);
      }

      expect(env.settings.platform, env.id).toBe(env.platform === 'mac' ? 'MacIntel' : 'Win32');
      expect(env.settings.locale, env.id).toBe('ru-RU');
      expect(env.settings.languages[0], env.id).toBe('ru-RU');
      expect(env.settings.timezone, env.id).toBe('Europe/Moscow');
      expect(env.settings.screenWidth, env.id).toBeGreaterThanOrEqual(1366);
      expect(env.settings.availHeight, env.id).toBeLessThan(env.settings.screenHeight);
      expect(env.settings.colorDepth, env.id).toBe(24);
      expect(env.settings.deviceMemory, env.id).toBeGreaterThanOrEqual(8);
      if (env.platform === 'mac') {
        expect(env.settings.webglVendor, env.id).toContain('Apple');
        expect(env.settings.webglRenderer, env.id).toContain('Apple');
        expect(env.settings.webglRenderer, env.id).not.toContain('Direct3D');
      } else {
        expect(env.settings.webglRenderer, env.id).toContain('Direct3D11');
        expect(ua, env.id).toContain('Windows NT 10.0');
        expect(ua, env.id).not.toContain('Macintosh');
      }
    }
  });

  it('пресеты полные: mac — MacIntel + Apple WebGL, windows — Win32 + Intel', () => {
    for (const preset of ['windows', 'mac'] as const) {
      const profile = normalizeChatBrowserProfile(presetChatBrowserProfile(preset));
      expect(profile.preset).toBe(preset);
      expect(profile.platform).toBe(preset === 'mac' ? 'MacIntel' : 'Win32');
      expect(profile.locale).toBe('ru-RU');
      expect(profile.timezone).toBe('Europe/Moscow');
      const ua = userAgentForChatProfile(profile);
      expect(ua).toBeTruthy();
      expect(parseChatUserAgent(ua!).platform).toBe(preset);
      expect(chatUserAgentMetadata(ua!).platform).toBe(preset === 'mac' ? 'macOS' : 'Windows');
      if (preset === 'mac') {
        expect(profile.webglRenderer).toContain('Apple');
        expect(profile.webglRenderer).not.toContain('Intel');
      } else {
        expect(profile.webglRenderer).toContain('Intel');
      }
    }
  });

  it('«Как в системе» не задаёт UA, а client hints берутся из фактического UA', () => {
    const system = { ...presetChatBrowserProfile('windows'), preset: 'system' as const };
    expect(userAgentForChatProfile(system)).toBeNull();

    const chrome = generateChatUserAgent({ platform: 'windows' });
    const chromeHints = chatUserAgentMetadata(chrome);
    expect(chromeHints.brands).toContainEqual({ brand: 'Google Chrome', version: '131' });
    expect(chromeHints.fullVersion).toBe(parseChatUserAgent(chrome).version);

    const edge = generateChatUserAgent({ platform: 'mac', browser: 'edge' });
    expect(edge).toContain('Edg/');
    expect(edge).toContain('Macintosh; Intel Mac OS X 10_15_7');
    const edgeHints = chatUserAgentMetadata(edge, 'mac');
    expect(edgeHints.brands).toContainEqual({ brand: 'Microsoft Edge', version: '131' });
    expect(edgeHints.brands).not.toContainEqual({ brand: 'Google Chrome', version: '131' });
    expect(edgeHints.platform).toBe('macOS');
  });

  it('генератор окружения берёт целый профиль, а не набор случайных полей', () => {
    const first = generateChatEnvironment({ platform: 'mac' });
    const second = generateChatEnvironment({ platform: 'mac', variant: 1 });
    expect(first.preset).toBe('custom');
    expect(first.userAgent).toContain('Macintosh');
    expect(second.userAgent).not.toBe(first.userAgent);
    expect(second.screenWidth).not.toBe(first.screenWidth);
    // Оба — из списка проверенных устройств, без промежуточных комбинаций.
    expect(CHAT_UA_ENVIRONMENTS.some(env => env.id === 'macbook-pro-14' && env.settings.screenWidth === first.screenWidth)).toBe(true);
    expect(CHAT_UA_ENVIRONMENTS.some(env => env.id === 'macbook-air-intel' && env.settings.screenWidth === second.screenWidth)).toBe(true);

    const edge = generateChatEnvironment({ platform: 'windows', browser: 'edge' });
    expect(parseChatUserAgent(edge.userAgent).browser).toBe('edge');
    expect(edge.webglVendor).toContain('NVIDIA');
  });

  it('правка Platform при пресете уводит в custom и пересобирает UA + WebGL', () => {
    const edited = alignCustomUserAgent({
      ...presetChatBrowserProfile('windows'),
      platform: 'MacIntel',
    });
    expect(edited.preset).toBe('custom');
    expect(edited.platform).toBe('MacIntel');
    expect(parseChatUserAgent(edited.userAgent).platform).toBe('mac');
    expect(edited.webglRenderer).toContain('Apple');
    expect(edited.webglRenderer).not.toContain('Direct3D');

    const screenOnly = alignCustomUserAgent({
      ...presetChatBrowserProfile('windows'),
      screenWidth: 1600,
    });
    expect(screenOnly.preset).toBe('custom');
    expect(screenOnly.screenWidth).toBe(1600);
    expect(screenOnly.webglRenderer).toContain('Intel');
    expect(parseChatUserAgent(screenOnly.userAgent).platform).toBe('windows');
  });

  it('смена ОС выравнивает весь паспорт, а не только WebGL', () => {
    const windows = generateChatEnvironment({ platform: 'windows', variant: 1 });
    const mac = alignCustomUserAgent({ ...windows, platform: 'MacIntel' });
    const macEnv = CHAT_UA_ENVIRONMENTS.find(env => env.platform === 'mac' && env.browser === 'chrome')!;
    expect(mac.screenWidth).toBe(macEnv.settings.screenWidth);
    expect(mac.screenHeight).toBe(macEnv.settings.screenHeight);
    expect(mac.pixelRatio).toBe(macEnv.settings.pixelRatio);
    expect(mac.hardwareConcurrency).toBe(macEnv.settings.hardwareConcurrency);
    expect(mac.locale).toBe('ru-RU');
    expect(mac.timezone).toBe('Europe/Moscow');
    expect(mac.webglVendor).toContain('Apple');
    expect(parseChatUserAgent(mac.userAgent).platform).toBe('mac');
    // Пользователь продолжает печатать platform — значение не перетираем.
    expect(alignCustomUserAgent({ ...windows, platform: 'Mac' }).platform).toBe('Mac');
  });

  it('генератор выдаёт только версии из каталога, даже если передали чужую', () => {
    const known = new Set(
      CHAT_UA_ENVIRONMENTS.flatMap(env =>
        env.edgeVersion ? [env.chromeVersion, env.edgeVersion] : [env.chromeVersion]
      )
    );
    expect(known.size).toBeGreaterThan(0);
    for (const platform of ['windows', 'mac'] as const) {
      for (const browser of ['chrome', 'edge'] as const) {
        const ua = generateChatUserAgent({ platform, browser, version: '140.0.0.0' });
        const parsed = parseChatUserAgent(ua);
        expect(known.has(parsed.version), `${platform}/${browser}`).toBe(true);
        expect(parsed.platform).toBe(platform);
        expect(parsed.browser).toBe(browser);
      }
    }
    for (const env of CHAT_UA_ENVIRONMENTS) {
      const sameKind = CHAT_UA_ENVIRONMENTS.filter(
        item => item.platform === env.platform && item.browser === env.browser
      );
      const generated = generateChatEnvironment({
        platform: env.platform,
        browser: env.browser,
        variant: sameKind.indexOf(env),
      });
      const parsed = parseChatUserAgent(generated.userAgent);
      expect(parsed.platform).toBe(env.platform);
      expect(parsed.browser).toBe(env.browser);
      expect(parsed.chromeVersion).toBe(env.chromeVersion);
      expect(generated.screenWidth).toBe(env.settings.screenWidth);
      expect(generated.webglRenderer).toBe(env.settings.webglRenderer);
      expect(generated.locale).toBe('ru-RU');
    }
  });

  it('определяет платформу по platform, затем по UA', () => {
    expect(detectChatUaPlatform('MacIntel')).toBe('mac');
    expect(detectChatUaPlatform('Win32')).toBe('windows');
    expect(detectChatUaPlatform({ platform: '', userAgent: '', preset: 'mac' })).toBe('mac');
    expect(
      detectChatUaPlatform({
        platform: 'MacIntel',
        userAgent: generateChatUserAgent({ platform: 'windows' }),
        preset: 'windows',
      })
    ).toBe('mac');
  });
});
