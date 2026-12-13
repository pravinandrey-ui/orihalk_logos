import { beforeEach, describe, expect, it } from 'vitest';
import { buildOutlinerUserPrompt, buildWriterUserPrompt } from '../runner';
import { makeBook, makeChapter } from '../../test/factories';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
});

const SCENE = {
  goal: 'Получить копию входа.',
  obstacle: 'Страж не пускает.',
  turn: 'Печать оказывается подделкой.',
  decision: 'Он рвёт копию и идёт к Дорну.',
  cost: 'Теряет право вернуться в архив.',
};

function bookWithScene() {
  return makeBook({
    chapters: [
      makeChapter({
        number: 1,
        title: 'Глава 1',
        plan: 'Сомов идёт в архив.',
        scenePlan: SCENE,
        content: '',
      }),
    ],
  });
}

describe('карточка сцены в промптах', () => {
  it('писатель и планировщик видят карточку, когда она заполнена', () => {
    const book = bookWithScene();
    const writer = buildWriterUserPrompt(book, 1, 'План главы.');
    const outliner = buildOutlinerUserPrompt(book, 1);

    expect(writer).toContain('[КАРТОЧКА СЦЕНЫ]');
    expect(writer).toContain('Цена: Теряет право вернуться в архив.');
    expect(outliner).toContain('[КАРТОЧКА СЦЕНЫ]');
  });

  it('без карточки блок не появляется', () => {
    const book = makeBook();
    const writer = buildWriterUserPrompt(book, 1, 'План главы.');
    expect(writer).not.toContain('[КАРТОЧКА СЦЕНЫ]');
  });
});
