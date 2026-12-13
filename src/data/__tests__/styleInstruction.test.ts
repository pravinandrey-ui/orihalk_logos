import { describe, it, expect } from 'vitest';
import type { AuthorStyleProfile } from '../schemas';
import {
  buildStyleInstruction,
  renderTargetAudience,
} from '../styleInstruction';

/**
 * Рендер стилевой инструкции: заголовок «Манера: <название>», фиксированный
 * порядок операторов, подпись источника образца, переопределение образца
 * пользователем, мягкая деградация книги без снимка профиля и блок аудитории
 * последним.
 *
 * Каталога авторов больше нет, поэтому профиль здесь синтетический: тест держит
 * **контракт блока**, а не данные справочника (данных нет). Проценты и слово
 * «влияние» из блока ушли вместе с весами — за этим следит отдельный кейс.
 */
function mannerProfile(patch: Partial<AuthorStyleProfile['style']> = {}): AuthorStyleProfile {
  return {
    rank: 1,
    name: 'Северный нуар',
    genres: { primary: 'Нуар', market: [], techniques: [] },
    style: {
      syntax: 'Короткие рубленые фразы',
      lexicon: 'Сухая предметная лексика',
      metaphor: 'Редкая, приземлённая',
      tempo: 'быстрый',
      pov: 'Третье лицо',
      tonality: 'Холодная ирония',
      quoteSource: 'paraphrase',
      sampleQuote: 'Дождь шёл третьи сутки.',
      antiPatterns: ['пафос'],
      ...patch,
    },
    notable_works: [],
  };
}

const MANNER = mannerProfile();

describe('buildStyleInstruction: блок манеры', () => {
  it('заголовок — «Манера: …», операторы в фиксированном порядке', () => {
    const out = buildStyleInstruction([{ name: MANNER.name, styleProfile: MANNER }]);
    const at = (fragment: string) => out.indexOf(fragment);

    expect(out).toContain('- Манера: «Северный нуар»');
    expect(at('Синтаксис:')).toBeGreaterThanOrEqual(0);
    expect(at('Синтаксис:')).toBeLessThan(at('Лексика:'));
    expect(at('Лексика:')).toBeLessThan(at('Метафорика:'));
    expect(at('Метафорика:')).toBeLessThan(at('Темп:'));
    expect(at('Темп:')).toBeLessThan(at('Точка зрения:'));
    expect(at('Точка зрения:')).toBeLessThan(at('Тональность:'));
    expect(at('Тональность:')).toBeLessThan(at('Избегать:'));
  });

  it('не печатает процентов и слова «влияние» — весов больше нет', () => {
    const out = buildStyleInstruction([{ name: MANNER.name, styleProfile: MANNER }]);
    expect(out).not.toMatch(/\d+\s*%/);
    expect(out.toLowerCase()).not.toContain('влияни');
  });

  it('подписывает источник образца и запрещает выдавать текст за автора', () => {
    const out = buildStyleInstruction([{ name: MANNER.name, styleProfile: MANNER }]);
    expect(out).toContain('Образец (описание стиля)');
    expect(out).toContain('Дождь шёл третьи сутки.');
    expect(out).toContain('не цитируй их произведения');
  });

  it('образец пользователя перебивает образец пресета', () => {
    const out = buildStyleInstruction(
      [{ name: MANNER.name, styleProfile: MANNER }],
      [],
      undefined,
      { [MANNER.name]: 'Мой собственный образец абзаца.' }
    );
    expect(out).toContain('Мой собственный образец абзаца.');
    expect(out).toContain('образец пользователя');
    expect(out).not.toContain('Дождь шёл третьи сутки.');
  });

  it('длинный образец пользователя обрезается до 500 символов', () => {
    const out = buildStyleInstruction(
      [{ name: MANNER.name, styleProfile: MANNER }],
      [],
      undefined,
      { [MANNER.name]: 'я'.repeat(600) }
    );
    const match = out.match(/Образец[^:]*: «([^»]+)»/);
    expect(match).not.toBeNull();
    expect(match![1].length).toBeLessThanOrEqual(501);
  });

  it('профиль без образца не печатает строку «Образец»', () => {
    const quoteLess = mannerProfile({ sampleQuote: undefined, quoteSource: undefined });
    const out = buildStyleInstruction([{ name: quoteLess.name, styleProfile: quoteLess }]);
    expect(out).toContain('Синтаксис:');
    expect(out).not.toContain('Образец');
  });

  it('берёт первую манеру со снимком профиля, остальные игнорирует', () => {
    const second = mannerProfile({ tonality: 'Тёплая ирония' });
    const out = buildStyleInstruction([
      { name: 'Книга до v5' },
      { name: MANNER.name, styleProfile: MANNER },
      { name: 'Вторая', styleProfile: second },
    ]);
    expect(out).toContain('Манера: «Северный нуар»');
    expect(out).not.toContain('Вторая');
    expect(out).not.toContain('Тёплая ирония');
  });
});

describe('buildStyleInstruction: мягкая деградация', () => {
  it('книга без снимка профиля даёт жанровое руководство, а не падает', () => {
    const out = buildStyleInstruction(
      [{ name: 'Сохранённая до v5' }],
      ['Детектив']
    );
    expect(out).toContain('Жанровые рамки и атмосфера: Детектив');
    expect(out).not.toContain('Манера:');
    expect(out).toContain('[СТИЛЕВОЙ ПРОФИЛЬ');
  });

  it('пустой стиль — пустая строка (без заголовка-сироты)', () => {
    expect(buildStyleInstruction([], [])).toBe('');
    expect(buildStyleInstruction()).toBe('');
  });

  it('резолвер жанра подставляет описание и ориентиры справочника', () => {
    const out = buildStyleInstruction(
      [],
      ['Детектив'],
      undefined,
      undefined,
      undefined,
      () => ({ name: 'Детектив', description: 'Расследование', landmarks: ['Конан Дойл'] } as never)
    );
    expect(out).toContain('ориентиры: Конан Дойл');
  });
});

describe('buildStyleInstruction: целевая аудитория', () => {
  it('без аудитории блок не печатается', () => {
    const out = buildStyleInstruction([{ name: MANNER.name, styleProfile: MANNER }]);
    expect(out).not.toContain('ЦЕЛЕВАЯ АУДИТОРИЯ');
  });

  it('дописывает возраст, ожидания и предупреждения', () => {
    const out = buildStyleInstruction(
      [{ name: MANNER.name, styleProfile: MANNER }],
      [],
      undefined,
      undefined,
      { age: 'ya', readerExpectation: 'Динамичный сюжет', contentWarnings: ['Насилие'] }
    );
    expect(out).toContain('[ЦЕЛЕВАЯ АУДИТОРИЯ]');
    expect(out).toContain('Юношеская (YA)');
    expect(out).toContain('Динамичный сюжет');
    expect(out).toContain('Насилие');
  });

  it('только аудитория — самостоятельный блок без стилевого заголовка', () => {
    const out = buildStyleInstruction([], [], undefined, undefined, { age: 'adult' });
    expect(out).toContain('[ЦЕЛЕВАЯ АУДИТОРИЯ]');
    expect(out).toContain('Взрослая');
    expect(out).not.toContain('[СТИЛЕВОЙ ПРОФИЛЬ');
  });

  it('аудитория идёт после жанров, манеры и пожеланий', () => {
    const out = buildStyleInstruction(
      [{ name: MANNER.name, styleProfile: MANNER }],
      ['Городское фэнтези'],
      'Живые диалоги.',
      undefined,
      { age: 'adult', readerExpectation: 'хочется динамики' }
    );
    const audienceAt = out.indexOf('[ЦЕЛЕВАЯ АУДИТОРИЯ]');
    expect(audienceAt).toBeGreaterThan(out.indexOf('Манера: «Северный нуар»'));
    expect(audienceAt).toBeGreaterThan(out.indexOf('Живые диалоги.'));
    expect(out.slice(audienceAt)).toContain('Ожидания читателя: хочется динамики');
  });
});

describe('renderTargetAudience', () => {
  it('пусто без аудитории', () => {
    expect(renderTargetAudience(undefined)).toBe('');
    expect(renderTargetAudience({})).toBe('');
  });

  it('печатает возраст, ожидания и отбрасывает пустые предупреждения', () => {
    const block = renderTargetAudience({
      age: 'na',
      readerExpectation: 'смелость и динамика',
      contentWarnings: ['алкоголь', '  '],
    });
    expect(block.startsWith('\n[ЦЕЛЕВАЯ АУДИТОРИЯ]')).toBe(true);
    expect(block).toContain('- Ожидания читателя: смелость и динамика');
    expect(block).toContain('алкоголь');
  });
});
