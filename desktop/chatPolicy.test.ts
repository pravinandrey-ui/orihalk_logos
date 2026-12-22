import { describe, expect, it } from 'vitest';
import {
  chatPartition,
  isAllowedChatNavigation,
  isAllowedCustomChatUrl,
  resolveCustomChatTarget,
  isAllowedChatPopup,
  isAllowedExternalOpen,
  resolveChatTarget,
  classifyChatStatus } from './chatPolicy';

describe('resolveChatTarget', () => {
  it('берёт ссылку только из реестра чатов', () => {
    expect(resolveChatTarget('qwen')).toEqual({
      id: 'qwen',
      name: 'Qwen Chat',
      url: 'https://chat.qwen.ai',
    });
    expect(resolveChatTarget('deepseek')?.url).toBe('https://chat.deepseek.com');
  });

  it('не открывает приложения и неизвестные id', () => {
    expect(resolveChatTarget('ded')).toBeNull();
    expect(resolveChatTarget('bloha')).toBeNull();
    expect(resolveChatTarget('unknown')).toBeNull();
    expect(resolveChatTarget('')).toBeNull();
  });
});

describe('свой адрес', () => {
  it('пускает только https и не пускает loopback/приватные сети', () => {
    expect(isAllowedCustomChatUrl('https://chat.example.com/')).toBe(true);
    expect(isAllowedCustomChatUrl('http://chat.example.com/')).toBe(false);
    expect(isAllowedCustomChatUrl('https://localhost:32103/')).toBe(false);
    expect(isAllowedCustomChatUrl('https://127.0.0.1/')).toBe(false);
    expect(isAllowedCustomChatUrl('https://192.168.1.10/')).toBe(false);
    expect(isAllowedCustomChatUrl('https://169.254.169.254/')).toBe(false);
    expect(isAllowedCustomChatUrl('https://127.0.0.2/')).toBe(false);
    expect(isAllowedCustomChatUrl('https://100.64.0.1/')).toBe(false);
    expect(isAllowedCustomChatUrl('https://[fc00::1]/')).toBe(false);
    expect(isAllowedCustomChatUrl('https://[fe80::1]/')).toBe(false);
    expect(isAllowedCustomChatUrl('https://[::ffff:127.0.0.1]/')).toBe(false);
    expect(isAllowedCustomChatUrl('https://localhost./')).toBe(false);
    expect(isAllowedCustomChatUrl('javascript:alert(1)')).toBe(false);
  });

  it('даёт одному custom-профилю стабильное имя и URL', () => {
    const target = resolveCustomChatTarget('https://chat.example.com/a');
    expect(target).toEqual({
      id: 'custom',
      name: 'chat.example.com',
      url: 'https://chat.example.com/a',
    });
    expect(chatPartition(target!.id)).toBe('persist:orihalk-chat-custom');
  });
});

describe('chatPartition', () => {
  it('даёт стабильную постоянную партицию', () => {
    expect(chatPartition('qwen')).toBe('persist:orihalk-chat-qwen');
    expect(chatPartition('Qwen.Chat')).toBe('persist:orihalk-chat-qwenchat');
  });

  it('не принимает пустой или мусорный id', () => {
    expect(() => chatPartition('')).toThrow();
    expect(() => chatPartition('...')).toThrow();
  });

  it('ограничивает длину безопасного суффикса', () => {
    expect(chatPartition('a'.repeat(100))).toBe(`persist:orihalk-chat-${'a'.repeat(40)}`);
  });
});

describe('навигация окна чата', () => {
  it('пускает только http(s)', () => {
    expect(isAllowedChatNavigation('https://chat.qwen.ai/')).toBe(true);
    expect(isAllowedChatNavigation('http://example.com')).toBe(true);
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'about:blank', 'not a url']) {
      expect(isAllowedChatNavigation(url), url).toBe(false);
    }
  });

  it('не пускает навигацию на приватные адреса', () => {
    expect(isAllowedChatNavigation('http://192.168.1.10/')).toBe(false);
    expect(isAllowedChatNavigation('https://169.254.169.254/latest')).toBe(false);
    expect(isAllowedChatNavigation('http://[fe80::1]/')).toBe(false);
    expect(isAllowedChatNavigation('http://localhost.:32103/')).toBe(false);
  });

  it('не пускает popup на loopback, приватные сети и по http', () => {
    expect(isAllowedChatPopup('https://accounts.google.com/o/oauth2')).toBe(true);
    expect(isAllowedChatPopup('http://accounts.google.com/o/oauth2')).toBe(false);
    expect(isAllowedChatPopup('https://localhost:32103/api/books')).toBe(false);
    expect(isAllowedChatPopup('https://127.0.0.1:32103/api/books')).toBe(false);
    expect(isAllowedChatPopup('https://[::1]:32103/api/books')).toBe(false);
    expect(isAllowedChatPopup('https://169.254.169.254/latest')).toBe(false);
    expect(isAllowedChatPopup('https://[fc00::1]/')).toBe(false);
  });

  it('открывает в системном браузере только http(s)', () => {
    expect(isAllowedExternalOpen('https://chat.qwen.ai/')).toBe(true);
    expect(isAllowedExternalOpen('javascript:alert(1)')).toBe(false);
  });
});

describe('classifyChatStatus', () => {
  it('различает загрузку, вход, регион-бан и сеть', () => {
    expect(classifyChatStatus({ loading: true })).toBe('loading');
    expect(classifyChatStatus({ title: 'Sign in to Qwen', url: 'https://chat.qwen.ai/login' })).toBe('login');
    expect(classifyChatStatus({ error: 'ERR_BLOCKED_BY_RESPONSE (451)' })).toBe('region-ban');
    expect(classifyChatStatus({ error: 'ERR_CONNECTION_REFUSED (-102)' })).toBe('network');
    expect(
      classifyChatStatus({ url: 'https://www.doubao.com/security/doubao-region-ban?source=1' })
    ).toBe('region-ban');
    expect(classifyChatStatus({ title: 'ChatGPT', url: 'https://chatgpt.com/' })).toBe('loaded');
  });
});
