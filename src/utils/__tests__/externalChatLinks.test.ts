import { describe, expect, it } from 'vitest';
import { findChatIdByHref } from '../externalChatLinks';

describe('findChatIdByHref', () => {
  it('узнаёт веб-чаты по origin и пути', () => {
    expect(findChatIdByHref('https://chat.qwen.ai/')).toBe('qwen');
    expect(findChatIdByHref('https://chat.qwen.ai/c/abc')).toBe('qwen');
    expect(findChatIdByHref('https://chat.deepseek.com/a/chat/s/1')).toBe('deepseek');
    expect(findChatIdByHref('https://huggingface.co/chat/')).toBe('huggingchat');
    expect(findChatIdByHref('https://huggingface.co/chat/conversation/1')).toBe('huggingchat');
  });

  it('не цепляет чужие страницы того же домена', () => {
    expect(findChatIdByHref('https://huggingface.co/models')).toBeNull();
    expect(findChatIdByHref('https://huggingface.co/')).toBeNull();
    expect(findChatIdByHref('https://example.com/chat.qwen.ai')).toBeNull();
  });

  it('не узнаёт не-http и приложения', () => {
    expect(findChatIdByHref('javascript:alert(1)')).toBeNull();
    expect(findChatIdByHref('file:///etc/passwd')).toBeNull();
    expect(findChatIdByHref('not a url')).toBeNull();
    expect(findChatIdByHref('RuStore')).toBeNull();
  });
});
