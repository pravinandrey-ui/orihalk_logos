import { describe, expect, it } from 'vitest';
import { extractQwenDelta, parseQwenSseBuffer } from './qwenProtocol';

describe('extractQwenDelta', () => {
  it('читает OpenAI-совместимый delta', () => {
    expect(extractQwenDelta({ choices: [{ delta: { content: 'При' } }] })).toBe('При');
    // В потоковом ответе Qwen сообщение приходит только в delta.
    expect(extractQwenDelta({ choices: [{ message: { content: 'вет' } }] })).toBe('');
  });

  it('читает Qwen-обёртку data.content', () => {
    expect(extractQwenDelta({ data: { content: 'ответ' } })).toBe('ответ');
    expect(extractQwenDelta({ content: 'plain' })).toBe('plain');
  });

  it('склеивает массив частей и игнорирует reasoning', () => {
    expect(
      extractQwenDelta({ choices: [{ delta: { content: [{ type: 'text', text: 'а' }, { text: 'б' }] } }] })
    ).toBe('аб');
    expect(extractQwenDelta({ choices: [{ delta: { content: { text: 'в' } } }] })).toBe('в');
    expect(
      extractQwenDelta({
        choices: [{ delta: { reasoning_content: 'думаю', content: 'ответ' } }],
      })
    ).toBe('ответ');
  });

  it('игнорирует reasoning по phase', () => {
    expect(extractQwenDelta({ choices: [{ delta: { phase: 'think', content: 'думаю' } }] })).toBe('');
    expect(extractQwenDelta({ choices: [{ delta: { phase: 'answer', content: 'ответ' } }] })).toBe('ответ');
    expect(extractQwenDelta({ choices: [{ delta: { phase: 'tool', content: 'tool' } }] })).toBe('');
  });

  it('возвращает пустую строку для мусора', () => {
    expect(extractQwenDelta(null)).toBe('');
    expect(extractQwenDelta({})).toBe('');
    expect(extractQwenDelta({ choices: [] })).toBe('');
  });
});

describe('parseQwenSseBuffer', () => {
  it('собирает текст и [DONE]', () => {
    const chunk = [
      'data: {"choices":[{"delta":{"content":"При"}}]}',
      '',
      'data: {"choices":[{"delta":{"content":"вет"}}]}',
      '',
      'data: [DONE]',
      '',
      '',
    ].join('\n');
    expect(parseQwenSseBuffer(chunk)).toEqual({ text: 'Привет', done: true, rest: '' });
  });

  it('поддерживает data.content и оставляет неполное событие в rest', () => {
    const chunk = 'data: {"data":{"content":"ответ"}}\n\ndata: {"choices":[{"delta":{"content":"…"';
    const parsed = parseQwenSseBuffer(chunk);
    expect(parsed.text).toBe('ответ');
    expect(parsed.done).toBe(false);
    expect(parsed.rest).toContain('…');
  });

  it('не спотыкается о служебные поля Qwen', () => {
    const chunk =
      'data: {"response_id":"r1","choices":[{"delta":{"role":"assistant","content":"текст","phase":"answer","status":"typing"}}],"usage":null}\n\n';
    expect(parseQwenSseBuffer(chunk)).toEqual({ text: 'текст', done: false, rest: '' });
  });

  it('пропускает битый JSON, не теряя остальной поток', () => {
    const chunk = 'data: not-json\n\ndata: {"content":"ок"}\n\n';
    expect(parseQwenSseBuffer(chunk)).toEqual({ text: 'ок', done: false, rest: '' });
  });
});
