import { describe, expect, it } from 'vitest';
import { classifyHeadingLine, stripTitleWrapper } from '../headings';
import { buildMarkup } from '../markup';

/**
 * Заголовки в обёртке (`**…**`, `__…__`, `*…*`).
 *
 * Причина теста: рукопись с «**Глава пятая: Отрасли**» распознавалась как одна
 * огромная глава — реестр видел звёздочки вместо слова «Глава». Обёртку снимаем
 * до всех проверок, но только когда она покрывает строку целиком и строка не
 * заканчивается знаком конца фразы: «**Он ушёл.**» заголовком не становится.
 */

const txt = { format: 'txt' as const };
const markdown = { format: 'markdown' as const };
/** Длиннее `minChapterChars` (200): иначе главы склеиваются при пост-обработке. */
const LONG = 'Слово '.repeat(60).trim();

describe('stripTitleWrapper', () => {
  it('снимает обёртку, покрывающую строку целиком', () => {
    expect(stripTitleWrapper('**Глава пятая: Отрасли**')).toBe('Глава пятая: Отрасли');
    expect(stripTitleWrapper('*Глава 1*')).toBe('Глава 1');
    expect(stripTitleWrapper('__ПРОЛОГ__')).toBe('ПРОЛОГ');
    expect(stripTitleWrapper('  **  Часть вторая  **  ')).toBe('Часть вторая');
  });

  it('не трогает акцент внутри строки и разделители', () => {
    expect(stripTitleWrapper('Он **ушёл** домой')).toBe('Он **ушёл** домой');
    expect(stripTitleWrapper('***')).toBe('***');
    expect(stripTitleWrapper('* * *')).toBe('* * *');
  });
});

describe('заголовки в обёртке', () => {
  it('жирное и курсивное название — явный заголовок, в названии нет маркеров', () => {
    expect(classifyHeadingLine('**Глава пятая: Отрасли**', txt)).toEqual({
      title: 'Глава пятая: Отрасли',
      kind: 'explicit',
    });
    expect(classifyHeadingLine('*Глава 1*', txt)).toEqual({ title: 'Глава 1', kind: 'explicit' });
    expect(classifyHeadingLine('__ПРОЛОГ__', txt)).toEqual({ title: 'ПРОЛОГ', kind: 'explicit' });
    // Markdown-режим тоже: глава не зависит от того, как назван файл.
    expect(classifyHeadingLine('**Глава пятая: Отрасли**', markdown)).toEqual({
      title: 'Глава пятая: Отрасли',
      kind: 'explicit',
    });
  });

  it('обёрнутая фраза с точкой — текст, а не глава', () => {
    expect(classifyHeadingLine('**Он ушёл.**', txt)).toBeNull();
    expect(classifyHeadingLine('*и всё?*', txt)).toBeNull();
    expect(classifyHeadingLine('__Он вернулся,__', markdown)).toBeNull();
  });

  it('обёрнутая длинная строка главой не становится', () => {
    const long = `**${'Слово '.repeat(30).trim()}**`;
    expect(classifyHeadingLine(long, txt)).toBeNull();
  });

  it('линейка вокруг названия снимается: TXT-выгрузка импортируется обратно', () => {
    expect(classifyHeadingLine('--- Глава 1 ---', txt)).toEqual({
      title: 'Глава 1',
      kind: 'explicit',
    });
    expect(classifyHeadingLine('=== Рассказ 1. Тихий омут ===', txt)).toEqual({
      title: 'Рассказ 1. Тихий омут',
      kind: 'explicit',
    });
    // Одна линейка без названия остаётся разделителем, а не пустой главой.
    expect(classifyHeadingLine('---', txt)).toBeNull();
    expect(classifyHeadingLine('--- ---', txt)).toBeNull();
  });

  it('разрыв сцены `* * *` остаётся разделителем', () => {
    expect(classifyHeadingLine('* * *', txt)).toBeNull();
    expect(classifyHeadingLine('***', txt)).toBeNull();
  });
});

describe('разбор рукописи с обёрнутыми заголовками', () => {
  it('жирные названия дают главы с чистым названием', () => {
    const text = [
      '**Глава пятая: Отрасли**',
      LONG,
      '',
      '**Глава шестая: Возвращение**',
      LONG,
    ].join('\n');
    const { chapters } = buildMarkup(text, txt);

    expect(chapters).toHaveLength(2);
    expect(chapters[0].title).toBe('Глава пятая: Отрасли');
    expect(chapters[1].title).toBe('Глава шестая: Возвращение');
    // Маркеры не остаются ни в названии, ни в теле главы.
    expect(chapters[0].text).not.toContain('**');
    expect(chapters[0].text).not.toContain('Глава пятая');
  });

  it('пролог в подчёркиваниях — отдельная глава', () => {
    const text = ['__ПРОЛОГ__', LONG, '', '*Глава 1*', LONG].join('\n');
    const { chapters } = buildMarkup(text, txt);

    expect(chapters.map(chapter => chapter.title)).toEqual(['ПРОЛОГ', 'Глава 1']);
  });
});
