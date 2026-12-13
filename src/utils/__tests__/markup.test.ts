import { describe, it, expect } from 'vitest';
import {
  buildParagraphs,
  insertMark,
  marksFromParagraphs,
  moveMark,
  rebuildStrictMarkup,
  removeMark,
  renameMark,
  setBookStart,
  splitMarkInHalf,
  strictHeadings,
  toggleParagraphHeading,
  buildMarkup,
} from '../manuscriptImport/markup';
import { chaptersFromMarks, chapterTexts } from '../manuscriptImport/markupModel';
import {
  frontMatterWarning,
  manyChaptersWarning,
  postProcessMarks,
} from '../manuscriptImport/markupPostProcess';
import type { ChapterMark, MarkupParagraph } from '../manuscriptImport/types';

/**
 * Модель разметки: марки — единственный источник глав.
 *
 * Проверяем то, на чём держится шаг «Главы»: главы выводятся из марок 1:1 (иначе
 * список и текстовый режим показывали бы разное), операции правки не теряют
 * текст, а пост-обработка идемпотентна (повторный прогон не склеивает ещё раз).
 *
 * Политика склейки — решение, а не порог: глава с заголовком и непустым текстом
 * не склеивается никогда, склеиваются безымянные обрывки и пустая глава-номер.
 */

const LONG = 'Слово '.repeat(60).trim();
const txt = { format: 'txt' as const };

describe('buildParagraphs', () => {
  it('вырезает строку-заголовок в отдельный абзац даже без пустой строки', () => {
    const paragraphs = buildParagraphs(['Глава 1. Начало', 'Текст главы.', '', 'Глава 2', 'Ещё текст.'].join('\n'), txt);

    expect(paragraphs).toEqual([
      { text: 'Глава 1. Начало', heading: true },
      { text: 'Текст главы.', heading: false },
      { text: 'Глава 2', heading: true },
      { text: 'Ещё текст.', heading: false },
    ]);
  });

  it('оставляет разделитель строкой текста', () => {
    const paragraphs = buildParagraphs([LONG, '', '***', '', LONG].join('\n'), txt);

    expect(paragraphs.map(paragraph => paragraph.text)).toContain('***');
    expect(paragraphs.every(paragraph => !paragraph.heading)).toBe(true);
  });
});

describe('главы из марок', () => {
  const text = ['Глава 1. Начало', LONG, '', 'Глава 2. Конец', LONG].join('\n');

  it('не дублирует строку-заголовок в теле главы', () => {
    const paragraphs = buildParagraphs(text, txt);
    const marks = marksFromParagraphs(paragraphs);
    const chapters = chaptersFromMarks(paragraphs, marks);

    expect(chapters).toHaveLength(2);
    expect(chapters[0].title).toBe('Глава 1. Начало');
    expect(chapters[0].text).not.toContain('Глава 1. Начало');
    expect(chapters[1].text).toBe(LONG);
  });

  it('главы совпадают с разметкой, которую вернул разбор', () => {
    const parsed = buildMarkup(text, txt);

    expect(parsed.chapters).toEqual(chaptersFromMarks(parsed.markup.paragraphs, parsed.markup.marks));
    expect(chapterTexts(parsed.markup.paragraphs, parsed.markup.marks)).toHaveLength(parsed.chapters.length);
  });

  it('подставляет номер, если названия нет', () => {
    const paragraphs = buildParagraphs(LONG, txt);
    const chapters = chaptersFromMarks(paragraphs, marksFromParagraphs(paragraphs));

    expect(chapters[0].title).toBe('Глава 1');
  });
});

describe('операции над марками', () => {
  const paragraphs = buildParagraphs(
    ['Глава 1', LONG, '', 'Абзац без заголовка.', '', 'Глава 2', LONG].join('\n'),
    txt
  );
  const marks = marksFromParagraphs(paragraphs);

  it('ставит границу на абзац и не дублирует её', () => {
    const withMark = insertMark(marks, 2);
    expect(withMark).toHaveLength(marks.length + 1);
    expect(withMark.map(mark => mark.paragraph)).toEqual([0, 2, 3]);
    // Повторный клик по тому же абзацу ничего не меняет.
    expect(insertMark(withMark, 2)).toBe(withMark);
  });

  it('снимает границу и возвращает текст соседней главе', () => {
    const without = removeMark(marks, 1);
    expect(without).toHaveLength(1);
    const chapters = chaptersFromMarks(paragraphs, without);
    expect(chapters[0].text).toContain('Абзац без заголовка.');
  });

  it('не оставляет книгу без единственной марки', () => {
    const single: ChapterMark[] = [{ paragraph: 0, title: 'Глава 1', heading: false }];
    expect(removeMark(single, 0)).toBe(single);
  });

  it('переименовывает и переносит границу', () => {
    expect(renameMark(marks, 1, 'Новое имя')[1].title).toBe('Новое имя');
    const moved = moveMark(marks, 1, 4);
    expect(moved.map(mark => mark.paragraph)).toEqual([0, 4]);
  });

  it('делит главу пополам по абзацам', () => {
    const paragraphsWithBody = buildParagraphs(
      ['Глава 1', LONG, '', LONG, '', LONG].join('\n'),
      txt
    );
    const base = marksFromParagraphs(paragraphsWithBody);
    const split = splitMarkInHalf(paragraphsWithBody, base, 0);

    expect(split).toHaveLength(2);
    const chapters = chaptersFromMarks(paragraphsWithBody, split);
    expect(chapters.map(chapter => chapter.title)).toEqual(['Глава 1', 'Глава 2']);
    expect(chapters[1].text).toBe(LONG);
  });

  it('«сделать заголовком» обратимо и не теряет текст', () => {
    const markup = { paragraphs, marks };
    const headed = toggleParagraphHeading(markup, 2);
    expect(headed.paragraphs[2].heading).toBe(true);
    expect(headed.marks.some(mark => mark.paragraph === 2 && mark.heading)).toBe(true);

    const back = toggleParagraphHeading(headed, 2);
    expect(back.paragraphs[2].heading).toBe(false);
    expect(back.marks.some(mark => mark.paragraph === 2 && mark.heading)).toBe(false);
    expect(chaptersFromMarks(back.paragraphs, back.marks)[1].text).toContain('Абзац без заголовка.');
  });
});

describe('начало книги (фронт-маттер)', () => {
  const paragraphs: MarkupParagraph[] = [
    { text: 'Титул книги', heading: false },
    { text: 'Издательство', heading: false },
    { text: 'Глава 1', heading: true },
    { text: LONG, heading: false },
  ];
  const marks = marksFromParagraphs(paragraphs);

  it('абзацы выше начала книги не входят ни в одну главу', () => {
    const before = chaptersFromMarks(paragraphs, marks);
    expect(before[0].text).toContain('Титул книги');

    const started = setBookStart(marks, 2);
    expect(started).toHaveLength(1);
    expect(started[0].head).toBe(true);
    expect(chaptersFromMarks(paragraphs, started)[0].text).toBe(LONG);
  });

  it('повторный вызов снимает отметку и возвращает титул в первую главу', () => {
    const started = setBookStart(marks, 2);
    const cleared = setBookStart(started, 2);
    expect(cleared[0].head).toBeUndefined();
    expect(chaptersFromMarks(paragraphs, cleared)[0].text).toContain('Титул книги');
  });

  it('предупреждение об оглавлении появляется только без отметки', () => {
    const toc: MarkupParagraph[] = [
      { text: '1. Начало …… 5', heading: false },
      { text: '2. Разговор …… 12', heading: false },
      { text: '3. Пепел …… 20', heading: false },
      { text: 'Глава 1', heading: true },
      { text: LONG, heading: false },
    ];
    const tocMarks = marksFromParagraphs(toc);
    expect(frontMatterWarning(toc, tocMarks)?.code).toBe('front-matter');
    expect(frontMatterWarning(toc, setBookStart(tocMarks, 3))).toBeNull();
  });
});

describe('пост-обработка марок', () => {
  it('короткая глава с заголовком сохраняет границу', () => {
    const paragraphs = buildParagraphs(
      ['Глава 1', LONG, '', 'Глава 2', 'Короткая сцена.', '', 'Глава 3', LONG].join('\n'),
      txt
    );
    const processed = postProcessMarks(paragraphs, marksFromParagraphs(paragraphs), { hasHeadings: true });

    expect(processed.marks).toHaveLength(3);
    expect(chaptersFromMarks(paragraphs, processed.marks)[1].text).toBe('Короткая сцена.');
  });

  it('пустая глава-номер склеивается со следующей, названия объединяются', () => {
    const paragraphs: MarkupParagraph[] = [
      { text: 'Глава 1', heading: true },
      { text: 'Лед и Пепел', heading: true },
      { text: LONG, heading: false },
    ];
    const processed = postProcessMarks(paragraphs, marksFromParagraphs(paragraphs), { hasHeadings: true });
    const chapters = chaptersFromMarks(paragraphs, processed.marks);

    expect(chapters).toHaveLength(1);
    expect(chapters[0].title).toBe('Глава 1. Лед и Пепел');
    expect(chapters[0].text).toBe(LONG);
    expect(processed.warnings.map(item => item.code)).toContain('merged-empty');
  });

  it('безымянный обрывок уходит к предыдущей главе и идемпотентен', () => {
    const paragraphs = buildParagraphs(
      ['Глава 1', LONG, '', 'Примечания переводчика.', '', 'Глава 2', LONG].join('\n'),
      txt
    );
    const base = marksFromParagraphs(paragraphs);
    // Ставим безымянную границу на примечание: короткая и без заголовка.
    const withOrphan = insertMark(base, 2);
    const first = postProcessMarks(paragraphs, withOrphan, { hasHeadings: true });
    const second = postProcessMarks(paragraphs, first.marks, { hasHeadings: true });

    expect(first.marks).toHaveLength(2);
    expect(second.marks).toEqual(first.marks);
    expect(chaptersFromMarks(paragraphs, second.marks)[0].text).toContain('Примечания переводчика.');
  });

  it('держит потолок глав и говорит об этом', () => {
    const lines: string[] = [];
    for (let index = 1; index <= 600; index += 1) {
      lines.push(`Глава ${index}`, LONG);
    }
    const paragraphs = buildParagraphs(lines.join('\n'), txt);
    const processed = postProcessMarks(paragraphs, marksFromParagraphs(paragraphs), {
      hasHeadings: true,
    });

    expect(processed.marks.length).toBe(500);
    const capped = processed.warnings.find(item => item.code === 'chapters-capped');
    expect(capped?.message).toContain('100');
    // Ничего не потеряно: последняя глава забирает хвост текста.
    const chapters = chaptersFromMarks(paragraphs, processed.marks);
    expect(chapters).toHaveLength(500);
    expect(chapters[499].text.length).toBeGreaterThan(LONG.length);
  });
});

describe('предупреждение «много глав»', () => {
  it('появляется, когда глав много, а они крошечные', () => {
    const chapters = Array.from({ length: 30 }, (_item, index) => ({
      title: `Глава ${index + 1}`,
      text: 'Короткая строка.',
    }));
    expect(manyChaptersWarning(chapters)?.code).toBe('many-chapters');
  });

  it('молчит на нормальной книге', () => {
    const chapters = Array.from({ length: 30 }, (_item, index) => ({
      title: `Глава ${index + 1}`,
      text: 'Слово '.repeat(300).trim(),
    }));
    expect(manyChaptersWarning(chapters)).toBeNull();
    expect(manyChaptersWarning([{ title: 'Глава 1', text: 'Крошка.' }])).toBeNull();
  });
});

describe('пересборка по явным заголовкам', () => {
  const text = ['Понедельник', '', LONG, '', 'Вторник', '', LONG, '', 'Среда', '', LONG].join('\n');

  it('возвращает короткие строки в текст', () => {
    const parsed = buildMarkup(text, txt);
    expect(parsed.chapters).toHaveLength(3);

    const strict = rebuildStrictMarkup(parsed.markup.paragraphs, txt);
    expect(strict.chapters).toHaveLength(1);
    expect(strict.markup.paragraphs.some(paragraph => paragraph.text === 'Вторник')).toBe(true);
  });

  it('не считает заголовком многострочный абзац', () => {
    const paragraphs = strictHeadings([{ text: 'Пролог: длинное тело\nвторая строка', heading: true }], txt);
    expect(paragraphs[0].heading).toBe(false);
  });
});
