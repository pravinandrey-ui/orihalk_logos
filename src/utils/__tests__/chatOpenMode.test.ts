import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHAT_DOCK_DEFAULT_WIDTH,
  CHAT_DOCK_MAX_WIDTH,
  CHAT_DOCK_MIN_WIDTH,
  clampChatDockWidth,
  defaultChatOpenMode,
  normalizeChatOpenMode,
  resolveChatOpenMode,
} from '../chatOpenMode';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('chatOpenMode', () => {
  it('нормализует режим терпимо', () => {
    expect(normalizeChatOpenMode('external')).toBe('external');
    expect(normalizeChatOpenMode('internal')).toBe('internal');
    expect(normalizeChatOpenMode('broken')).toBe('internal');
    expect(normalizeChatOpenMode(undefined)).toBe('internal');
  });

  it('в браузере без моста всегда external', () => {
    expect(defaultChatOpenMode()).toBe('external');
    expect(resolveChatOpenMode('internal')).toBe('external');
    expect(resolveChatOpenMode(undefined, 'internal')).toBe('external');
  });

  it('в desktop учитывает настройку и разовое переопределение', () => {
    vi.stubGlobal('window', { orihalkDesktop: {} });
    expect(defaultChatOpenMode()).toBe('internal');
    expect(resolveChatOpenMode('external')).toBe('external');
    expect(resolveChatOpenMode('internal')).toBe('internal');
    expect(resolveChatOpenMode('external', 'internal')).toBe('internal');
    expect(resolveChatOpenMode('internal', 'external')).toBe('external');
  });

  it('зажимает ширину дока', () => {
    expect(clampChatDockWidth(undefined)).toBe(CHAT_DOCK_DEFAULT_WIDTH);
    expect(clampChatDockWidth(10)).toBe(CHAT_DOCK_MIN_WIDTH);
    expect(clampChatDockWidth(10_000)).toBe(CHAT_DOCK_MAX_WIDTH);
    expect(clampChatDockWidth(512.4)).toBe(512);
  });
});
