import { describe, it, expect } from 'vitest';
import { cleanJsonString, isJsonRepaired, parseJsonAnswer, runJsonStage } from '../jsonStage';

describe('cleanJsonString', () => {
  it('снимает markdown-обёртку и текст вокруг JSON', () => {
    const raw = 'Вот ответ:\n```json\n{"a":1}\n```\nГотово.';
    expect(cleanJsonString(raw)).toBe('{"a":1}');
  });

  it('починяет обрезанный JSON', () => {
    const raw = '```json\n{"description":"сжато","canonFacts":["факт"],"details":"лор"';
    const parsed = JSON.parse(cleanJsonString(raw)) as { description: string; canonFacts: string[] };
    expect(parsed.description).toBe('сжато');
    expect(parsed.canonFacts).toEqual(['факт']);
  });

  it('отличает починенный JSON от целого', () => {
    expect(isJsonRepaired('```json\n{"a":1}\n```')).toBe(false);
    expect(isJsonRepaired('```json\n{"a":1')).toBe(true);
    expect(isJsonRepaired('{"a":1,}')).toBe(true);
    expect(isJsonRepaired('')).toBe(false);
  });
});

describe('runJsonStage', () => {
  it('разбирает и валидирует ответ по schemaId', () => {
    const result = runJsonStage({
      raw: '```json\n{"description":"сжато","canonFacts":["факт"],"details":"лор"}\n```',
      schemaId: 'bibleCompaction',
    });
    expect(result.description).toBe('сжато');
    expect(result.canonFacts).toEqual(['факт']);
  });

  it('бросает на ответе, который не проходит схему', () => {
    expect(() =>
      runJsonStage({ raw: '{"description":123}', schemaId: 'bibleCompaction' })
    ).toThrow();
  });

  it('бросает на неизвестном schemaId', () => {
    expect(() =>
      runJsonStage({ raw: '{}', schemaId: 'нет-такой' as never })
    ).toThrow(/Неизвестная схема/);
  });

  it('parseJsonAnswer разбирает ответ внешнего чата без схемы', () => {
    const value = parseJsonAnswer('текст\n{"chapters":[]}\nхвост');
    expect(value).toEqual({ chapters: [] });
  });
});
