import { describe, expect, it } from 'vitest';
import { makeBook } from '../../test/factories';
import { CHAPTER_ACCEPTANCE_SCORE, scoreChapter } from '../storyRubric';

const book = makeBook({
  canon: { tense: 'past', lexicon: { ban: ['контент'] } },
  entities: {
    characters: [{ id: 'c1', name: 'Громов', description: 'Инженер.', status: 'active' }],
    locations: [{ id: 'l1', name: 'Бункер', description: 'Штаб.', status: 'active' }],
    items: [],
    plotLines: [],
  },
});

const CLEAN =
  'Громов открыл крышку саркофага. Внутри было сухо и холодно. Он проверил контур и закрыл панель.';

const SLOP =
  '— Подпишите. — Нет. — Подпишите. — Нет. — Подпишите. '.repeat(6) +
  'Он приложил служебную карточку школы № 147 к считывателю. ' +
  'подпись протокол папка бланк архив реестр допуск журнал опись фонд квитанция '.repeat(3);

describe('storyRubric', () => {
  it('чистый текст выше порога и проходит', () => {
    const result = scoreChapter(CLEAN, book);
    expect(result.score).toBeGreaterThanOrEqual(CHAPTER_ACCEPTANCE_SCORE);
    expect(result.passed).toBe(true);
  });

  it('критическая ошибка блокирует приёмку даже при достаточных баллах', () => {
    const result = scoreChapter('Тишина была густой. Громов поднялся.', book);
    expect(result.score).toBeGreaterThanOrEqual(CHAPTER_ACCEPTANCE_SCORE);
    expect(result.critical.length).toBeGreaterThan(0);
    expect(result.passed).toBe(false);
  });

  it('нейрослоп проваливается и не проходит P0', () => {
    const result = scoreChapter(SLOP, book);
    expect(result.score).toBeLessThan(CHAPTER_ACCEPTANCE_SCORE);
    expect(result.passed).toBe(false);
  });
});
