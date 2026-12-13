import { describe, it, expect } from 'vitest';
import { detectFormat } from '../manuscriptImport/detectFormat';
import { splitChapters } from '../manuscriptImport/splitChapters';
import { classifyHeadingLine } from '../manuscriptImport/headings';
import { parsePlain } from '../manuscriptImport/parsePlain';
import { parseHtml } from '../manuscriptImport/parseHtml';
import { parseFb2 } from '../manuscriptImport/parseFb2';
import { decodeEntities, splitHtmlSections } from '../manuscriptImport/htmlText';

/**
 * Парсер рукописи — единственное место, где чужой файл превращается в главы.
 * Проверяем правила границ (реестр заголовков, разделители, серии коротких
 * строк, отсутствие заголовков) и правки, которые пользователь делает на шаге
 * «Главы».
 *
 * `LONG` длиннее `minChapterChars` (200): иначе главы слипаются при пост-обработке
 * и тест проверял бы не то.
 */

const LONG = 'Слово '.repeat(60).trim();
const MEDIUM = 'Короткий абзац главы, которого хватает на склейку. '.repeat(5).trim();

const txt = { format: 'txt' as const };

describe('detectFormat', () => {
  it('определяет формат по расширению', () => {
    expect(detectFormat('Роман.fb2')).toBe('fb2');
    expect(detectFormat('книга.EPUB')).toBe('epub');
    expect(detectFormat('главы.md')).toBe('markdown');
    expect(detectFormat('текст.txt')).toBe('txt');
  });

  it('без расширения смотрит на содержимое', () => {
    expect(detectFormat('book', '<FictionBook xmlns="x">')).toBe('fb2');
    expect(detectFormat('book', '<!DOCTYPE html><html>')).toBe('html');
    expect(detectFormat('book', 'Просто текст')).toBe('txt');
    expect(detectFormat('book', '   ')).toBeNull();
  });
});

describe('реестр заголовков', () => {
  it('узнаёт синонимы, римские и словесные номера', () => {
    const lines = [
      'Часть первая',
      'КНИГА II',
      'Раздел 3',
      'Интерлюдия',
      'XII',
      'Chapter 4',
      'Part One',
      'Пролог',
      'Глава 12. Возвращение',
      '# Пятая',
    ];
    for (const line of lines) {
      expect(classifyHeadingLine(line, txt), line).toMatchObject({ kind: 'explicit' });
    }
  });

  it('не принимает за заголовок фразу со словом-синонимом внутри', () => {
    // Регресс: `\b` после «Вступление» делал явным заголовком обычную фразу.
    // Теперь синоним без номера и без точки не срабатывает: строка в лучшем
    // случае «короткий кандидат», а он заголовком не становится в одиночку.
    expect(classifyHeadingLine('Вступление в силу закона', txt)?.kind).not.toBe('explicit');
    expect(classifyHeadingLine('Часть денег ушла на дорогу.', txt)).toBeNull();
  });

  it('разделители — не заголовки', () => {
    for (const line of ['***', '---', '* * *']) {
      expect(classifyHeadingLine(line, txt)).toBeNull();
    }
  });
});

describe('splitChapters', () => {
  it('режет по явным заголовкам', () => {
    const text = ['Глава 1. Начало', LONG, '', 'Глава 2. Продолжение', LONG].join('\n');
    const { chapters, warnings, markup } = splitChapters(text, txt);

    expect(chapters).toHaveLength(2);
    expect(chapters[0].title).toBe('Глава 1. Начало');
    expect(chapters[1].title).toBe('Глава 2. Продолжение');
    expect(warnings).toHaveLength(0);
    // Главы — проекция марок: их ровно столько же, сколько границ.
    expect(markup.marks).toHaveLength(2);
    expect(markup.paragraphs.filter(paragraph => paragraph.heading)).toHaveLength(2);
  });

  it('разделители — разрыв сцены внутри главы, а не граница', () => {
    const text = ['Глава 1. Начало', LONG, '', '***', '', LONG, '', 'Глава 2. Конец', LONG].join('\n');
    const { chapters } = splitChapters(text, txt);

    expect(chapters).toHaveLength(2);
    // Строка разделителя сохранилась в тексте первой главы.
    expect(chapters[0].text).toContain('***');
  });

  it('без заголовков нарезает длинный текст на несколько глав', () => {
    const text = Array.from({ length: 30 }, () => `${LONG} ${LONG}`).join('\n\n');
    const { chapters, warnings } = splitChapters(text, txt);

    expect(chapters.length).toBeGreaterThan(1);
    expect(chapters[0].title).toBe('Глава 1');
    expect(warnings.map(item => item.code)).toContain('no-headings');
  });

  it('одиночная короткая строка заголовком не становится', () => {
    const text = ['Понедельник', '', LONG, '', LONG].join('\n');
    const { chapters } = splitChapters(text, txt);

    expect(chapters).toHaveLength(1);
    expect(chapters[0].text).toContain('Понедельник');
  });

  it('серия из трёх коротких строк — заголовки', () => {
    const text = [
      'Понедельник',
      '',
      LONG,
      '',
      'Вторник',
      '',
      LONG,
      '',
      'Среда',
      '',
      LONG,
    ].join('\n');
    const { chapters } = splitChapters(text, txt);

    expect(chapters.map(chapter => chapter.title)).toEqual(['Понедельник', 'Вторник', 'Среда']);
  });

  it('регресс: главы с *** и короткими абзацами дают ровно три главы', () => {
    const text = [
      'Глава 1',
      '',
      MEDIUM,
      '',
      '***',
      '',
      MEDIUM,
      '',
      'Глава 2',
      '',
      MEDIUM,
      '',
      'Глава 3',
      '',
      MEDIUM,
    ].join('\n');
    const { chapters } = splitChapters(text, txt);

    expect(chapters).toHaveLength(3);
    expect(chapters[0].text).toContain('***');
  });

  it('пустой файл — пустой результат и предупреждение', () => {
    const { chapters, warnings } = splitChapters('   \n\n', txt);
    expect(chapters).toHaveLength(0);
    expect(warnings[0].code).toBe('empty-document');
  });

  it('строгий режим отбрасывает короткие строки', () => {
    const text = ['Понедельник', '', LONG, '', 'Вторник', '', LONG, '', 'Среда', '', LONG].join('\n');
    const { chapters } = splitChapters(text, { ...txt, strict: true });

    expect(chapters).toHaveLength(1);
  });
});

describe('стихи и короткие строки', () => {
  it('многострочный блок стихов не становится заголовком и не теряет текст', () => {
    const poem = [
      'Снег идёт',
      'и не тает',
      'третий день',
      '',
      'Тишина',
      'накрывает',
      'город тенью',
      '',
      'Ветер стих',
      'у крыльца',
      'навсегда',
    ].join('\n');

    const { chapters } = splitChapters(poem, txt);

    expect(chapters).toHaveLength(1);
    expect(chapters[0].text).toContain('накрывает');
    expect(chapters[0].text).toContain('навсегда');
  });

  it('книга, где весь текст похож на заголовки, не остаётся без текста', () => {
    const text = ['Снег', '', 'Тишина', '', 'Ветер', '', 'Пепел'].join('\n');

    const { chapters } = splitChapters(text, txt);

    expect(chapters.length).toBeGreaterThan(0);
    expect(chapters.map(chapter => chapter.text).join(' ')).toContain('Пепел');
  });
});

describe('parsePlain', () => {
  it('берёт названия из заголовков и имя файла как название книги', () => {
    const text = ['# Часть первая', LONG, '', '## Вторая', LONG].join('\n');
    const manuscript = parsePlain(text, {
      fileName: 'Черновик_романа.txt',
      format: 'txt',
      bytes: text.length,
    });

    expect(manuscript.suggestedTitle).toBe('Черновик романа');
    expect(manuscript.chapters.map(chapter => chapter.title)).toEqual([
      'Часть первая',
      'Вторая',
    ]);
    expect(manuscript.chars).toBe(text.length);
    expect(manuscript.markup.marks).toHaveLength(2);
  });
});

describe('splitHtmlSections', () => {
  /**
   * Регресс импорта: заголовок и следующий за ним текст — одна секция. Пока они
   * были двумя секциями («название без текста» + «текст без названия»), `parseHtml`
   * не видел глав с названием, а EPUB (`filter(section => section.text)`) терял
   * имена глав вовсе.
   */
  it('привязывает текст к своему заголовку, а преамбулу оставляет без названия', () => {
    const html = [
      '<p>Предисловие без заголовка.</p>',
      '<h1>Первая</h1><p>Текст первой главы.</p>',
      '<h2>Вторая</h2><p>Текст второй главы.</p>',
    ].join('');

    expect(splitHtmlSections(html)).toEqual([
      { title: '', text: 'Предисловие без заголовка.' },
      { title: 'Первая', text: 'Текст первой главы.' },
      { title: 'Вторая', text: 'Текст второй главы.' },
    ]);
  });
});

describe('parseHtml', () => {
  it('режет по h1 и вырезает скрипты вместе с тегами', () => {
    const html = [
      '<html><head><title>Книга</title><script>alert(1)</script></head><body>',
      `<h1>Первая</h1><p>${LONG}</p>`,
      `<h1>Вторая</h1><p>${LONG}</p>`,
      '</body></html>',
    ].join('');

    const manuscript = parseHtml(html, { fileName: 'kniga.html', bytes: html.length });

    expect(manuscript.suggestedTitle).toBe('Книга');
    expect(manuscript.chapters.map(chapter => chapter.title)).toEqual(['Первая', 'Вторая']);
    expect(manuscript.chapters[0].text).not.toContain('alert');
    expect(manuscript.chapters[0].text).not.toContain('<p>');
  });

  it('секция с заголовком и текстом не склеивается, даже если она короткая', () => {
    const html = [
      '<h1>Титул</h1><p>Издательство.</p>',
      `<h1>Первая</h1><p>${LONG}</p>`,
      '<h1>Примечания</h1><p>Сноска.</p>',
    ].join('');

    const manuscript = parseHtml(html, { fileName: 'kniga.html', bytes: html.length });

    // Политика: заголовок — это решение автора, а не порог в 200 знаков.
    // Короткая сцена, эпиграф и примечания остаются видимыми главами.
    expect(manuscript.chapters.map(chapter => chapter.title)).toEqual([
      'Титул',
      'Первая',
      'Примечания',
    ]);
    expect(manuscript.chapters[0].text).toBe('Издательство.');
  });

  it('безымянный крошечный обрывок уходит к соседней главе', () => {
    const html = [
      `<h1>Первая</h1><p>${LONG}</p>`,
      '<p>Сноска.</p>',
      `<h1>Вторая</h1><p>${LONG}</p>`,
    ].join('');

    const manuscript = parseHtml(html, { fileName: 'kniga.html', bytes: html.length });

    expect(manuscript.chapters).toHaveLength(2);
    expect(manuscript.chapters[0].text).toContain('Сноска.');
  });
});

describe('parseFb2', () => {
  it('читает title-info и секции тела', () => {
    const xml = [
      '<FictionBook><description><title-info>',
      '<book-title>Тихий роман</book-title>',
      '<author><first-name>Анна</first-name><last-name>Петрова</last-name></author>',
      '<genre>проза</genre>',
      '</title-info></description><body>',
      `<section><title><p>Глава первая</p></title><p>${LONG}</p></section>`,
      `<section><title><p>Глава вторая</p></title><p>${LONG}</p></section>`,
      '</body></FictionBook>',
    ].join('');

    const manuscript = parseFb2(xml, { fileName: 'roman.fb2', bytes: xml.length });

    expect(manuscript.suggestedTitle).toBe('Тихий роман');
    expect(manuscript.suggestedAuthor).toBe('Анна Петрова');
    expect(manuscript.chapters.map(chapter => chapter.title)).toEqual([
      'Глава первая',
      'Глава вторая',
    ]);
  });

  it('не теряет стихи, таблицы и текст вне секций', () => {
    const xml = [
      '<FictionBook><description><title-info><book-title>Стихи</book-title></title-info></description><body>',
      `<p>Вступление. ${LONG}</p>`,
      '<section><title><p>Поэма</p></title><poem><stanza><v>Строка один</v><v>Строка два</v></stanza></poem></section>',
      '<section><title><p>Таблица</p></title><table><tr><td>А</td><td>Б</td></tr></table></section>',
      '</body></FictionBook>',
    ].join('');

    const manuscript = parseFb2(xml, { fileName: 'stihi.fb2', bytes: xml.length });
    const text = manuscript.chapters.map(chapter => chapter.text).join('\n');

    expect(text).toContain('Строка один');
    expect(text).toContain('Строка два');
    expect(text).toContain('А | Б');
    expect(text).toContain('Вступление.');
  });

  it('FB2 без тела — предупреждение, а не исключение', () => {
    const xml = '<FictionBook><description><title-info><book-title>Пусто</book-title></title-info></description></FictionBook>';
    const manuscript = parseFb2(xml, { fileName: 'pusto.fb2', bytes: xml.length });

    expect(manuscript.chapters).toHaveLength(0);
    expect(manuscript.warnings[0].code).toBe('empty-document');
  });
});

describe('decodeEntities', () => {
  it('декодирует корректные сущности и не трогает некорректные', () => {
    expect(decodeEntities('&laquo;Текст&raquo;')).toBe('«Текст»');
    expect(decodeEntities('&#1055;')).toBe('П');
    expect(decodeEntities('&#x41f;')).toBe('П');
    // Смешанная запись не должна «угадываться» как число.
    expect(decodeEntities('&#123abc;')).toBe('&#123abc;');
    expect(decodeEntities('&#xzz;')).toBe('&#xzz;');
  });
});
