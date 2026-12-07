import { describe, expect, it } from 'vitest';
import { buildBriefSeederExternalPrompt, parseBriefSeedText } from '../runner';
import { makeBook } from '../../test/factories';

/**
 * «Сеятель из брифа» в режиме внешнего чата.
 *
 * Второй канал служебного агента обязан давать **тот же** результат, что API:
 * промпт собирается тем же билдером, а ответ разбирается той же схемой. Тест
 * сторожит именно это — иначе «одинаковый результат» остался бы обещанием.
 */
// Книга без глав: структуру приносит бриф, а не заготовка в библиотеке.
const book = makeBook({
  title: 'Тихий город',
  genre: 'Художественная литература',
  synopsis: 'Следователь возвращается в город, где вырос.',
  styleConfig: { selectedAuthors: [], selectedGenres: [] },
  chapters: [],
  generationConfig: {
    steps: ['plan', 'text', 'world'],
    targetChapterCount: 5,
    pauseBetweenChapters: true,
  },
});

describe('parseBriefSeedText', () => {
  it('разбирает валидный JSON и нормализует названия глав', () => {
    const seed = parseBriefSeedText(
      JSON.stringify({
        chapters: [{ title: 'глава первая', plan: 'знакомство' }],
        plotLines: [{ name: 'Поиск', description: 'кто виноват' }],
        characters: [{ name: 'Илья', description: 'следователь' }],
        locations: [{ name: 'Вокзал', description: 'пустой перрон' }],
      })
    );

    expect(seed?.chapters).toHaveLength(1);
    // Название главы нормализует только `normalizeChapterTitle`.
    expect(seed?.chapters[0].title).toBe('Глава первая');
    expect(seed?.characters[0].name).toBe('Илья');
  });

  it('принимает ответ в обёртке из чата — с текстом до и после JSON', () => {
    const seed = parseBriefSeedText(
      'Конечно, вот структура:\n```json\n{"chapters":[{"title":"Начало","plan":""}],"plotLines":[],"characters":[],"locations":[]}\n```\nГотово.'
    );
    expect(seed?.chapters[0].title).toBe('Начало');
  });

  it('битый и пустой ответ — `null`, а не исключение', () => {
    expect(parseBriefSeedText('')).toBeNull();
    expect(parseBriefSeedText('не json')).toBeNull();
    expect(parseBriefSeedText('{"chapters": [}')).toBeNull();
  });

  it('ответ без единого элемента — применять нечего', () => {
    expect(
      parseBriefSeedText('{"chapters":[],"plotLines":[],"characters":[],"locations":[]}')
    ).toBeNull();
  });
});

describe('buildBriefSeedExternalPrompt', () => {
  it('упаковывает тот же промпт в обёртку мастерской', () => {
    const external = buildBriefSeederExternalPrompt(book, 5);
    expect(external.agentId).toBe('briefSeeder');
    // Обёртка — данные: копируется в чат как есть, без разметки интерфейса.
    expect(external.prompt).toContain(external.userPrompt);
    expect(external.userPrompt).toContain('Тихий город');
  });
});
