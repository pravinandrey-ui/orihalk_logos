import { describe, expect, it } from 'vitest';
import {
  buildBriefGrillUserPrompt,
  parseBriefGrillQuestions,
  parseBriefGrillQuestionsOrNull,
} from '../runner/metaAgents';
import { makeBook } from '../../test/factories';
import type { CreativeBrief } from '../../types/creativeBrief';
import type { BriefDoctorGap } from '../../utils/briefDoctor';

const GAPS: BriefDoctorGap[] = [
  { key: 'cost', label: 'Цена', question: 'Кто платит?', why: 'Без цены нет выбора.' },
  { key: 'game', label: 'Игра', question: 'Какая игра?', why: 'Без игры нет повторов.' },
];

const BRIEF: CreativeBrief = {
  conflict: 'Сомов ищет копию входа.',
  arc: 'От исполнителя к человеку, который выбирает.',
  finale: 'Он отдаёт копию и теряет право вернуться.',
  turningPoints: [],
  hooks: [],
  characters: [],
  locations: [],
  mechanism: '',
  rules: '',
  cost: '',
  game: '',
};

describe('Следователь брифа', () => {
  it('в промпт входят бриф, пустоты и жанровая рамка', () => {
    const book = makeBook({ genre: 'Детектив' });
    const prompt = buildBriefGrillUserPrompt(book, BRIEF, GAPS);
    expect(prompt).toContain('[ПУСТОТЫ КРАСНОЙ ЗОНЫ]');
    expect(prompt).toContain('cost: Цена — Кто платит?');
    expect(prompt).toContain('Честная загадка');
    expect(prompt).toContain('Сомов ищет копию входа');
  });

  it('подменяет вопросы по известным ключам и сохраняет порядок', () => {
    const next = parseBriefGrillQuestions(
      JSON.stringify({
        questions: [
          { field: 'game', question: 'Какой ход повторяется?', why: 'Иначе эпизоды.' },
          { field: 'cost', question: 'Чем платит Сомов?', why: 'Иначе победа.' },
          { field: 'unknown', question: 'Лишний', why: '' },
        ],
      }),
      GAPS
    );
    expect(next.map(gap => gap.key)).toEqual(['cost', 'game']);
    expect(next[0].question).toBe('Чем платит Сомов?');
    expect(next[1].question).toBe('Какой ход повторяется?');
  });

  it('битый или пустой ответ оставляет детерминированные вопросы', () => {
    expect(parseBriefGrillQuestions('не json', GAPS)).toBe(GAPS);
    expect(parseBriefGrillQuestions('{"questions":[]}', GAPS)).toBe(GAPS);
    expect(parseBriefGrillQuestions('{"questions":[{"field":"unknown","question":"x"}]}', GAPS)).toBe(
      GAPS
    );
  });

  it('строгий разбор отличает «не распознано» от «без изменений»', () => {
    expect(parseBriefGrillQuestionsOrNull('не json', GAPS)).toBeNull();
    expect(parseBriefGrillQuestionsOrNull('{"questions":[]}', GAPS)).toBeNull();
    expect(
      parseBriefGrillQuestionsOrNull(
        '{"questions":[{"field":"cost","question":"Чем платит Сомов?"}]}',
        GAPS
      )?.[0].question
    ).toBe('Чем платит Сомов?');
  });
});
