import { describe, it, expect } from 'vitest';
import { buildMarkup, rebuildStrictMarkup } from '../markup';
import { splitChapters } from '../splitChapters';
import { parseFb2 } from '../parseFb2';

/**
 * «Библиотека раскладок»: реальные способы, которыми размечены рукописи.
 *
 * Тесты фиксируют не устройство парсера, а поведение на живых файлах: заголовок
 * из двух строк, стихи, диалог с тире, дневник по датам, оглавление в начале,
 * 600 глав, короткий пролог, FB2 с вложенными секциями.
 *
 * Главная проверка каждой раскладки одна: **текст не теряется**. Импорт — это
 * перенос чужой рукописи, и молча потерянная строка здесь дороже неверной
 * границы главы.
 */

const LONG = 'Слово '.repeat(60).trim();
const txt = { format: 'txt' as const };

/** Весь текст книги по главам: по нему проверяем, что ничего не потеряно. */
function allText(chapters: Array<{ text: string }>): string {
  return chapters.map(chapter => chapter.text).join('\n');
}

describe('двухстрочный заголовок', () => {
  it('«Глава 1» + «Лед и Пепел» дают одну главу с объединённым названием', () => {
    // Название стоит отдельной строкой над первой строкой текста — так размечены
    // рукописи с двухстрочным заголовком: номер строкой, имя строкой ниже.
    const text = [
      'Глава 1',
      '',
      'Лед и Пепел',
      '',
      LONG,
      '',
      'Глава 2',
      '',
      'Огонь',
      '',
      LONG,
      '',
      'Глава 3',
      '',
      'Ветер',
      '',
      LONG,
    ].join('\n');

    const { chapters } = splitChapters(text, txt);

    expect(chapters.map(chapter => chapter.title)).toEqual([
      'Глава 1. Лед и Пепел',
      'Глава 2. Огонь',
      'Глава 3. Ветер',
    ]);
    // Вторая строка стала названием, а не строкой тела: дублей нет.
    expect(chapters[0].text).not.toContain('Лед и Пепел');
    expect(chapters[0].text).toBe(LONG);
  });
});

describe('короткая глава с явным заголовком', () => {
  it('не теряет свою границу', () => {
    const text = [
      'Глава 1',
      LONG,
      '',
      'Глава 2',
      'Короткая сцена без единого лишнего слова.',
      '',
      'Глава 3',
      LONG,
    ].join('\n');

    const { chapters, warnings } = splitChapters(text, txt);

    expect(chapters).toHaveLength(3);
    expect(chapters[1].text).toBe('Короткая сцена без единого лишнего слова.');
    expect(warnings.map(item => item.code)).not.toContain('merged-empty');
  });
});

describe('стихи', () => {
  it('дают одну главу и весь текст целиком', () => {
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
    expect(allText(chapters)).toContain('третий день');
    expect(allText(chapters)).toContain('город тенью');
    expect(allText(chapters)).toContain('навсегда');
  });

  it('стихотворная рукопись из однострочных строк не падает без текста', () => {
    const text = ['Снег', '', 'Тишина', '', 'Ветер', '', 'Пепел'].join('\n');

    const { chapters } = splitChapters(text, txt);

    expect(chapters.length).toBeGreaterThan(0);
    expect(allText(chapters)).toContain('Пепел');
  });
});

describe('диалог с тире', () => {
  it('реплики не становятся заголовками', () => {
    const text = [
      'Глава 1',
      LONG,
      '',
      '— Ты вернулась, — сказал он.',
      '— Вернулась, — ответила она.',
      '— Надолго?',
      '— Навсегда.',
      '',
      LONG,
    ].join('\n');

    const { chapters } = splitChapters(text, txt);

    expect(chapters).toHaveLength(1);
    expect(allText(chapters)).toContain('— Надолго?');
    expect(allText(chapters)).toContain('— Навсегда.');
  });
});

describe('дневник по датам', () => {
  it('даты остаются главами', () => {
    const text = [
      '12 марта',
      LONG,
      '',
      '13 марта',
      LONG,
      '',
      '14 марта',
      LONG,
    ].join('\n');

    const { chapters } = splitChapters(text, txt);

    expect(chapters.map(chapter => chapter.title)).toEqual(['12 марта', '13 марта', '14 марта']);
  });
});

describe('оглавление в начале', () => {
  it('не превращается в тридцать глав и даёт предупреждение', () => {
    const lines: string[] = ['Содержание', ''];
    for (let index = 1; index <= 30; index += 1) {
      lines.push(`Глава ${index}. Название ${index} — ${index * 7}`, '');
    }
    lines.push('Глава 1', LONG);

    const { chapters, warnings } = splitChapters(lines.join('\n'), txt);

    // Оглавление — это заголовки без текста: они склеиваются, а не живут главами.
    expect(chapters.length).toBeLessThan(5);
    expect(allText(chapters)).toContain(LONG);
    expect(warnings.map(item => item.code)).toContain('merged-empty');
  });

  it('строгая пересборка оставляет только явные заголовки', () => {
    const text = ['Понедельник', '', LONG, '', 'Вторник', '', LONG, '', 'Среда', '', LONG].join('\n');
    const parsed = buildMarkup(text, txt);
    const strict = rebuildStrictMarkup(parsed.markup.paragraphs, txt);

    expect(parsed.chapters).toHaveLength(3);
    expect(strict.chapters).toHaveLength(1);
  });
});

describe('очень много глав', () => {
  it('потолок срабатывает с предупреждением, а не молча', () => {
    const lines: string[] = [];
    for (let index = 1; index <= 600; index += 1) {
      lines.push(`Глава ${index}`, LONG, '');
    }

    const { chapters, warnings } = splitChapters(lines.join('\n'), txt);

    expect(chapters).toHaveLength(500);
    const capped = warnings.find(item => item.code === 'chapters-capped');
    expect(capped).toBeTruthy();
    expect(capped?.message).toContain('100');
    // Хвост не потерян: последняя глава забирает весь остаток текста.
    expect(chapters[499].text.length).toBeGreaterThan(LONG.length);
  });
});

describe('короткий пролог', () => {
  it('остаётся отдельной главой', () => {
    const text = ['Пролог', 'Он вернулся.', '', 'Глава 1', LONG, '', 'Глава 2', LONG].join('\n');

    const { chapters } = splitChapters(text, txt);

    expect(chapters.map(chapter => chapter.title)).toEqual(['Пролог', 'Глава 1', 'Глава 2']);
    expect(chapters[0].text).toBe('Он вернулся.');
  });
});

describe('FB2 с вложенными секциями', () => {
  it('текст части не выбрасывается, а идёт началом первой главы', () => {
    const xml = [
      '<FictionBook><description><title-info><book-title>Роман</book-title></title-info></description><body>',
      '<section><title><p>Часть первая</p></title><p>Короткое вступление.</p>',
      `<section><title><p>Глава 1</p></title><p>${LONG}</p></section>`,
      `<section><title><p>Глава 2</p></title><p>${LONG}</p></section>`,
      '</section>',
      '</body></FictionBook>',
    ].join('');

    const manuscript = parseFb2(xml, { fileName: 'roman.fb2', bytes: xml.length });
    const texts = manuscript.chapters.map(chapter => chapter.text).join('\n');

    expect(manuscript.chapters).toHaveLength(2);
    expect(texts).toContain('Короткое вступление.');
    expect(manuscript.chapters[0].title).toBe('Глава 1');
  });
});
