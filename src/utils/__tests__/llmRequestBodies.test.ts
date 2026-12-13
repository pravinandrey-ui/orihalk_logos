import { describe, it, expect } from 'vitest';
import {
  anthropicMessages,
  anthropicSystemBlock,
  type NormalizedParams,
} from '../llmRequestBodies';

/**
 * Второй cache breakpoint Anthropic.
 *
 * Anthropic кэширует только то, что помечено `cache_control`. Пока у нас был
 * один breakpoint (system), стиль книги не кэшировался вовсе: system часто
 * короче минимального кэшируемого префикса. Теперь стабильное начало задания
 * приезжает отдельным текстовым блоком с пометкой, а остальное задание — вторым
 * блоком без неё.
 */

function params(overrides: Partial<NormalizedParams> = {}): NormalizedParams {
  return {
    systemPrompt: 'SYS',
    userPrompt: '[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]\nОбъём главы: 800–1600 слов.\n\n[ПЛАН ГЛАВЫ 2]\nЧто-то происходит.',
    temperature: 0.7,
    jsonMode: false,
    ...overrides,
  };
}

describe('anthropicMessages и стабильный префикс задания', () => {
  it('без префикса оставляет одно сообщение с целым заданием', () => {
    const messages = anthropicMessages(params());

    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe('user');
    expect(messages[0].content).toBe(params().userPrompt);
  });

  it('с префиксом режет задание на два блока: кэшируемый и обычный', () => {
    const prefix = '[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]\nОбъём главы: 800–1600 слов.';
    const messages = anthropicMessages(params({ stableUserPrefix: prefix }));

    expect(messages).toHaveLength(1);
    const content = messages[0].content;
    expect(Array.isArray(content)).toBe(true);
    const blocks = content as Array<{
      type: string;
      text: string;
      cache_control?: { type: string };
    }>;
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toEqual({
      type: 'text',
      text: prefix,
      cache_control: { type: 'ephemeral' },
    });
    // cache_control только на стабильном блоке: иначе кэш «прилипал» бы к
    // изменчивому тексту главы и промахивался каждый раз.
    expect(blocks[1].cache_control).toBeUndefined();
    expect(blocks[1].text).toBe('[ПЛАН ГЛАВЫ 2]\nЧто-то происходит.');
  });

  it('не помечает кэш, если префикс не является началом задания', () => {
    // Префикс посчитан для другого агента или главы: обещать кэш, которого
    // провайдер не увидит, хуже, чем не ставить пометку.
    const messages = anthropicMessages(params({ stableUserPrefix: 'СОВСЕМ ДРУГОЕ НАЧАЛО' }));

    expect(typeof messages[0].content).toBe('string');
  });

  it('system по-прежнему помечается отдельным breakpoint', () => {
    const block = anthropicSystemBlock(params({ cacheStablePrefix: true }));

    expect(Array.isArray(block)).toBe(true);
    expect((block as Array<{ cache_control?: unknown }>)[0].cache_control).toEqual({
      type: 'ephemeral',
    });
  });
});
