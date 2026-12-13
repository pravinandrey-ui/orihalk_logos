import { describe, expect, it } from 'vitest';
import { DEFAULT_IDEA_GROUPS, normalizeBookIdea } from '../bookIdea';
import { describeIdeaCoverage } from '../bookIdeaBrief';
import { countRecognizedComponents, parseCreativeBrief } from '../../types/creativeBrief';
import { BRIEF_SECTIONS } from '../../types/creativeBriefSections';

/**
 * Замысел внутри идеи книги.
 *
 * «Придумать с ИИ» приносит идею и замысел одним ответом. Разбор замысла при
 * этом не второй: `raw` собирается метками `BRIEF_SECTIONS`, поэтому карточка
 * брифа показывает тот же результат, что пришёл бы из чата. Тест сторожит две
 * вещи: старые ответы (без `brief`) читаются как раньше и собранный `raw`
 * действительно разбирается обратно.
 */
const IDEA = {
  title: 'Тихий город',
  kind: 'book',
  synopsis: 'Следователь возвращается в город, где вырос.',
  genre: 'детектив',
  targetChapterCount: 5,
  brief: {
    conflict: 'Следователь ищет убийцу среди тех, кого знал.',
    mechanism: 'Город помнит всех, кто его покинул.',
    rules: 'Вернувшийся не может лгать о прошлом.',
    cost: 'Каждый ответ забирает одно воспоминание.',
    game: 'Следователь и город торгуются воспоминаниями.',
    arc: 'От желания уехать — к решению остаться.',
    finale: 'Виновный оказывается тем, кто вернул его в город.',
    turningPoints: ['Найдено письмо', 'Первый свидетель лжёт'],
    hooks: ['Кто отправил письмо?'],
    characters: ['Илья — следователь', 'Марта — сестра'],
    locations: ['Вокзал', 'Дом на холме'],
  },
};

describe('нормализация замысла в идее', () => {
  it('старый ответ без `brief` читается как раньше', () => {
    const { value } = normalizeBookIdea({ ...IDEA, brief: undefined });
    expect(value.brief).toBeUndefined();
    // Группа «Замысел» есть в превью, но отмеченное значение приходит пустым.
    expect(DEFAULT_IDEA_GROUPS.brief).toBe(true);
    expect(describeIdeaCoverage(value).missing).toContain('замысел');
  });

  it('все разделы и `raw` с метками всех распознанных разделов', () => {
    const { value } = normalizeBookIdea(IDEA);
    expect(value.brief).toBeDefined();
    expect(countRecognizedComponents(value.brief!)).toBe(BRIEF_SECTIONS.length);
    expect(value.brief!.raw).toContain('## ');
  });

  it('`raw` разбирается обратно тем же парсером, что ответ чата', () => {
    const { value } = normalizeBookIdea(IDEA);
    const parsed = parseCreativeBrief(value.brief?.raw ?? '');
    expect(parsed.conflict).toBe(IDEA.brief.conflict);
    expect(parsed.characters).toEqual(IDEA.brief.characters);
    expect(parsed.finale).toBe(IDEA.brief.finale);
  });

  it('пустой замысел — просто нет группы, без исправления', () => {
    const { value } = normalizeBookIdea({ ...IDEA, brief: { conflict: '   ' } });
    expect(value.brief).toBeUndefined();
    expect(describeIdeaCoverage(value).missing).toContain('замысел');
  });
});
