import { describe, expect, it } from 'vitest';
import { makeBook } from '../../test/factories/book';
import type { Character } from '../../types/entities';
import { buildCanonBlock, checkCanon } from '../canonGate';

const character = (overrides: Partial<Character> = {}): Character => ({
  id: 'char-1',
  name: 'Аркадий Сомов',
  description: 'Учитель математики.',
  status: 'active',
  ...overrides,
});

const book = () =>
  makeBook({
    canon: {
      tense: 'past',
      pov: 'первое лицо',
      lexicon: { ban: ['код', 'сервер'] },
      facts: ['Полевая, 44', 'школа №6'],
    },
    entities: {
      characters: [
        character({
          fullName: 'Аркадий Семенович Сомов',
          patronymic: 'Семенович',
          addressForms: ['Аркадий Семенович (ученики)', 'пап (Полина)'],
          age: 41,
          grade: '11-Б',
          school: 'школа №6',
        }),
        character({
          id: 'char-2',
          name: 'Полина Сомова',
          fullName: 'Полина Сомова',
          age: 12,
          school: 'школа №6',
        }),
      ],
      locations: [],
      items: [],
      plotLines: [],
    },
  });

describe('checkCanon', () => {
  it('ловит чужое отчество', () => {
    const issues = checkCanon('— Аркадий Викторович, — сказала Кира.', book());
    expect(issues.some(issue => issue.code === 'patronymic-mismatch')).toBe(true);
  });

  it('не трогает каноническое отчество', () => {
    const issues = checkCanon('— Аркадий Семенович, — сказала Кира.', book());
    expect(issues.some(issue => issue.code === 'patronymic-mismatch')).toBe(false);
  });

  it('ловит чужой класс рядом с персонажем', () => {
    const issues = checkCanon('Аркадий вошёл в 6-Б, хотя преподаёт в 11-Б.', book());
    expect(issues.some(issue => issue.code === 'class-mismatch')).toBe(true);
  });

  it('не трогает чужой класс без привязки к персонажу', () => {
    const issues = checkCanon('В соседнем 6-Б была контрольная.', book());
    expect(issues.some(issue => issue.code === 'class-mismatch')).toBe(false);
  });

  it('ловит садик у двенадцатилетней Полины', () => {
    const issues = checkCanon('Полина из садика так и не пришла.', book());
    expect(issues.some(issue => issue.code === 'age-context')).toBe(true);
  });

  it('ловит запрещённую лексику', () => {
    const issues = checkCanon('Это ошибка кода, а не формулы.', book());
    expect(issues.some(issue => issue.code === 'forbidden-term')).toBe(true);
  });

  it('ловит LaTeX', () => {
    const issues = checkCanon('Формула $P(A \\cup B)$ выглядела чужой.', book());
    expect(issues.some(issue => issue.code === 'latex-math')).toBe(true);
  });

  it('ловит учреждение с номером, которого нет в каноне', () => {
    const issues = checkCanon('Он приложил служебную карточку школы № 147.', book());
    expect(issues.find(issue => issue.code === 'institution-number')?.severity).toBe('P1');
  });

  it('новичок без записи в Библии не блокируется: новое имя — не ошибка канона', () => {
    const issues = checkCanon('Переплётчик Дорн вошёл в мастерскую.', book());
    expect(issues.some(issue => issue.code === 'institution-number')).toBe(false);
    expect(issues.some(issue => issue.severity === 'P0')).toBe(false);
  });

  it('погибший персонаж в кадре — критическое противоречие, но воспоминание не считается действием', () => {
    const deadBook = book();
    deadBook.entities.characters.push(
      character({
        id: 'char-3',
        name: 'Иван Дорн',
        fullName: 'Иван Дорн',
        status: 'deceased',
      })
    );
    const active = checkCanon('Иван вошёл в комнату и сказал правду.', deadBook);
    expect(active.find(issue => issue.code === 'character-state')?.severity).toBe('P0');
    const memory = checkCanon('В воспоминании Иван когда-то сказал правду.', deadBook);
    expect(memory.some(issue => issue.code === 'character-state')).toBe(false);
  });

  it('ловит «Эвклид»', () => {
    const issues = checkCanon('В теории Эвклида прямые не пересекаются.', book());
    expect(issues.some(issue => issue.code === 'spelling')).toBe(true);
  });

  it('чистый текст не даёт замечаний', () => {
    const issues = checkCanon('Аркадий Семенович вошёл в 11-Б и открыл журнал.', book());
    expect(issues).toEqual([]);
  });
});

describe('buildCanonBlock', () => {
  it('передаёт имена, обращения и факты в промпт', () => {
    const block = buildCanonBlock(book());
    expect(block).toContain('Аркадий Семенович Сомов');
    expect(block).toContain('пап (Полина)');
    expect(block).toContain('11-Б');
    expect(block).toContain('Не использовать: код, сервер');
  });

  it('передаёт обязательства сюжетных линий в промпт', () => {
    const withObligations = book();
    withObligations.entities.plotLines = [
      {
        id: 'pl-1',
        name: 'Тайна письма',
        description: '',
        status: 'in_progress',
        mustAdvance: ['герой узнаёт о подделке'],
        mustReveal: ['подпись принадлежит наставнику'],
      },
    ];
    const block = buildCanonBlock(withObligations);
    expect(block).toContain('Обязательства сюжетных линий');
    expect(block).toContain('Тайна письма');
    expect(block).toContain('продвинуть — герой узнаёт о подделке');
    expect(block).toContain('раскрыть — подпись принадлежит наставнику');
  });
});
