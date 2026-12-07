import { describe, it, expect } from 'vitest';
import { parseInlineRuns, parseMarkupBlocks, runsToPlainText } from '../markupBlocks';

describe('parseInlineRuns', () => {
  it('разбирает марки в фрагменты с их стилями', () => {
    expect(parseInlineRuns('**жирный** и *курсив*')).toEqual([
      { kind: 'text', text: 'жирный', styles: ['bold'] },
      { kind: 'text', text: ' и ', styles: [] },
      { kind: 'text', text: 'курсив', styles: ['italic'] },
    ]);
  });

  it('поддерживает вложение марок', () => {
    const runs = parseInlineRuns('*курсив **жирный** текст*');
    const nested = runs.find(run => run.kind === 'text' && run.styles.length === 2);
    expect(nested).toBeTruthy();
    expect(nested && nested.kind === 'text' && nested.styles).toEqual(['italic', 'bold']);
  });

  it('метка сноски становится отдельным фрагментом', () => {
    expect(parseInlineRuns('слово[^2] дальше')).toEqual([
      { kind: 'text', text: 'слово', styles: [] },
      { kind: 'footnote', number: 2 },
      { kind: 'text', text: ' дальше', styles: [] },
    ]);
  });

  it('незакрытая марка остаётся текстом', () => {
    expect(parseInlineRuns('**не закрыто')).toEqual([
      { kind: 'text', text: '**не закрыто', styles: [] },
    ]);
  });

  it('рвёт строку без марок на один фрагмент', () => {
    expect(parseInlineRuns('обычный текст')).toEqual([
      { kind: 'text', text: 'обычный текст', styles: [] },
    ]);
    expect(parseInlineRuns('')).toEqual([]);
  });
});

describe('parseMarkupBlocks', () => {
  function kinds(text: string) {
    return parseMarkupBlocks(text).blocks.map(block => block.kind);
  }

  it('собирает абзацы, цитаты и списки отдельными блоками', () => {
    expect(kinds('Абзац\n\n> цитата\n\n• пункт')).toEqual(['paragraph', 'quote', 'list']);
  });

  it('разрыв сцены и иллюстрация — отдельные блоки', () => {
    expect(kinds('Текст\n* * *\n![[img:a1|Порт]]')).toEqual([
      'paragraph',
      'scene',
      'image',
    ]);
  });

  it('строка целиком из [[…]] — системный блок', () => {
    const [block] = parseMarkupBlocks('[[СИСТЕМА]]').blocks;
    expect(block.kind).toBe('system');
    expect(block.kind === 'system' && runsToPlainText(block.runs)).toBe('СИСТЕМА');
  });

  it('определения сносок не попадают в тело', () => {
    const parsed = parseMarkupBlocks('Текст[^1].\n\n[^1]: пояснение');
    expect(parsed.blocks).toHaveLength(1);
    expect(parsed.footnotes).toEqual([{ number: 1, text: 'пояснение' }]);
  });

  it('перенумеровывает сноски, не меняя исходный текст', () => {
    const text = 'Раз[^1] и три[^3].\n\n[^1]: первая\n[^3]: третья';
    const parsed = parseMarkupBlocks(text);
    expect(parsed.footnotes.map(note => note.number)).toEqual([1, 2]);
    const [paragraph] = parsed.blocks;
    const numbers =
      paragraph.kind === 'paragraph'
        ? paragraph.lines[0].flatMap(run => (run.kind === 'footnote' ? [run.number] : []))
        : [];
    expect(numbers).toEqual([1, 2]);
    // Книга не переписана: в исходной строке по-прежнему [^3].
    expect(text).toContain('[^3]');
  });

  it('с renumber: false оставляет номера как есть', () => {
    const parsed = parseMarkupBlocks('Раз[^3].\n\n[^3]: третья', { renumber: false });
    expect(parsed.footnotes.map(note => note.number)).toEqual([3]);
  });

  it('пустой текст — пустой набор блоков', () => {
    expect(parseMarkupBlocks('')).toEqual({ blocks: [], footnotes: [] });
    expect(parseMarkupBlocks(null).blocks).toEqual([]);
  });
});
