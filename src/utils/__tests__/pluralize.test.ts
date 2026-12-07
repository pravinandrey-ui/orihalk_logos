import { describe, it, expect } from 'vitest';
import {
  chaptersGenitive,
  chaptersLabel,
  changesLabel,
  countLabel,
  ideasLabel,
  mainArcsLabel,
  orientsLabel,
  pluralize,
  releasesLabel,
  symbolsLabel,
  versionsLabel,
  wordsLabel,
} from '../pluralize';

const CHAPTER = ['глава', 'главы', 'глав'] as [string, string, string];
const WORD = ['слово', 'слова', 'слов'] as [string, string, string];
const REQUEST = ['запрос', 'запроса', 'запросов'] as [string, string, string];
const LINE = ['линия', 'линии', 'линий'] as [string, string, string];
const HINT = ['подсказка', 'подсказки', 'подсказок'] as [string, string, string];
const ENTRY = ['запись', 'записи', 'записей'] as [string, string, string];
const CALL = ['вызов', 'вызова', 'вызовов'] as [string, string, string];

/** Числа, на которых ломаются подписи: 1 / 2–4 / 0 и 5+, плюс «ловушки» 11–14. */
const COVERED_NUMBERS = [1, 2, 5, 11, 12, 21, 22, 101, 0];

describe('pluralize', () => {
  it('picks the singular form for 1, 21, 101', () => {
    expect(pluralize(1, CHAPTER)).toBe('глава');
    expect(pluralize(21, CHAPTER)).toBe('глава');
    expect(pluralize(101, CHAPTER)).toBe('глава');
  });

  it('picks the few-form for 2–4, 22, 103', () => {
    expect(pluralize(2, CHAPTER)).toBe('главы');
    expect(pluralize(5, CHAPTER)).toBe('глав');
    expect(pluralize(22, CHAPTER)).toBe('главы');
    expect(pluralize(103, CHAPTER)).toBe('главы');
  });

  it('picks the many-form for 0, 5–20 and 11–14', () => {
    expect(pluralize(0, CHAPTER)).toBe('глав');
    expect(pluralize(11, CHAPTER)).toBe('глав');
    expect(pluralize(12, CHAPTER)).toBe('глав');
    expect(pluralize(14, CHAPTER)).toBe('глав');
    expect(pluralize(25, WORD)).toBe('слов');
  });

  it('works for other nouns', () => {
    expect(pluralize(1, REQUEST)).toBe('запрос');
    expect(pluralize(3, REQUEST)).toBe('запроса');
    expect(pluralize(18, REQUEST)).toBe('запросов');
  });

  it('countLabel joins number and form', () => {
    expect(countLabel(1, CHAPTER)).toBe('1 глава');
    expect(countLabel(2, CHAPTER)).toBe('2 главы');
    expect(countLabel(5, WORD)).toBe('5 слов');
  });

  it('covers the nouns used by notifications and analytics', () => {
    expect(countLabel(1, LINE)).toBe('1 линия');
    expect(countLabel(2, LINE)).toBe('2 линии');
    expect(countLabel(1, HINT)).toBe('1 подсказка');
    expect(countLabel(3, HINT)).toBe('3 подсказки');
    expect(countLabel(1, ENTRY)).toBe('1 запись');
    expect(countLabel(2, CALL)).toBe('2 вызова');
    expect(countLabel(11, CALL)).toBe('11 вызовов');
  });
});

describe('семантические подписи', () => {
  it('главы, слова и идеи согласуются с числом', () => {
    expect(chaptersLabel(1)).toBe('1 глава');
    expect(chaptersLabel(2)).toBe('2 главы');
    expect(chaptersLabel(5)).toBe('5 глав');
    expect(chaptersLabel(21)).toBe('21 глава');
    expect(chaptersLabel(22)).toBe('22 главы');
    expect(chaptersLabel(101)).toBe('101 глава');
    expect(chaptersLabel(11)).toBe('11 глав');
    expect(chaptersLabel(12)).toBe('12 глав');
    expect(chaptersLabel(0)).toBe('0 глав');

    expect(wordsLabel(1)).toBe('1 слово');
    expect(wordsLabel(2)).toBe('2 слова');
    expect(wordsLabel(5)).toBe('5 слов');

    expect(ideasLabel(1)).toBe('1 идея');
    expect(ideasLabel(2)).toBe('2 идеи');
    expect(ideasLabel(5)).toBe('5 идей');
  });

  it('версии, релизы и символы согласуются с числом', () => {
    expect(versionsLabel(1)).toBe('1 версия');
    expect(versionsLabel(2)).toBe('2 версии');
    expect(versionsLabel(5)).toBe('5 версий');

    expect(releasesLabel(6)).toBe('6 релизов');
    expect(releasesLabel(1)).toBe('1 релиз');
    expect(releasesLabel(2)).toBe('2 релиза');

    expect(symbolsLabel(1)).toBe('1 символ');
    expect(symbolsLabel(3)).toBe('3 символа');
    expect(symbolsLabel(11)).toBe('11 символов');
  });

  it('изменения мира, ориентиры и арки — одна форма на сущность', () => {
    expect(changesLabel(1)).toBe('1 изменение мира');
    expect(changesLabel(3)).toBe('3 изменения мира');
    expect(changesLabel(5)).toBe('5 изменений мира');
    expect(changesLabel(11)).toBe('11 изменений мира');

    expect(orientsLabel(1)).toBe('1 ориентир');
    expect(orientsLabel(2)).toBe('2 ориентира');
    expect(orientsLabel(5)).toBe('5 ориентиров');

    expect(mainArcsLabel(1)).toBe('1 основная арка');
    expect(mainArcsLabel(2)).toBe('2 основные арки');
    expect(mainArcsLabel(5)).toBe('5 основных арок');
  });

  it('покрывает все числа, на которых ломаются подписи', () => {
    for (const n of COVERED_NUMBERS) {
      expect(chaptersLabel(n)).toMatch(new RegExp(`^${n} (глава|главы|глав)$`));
      expect(wordsLabel(n)).toMatch(new RegExp(`^${n} (слово|слова|слов)$`));
      expect(ideasLabel(n)).toMatch(new RegExp(`^${n} (идея|идеи|идей)$`));
      expect(versionsLabel(n)).toMatch(new RegExp(`^${n} (версия|версии|версий)$`));
      expect(releasesLabel(n)).toMatch(new RegExp(`^${n} (релиз|релиза|релизов)$`));
      expect(symbolsLabel(n)).toMatch(new RegExp(`^${n} (символ|символа|символов)$`));
      expect(orientsLabel(n)).toMatch(new RegExp(`^${n} (ориентир|ориентира|ориентиров)$`));
      expect(changesLabel(n)).toMatch(
        new RegExp(`^${n} (изменение мира|изменения мира|изменений мира)$`)
      );
    }
  });
});

describe('chaptersGenitive — родительный падеж после «до» и «из»', () => {
  it('единственное число для 1, 21, 101', () => {
    expect(chaptersGenitive(1)).toBe('главы');
    expect(chaptersGenitive(21)).toBe('главы');
    expect(chaptersGenitive(101)).toBe('главы');
    expect(`до ${2} глав`).toBe('до 2 глав');
    expect(`до 1 ${chaptersGenitive(1)}`).toBe('до 1 главы');
  });

  it('множественное число для 0, 2–4, 5+, 11–14', () => {
    expect(chaptersGenitive(0)).toBe('глав');
    expect(chaptersGenitive(2)).toBe('глав');
    expect(chaptersGenitive(4)).toBe('глав');
    expect(chaptersGenitive(5)).toBe('глав');
    expect(chaptersGenitive(11)).toBe('глав');
    expect(chaptersGenitive(12)).toBe('глав');
    expect(chaptersGenitive(22)).toBe('глав');
  });

  it('собирает подписи с предлогами корректно', () => {
    expect(`из ${5} ${chaptersGenitive(5)}`).toBe('из 5 глав');
    expect(`из ${1} ${chaptersGenitive(1)}`).toBe('из 1 главы');
    expect(`до ${3} ${chaptersGenitive(3)}`).toBe('до 3 глав');
  });
});
