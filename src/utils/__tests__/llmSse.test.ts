import { describe, it, expect } from 'vitest';
import {
  mergeUsage,
  normalizeUsage,
  parseAnthropicFrame,
  parseGeminiFrame,
  parseOpenAiFrame,
  readSseStream,
} from '../llmSse';

const encoder = new TextEncoder();
const streamOf = (chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });

/**
 * Разбор SSE-потока провайдеров.
 *
 * Кадры у вендоров разные, а смысл один: кусок текста, токены, признак живости.
 * Тесты держат именно смысл — поэтому у каждого провайдера проверяется одна и та
 * же пара «текст + usage», а не поля вендора по отдельности.
 */
describe('parseOpenAiFrame', () => {
  it('returns the delta text from choices[0].delta.content', () => {
    expect(parseOpenAiFrame({ choices: [{ delta: { content: 'На' } }] }).delta).toBe('На');
  });

  it('treats a reasoning-only frame as liveness, not as answer text', () => {
    const frame = parseOpenAiFrame({ choices: [{ delta: { reasoning_content: 'думаю' } }] });
    expect(frame.delta).toBeUndefined();
    expect(frame.heartbeat).toBe(true);
  });

  it('reports provider errors from the frame', () => {
    expect(parseOpenAiFrame({ error: { message: 'model overloaded' } }).error).toBe('model overloaded');
  });
});

describe('readSseStream', () => {
  it('keeps the trailing frame that has no final newline', async () => {
    const body = streamOf([
      'data: {"choices":[{"delta":{"content":"На"}}]}\ndata: {"choices":[{"delta":{"content":"чало"}}]}',
    ]);
    const tokens: string[] = [];
    const result = await readSseStream(body, parseOpenAiFrame, {
      onDelta: chunk => tokens.push(chunk),
    });
    expect(result.text).toBe('Начало');
    expect(tokens.join('')).toBe('Начало');
  });

  it('captures usage and stops at the [DONE] marker', async () => {
    const body = streamOf([
      'data: {"choices":[{"delta":{"content":"x"}}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":1,"completion_tokens":2,"total_tokens":3}}\n\n',
      'data: [DONE]\n\n',
    ]);
    const result = await readSseStream(body, parseOpenAiFrame);
    expect(result.text).toBe('x');
    expect(result.usage?.totalTokens).toBe(3);
  });

  it('reports liveness frames without adding them to the text', async () => {
    const body = streamOf([
      'data: {"choices":[{"delta":{"reasoning_content":"думаю"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"Готово"}}]}\n\n',
    ]);
    let beats = 0;
    const result = await readSseStream(body, parseOpenAiFrame, { onHeartbeat: () => beats++ });
    expect(result.text).toBe('Готово');
    expect(beats).toBe(1);
  });
});

describe('parseAnthropicFrame', () => {
  it('merges input tokens from message_start with output tokens from message_delta', async () => {
    const body = streamOf([
      'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":10}}}\n\n',
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Гла"}}\n\n',
      'data: {"type":"message_delta","usage":{"output_tokens":42}}\n\n',
      'data: {"type":"message_stop"}\n\n',
    ]);
    const result = await readSseStream(body, parseAnthropicFrame);
    expect(result.text).toBe('Гла');
    expect(result.usage).toEqual({ promptTokens: 10, completionTokens: 42, totalTokens: 52 });
  });

  it('treats ping as liveness and error frames as failures', async () => {
    expect(parseAnthropicFrame({ type: 'ping' }).heartbeat).toBe(true);
    expect(parseAnthropicFrame({ type: 'error', error: { message: 'overloaded' } }).error).toBe(
      'overloaded'
    );
  });
});

describe('parseGeminiFrame', () => {
  it('joins parts text and normalizes usageMetadata', async () => {
    const body = streamOf([
      'data: {"candidates":[{"content":{"parts":[{"text":"Гла"}]}}],"usageMetadata":{"promptTokenCount":7,"candidatesTokenCount":2,"totalTokenCount":9}}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"ва"}]},"finishReason":"STOP"}]}\n\n',
    ]);
    const result = await readSseStream(body, parseGeminiFrame);
    expect(result.text).toBe('Глава');
    expect(result.usage).toEqual({ promptTokens: 7, completionTokens: 2, totalTokens: 9 });
  });
});

describe('normalizeUsage / mergeUsage', () => {
  it('treats an all-zero usage as "not reported yet"', () => {
    expect(normalizeUsage({ prompt_tokens: 0, completion_tokens: 0 })).toBeUndefined();
  });

  it('does not let a partial frame lower the accumulated totals', () => {
    const first = normalizeUsage({ prompt_tokens: 10, completion_tokens: 5 });
    const second = normalizeUsage({ completion_tokens: 20 });
    expect(mergeUsage(first, second)).toEqual({
      promptTokens: 10,
      completionTokens: 20,
      totalTokens: 30,
      cachedPromptTokens: undefined,
    });
  });
});
