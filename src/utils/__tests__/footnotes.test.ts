import { describe, it, expect } from 'vitest';
import {
  removeFootnotes,
  removeFootnote,
  updateFootnoteText,
  attachFootnoteAt,
  countFootnotes,
  formatFootnoteLine,
  hasFootnotes,
  insertFootnote,
  nextFootnoteNumber,
  parseFootnoteLine,
  parseFootnotes,
  renumberFootnotes,
  stripFootnoteRefs,
} from '../footnotes';

describe('parseFootnotes', () => {
  it('отделяет определения от тела и собирает метки по порядку', () => {
    const parsed = parseFootnotes('Первая[^2] строка.\n\nВторая[^1].\n\n[^2]: о сноске\n[^1]: другая');
    expect(parsed.body).toBe('Первая[^2] строка.\n\nВторая[^1].\n');
    expect(parsed.footnotes).toEqual([
      { number: 2, text: 'о сноске' },
      { number: 1, text: 'другая' },
    ]);
    // Порядок меток — порядок появления, а не определений.
    expect(parsed.references).toEqual([2, 1]);
  });

  it('пустой текст — пустая глава', () => {
    expect(parseFootnotes('')).toEqual({ body: '', footnotes: [], references: [] });
    expect(parseFootnotes(null).footnotes).toEqual([]);
  });

  it('строка-определение и строка-текст различаются', () => {
    expect(parseFootnoteLine('[^3]: пояснение')).toBe(3);
    expect(parseFootnoteLine('обычный [^3] абзац')).toBeNull();
    expect(formatFootnoteLine(3, ' строка\nвторая ')).toBe('[^3]: строка вторая');
    expect(formatFootnoteLine(3, '')).toBe('[^3]:');
  });
});

describe('countFootnotes', () => {
  it('считает определения, а не метки', () => {
    expect(countFootnotes('Текст[^1] и [^1] снова.\n\n[^1]: пояснение')).toBe(1);
    expect(countFootnotes('[^1]: a\n[^4]: b')).toBe(2);
    expect(countFootnotes('без сносок')).toBe(0);
    expect(countFootnotes(null)).toBe(0);
  });

  it('hasFootnotes видит и метки, и определения', () => {
    expect(hasFootnotes('текст[^2]')).toBe(true);
    expect(hasFootnotes('[^1]: только определение')).toBe(true);
    expect(hasFootnotes('просто текст')).toBe(false);
  });
});

describe('renumberFootnotes', () => {
  it('убирает дырки: «1, 3» становится «1, 2»', () => {
    const text = 'Раз[^1] и три[^3].\n\n[^1]: первая\n[^3]: третья';
    const result = renumberFootnotes(text);
    expect(result).toContain('Раз[^1] и три[^2].');
    expect(result).toContain('[^1]: первая');
    expect(result).toContain('[^2]: третья');
    expect(result).not.toContain('[^3]');
  });

  it('нумерует по порядку первого упоминания, а не по номерам определений', () => {
    const text = 'Второй[^7] и первый[^2].\n\n[^2]: два\n[^7]: семь';
    const result = renumberFootnotes(text);
    expect(result).toContain('Второй[^1] и первый[^2].');
    expect(result).toContain('[^1]: семь');
    expect(result).toContain('[^2]: два');
  });

  it('сноске без ссылки оставляет номер в конце', () => {
    const text = 'Текст[^1].\n\n[^1]: первая\n[^5]: сирота';
    const result = renumberFootnotes(text);
    expect(result).toContain('[^2]: сирота');
  });

  it('текст без сносок возвращается как есть', () => {
    const text = 'Обычный текст без сносок';
    expect(renumberFootnotes(text)).toBe(text);
    expect(renumberFootnotes(null)).toBe('');
  });
});

describe('nextFootnoteNumber', () => {
  it('берёт номер на единицу больше максимального в тексте', () => {
    expect(nextFootnoteNumber('Тут[^1] и там[^7].')).toBe(8);
    expect(nextFootnoteNumber('Тут[^1] и снова[^1].')).toBe(2);
  });

  it('пропуск в нумерации не мешает: дырки лечит renumberFootnotes', () => {
    expect(nextFootnoteNumber('[^3]: третья')).toBe(4);
  });

  it('пустой текст — первая сноска', () => {
    expect(nextFootnoteNumber('')).toBe(1);
    expect(nextFootnoteNumber(null)).toBe(1);
  });
});

describe('insertFootnote', () => {
  it('ставит метку и пустое определение, если выделения нет', () => {
    const result = insertFootnote('Текст главы', 5, 5);
    expect(result.value).toBe('Текст[^1] главы\n\n[^1]:');
  });

  it('уносит выделение в сноску и оставляет на его месте метку', () => {
    const text = 'Фраза про маяк и шторм.';
    const start = text.indexOf('маяк');
    const result = insertFootnote(text, start, start + 'маяк'.length);
    expect(result.value).toBe('Фраза про [^1] и шторм.\n\n[^1]: маяк');
  });
});

describe('attachFootnoteAt', () => {
  it('ставит метку вплотную к слову и нумерует после существующих', () => {
    const text = 'Тут АК и всё.\n\n[^1]: старая';
    const result = attachFootnoteAt(text, text.indexOf('АК'), 2, 'Академический комитет');
    expect(result.value).toContain('Тут АК[^2] и всё.');
    expect(result.value).toContain('[^2]: Академический комитет');
  });
});

describe('stripFootnoteRefs', () => {
  it('снимает метки и префиксы, оставляя прозу', () => {
    expect(stripFootnoteRefs('Он[^1] сказал.\n\n[^1]: пояснение')).toBe('Он сказал.\n\nпояснение');
  });
});

describe('управление сносками из панели', () => {
  it('меняет текст одной сноски и не трогает остальные строки', () => {
    const text = 'Раз[^1] и два[^2].\n\n[^1]: первая\n[^2]: вторая';
    expect(updateFootnoteText(text, 1, 'новое пояснение')).toBe(
      'Раз[^1] и два[^2].\n\n[^1]: новое пояснение\n[^2]: вторая'
    );
    expect(updateFootnoteText(text, 9, 'нет такой')).toBe(text);
  });

  it('удаляет сноску целиком: метки и определение', () => {
    expect(removeFootnote('Раз[^1] и два[^2].\n\n[^1]: первая\n[^2]: вторая', 1)).toBe(
      'Раз и два[^2].\n\n[^2]: вторая'
    );
  });

  it('removeFootnotes убирает все сноски для печати без них', () => {
    expect(removeFootnotes('Раз[^1] и два[^2].\n\n[^1]: первая\n[^2]: вторая')).toBe(
      'Раз и два.'
    );
  });
});
