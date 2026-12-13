import { describe, it, expect } from 'vitest';
import {
  cleanGeneratedProse,
  normalizeMetaText,
  splitProseAndContinuation,
} from '../proseCleaner';

describe('normalizeMetaText', () => {
  it('strips a [САММАРИ]: heading and keeps the text', () => {
    expect(normalizeMetaText('[САММАРИ]:\ntext')).toBe('text');
  });

  it('strips a «Саммари: text» heading', () => {
    expect(normalizeMetaText('Саммари: text')).toBe('text');
    expect(normalizeMetaText('Саммари главы: текстовый итог')).toBe('текстовый итог');
  });

  it('strips numbered, dashed and bulleted list markers line by line', () => {
    expect(
      normalizeMetaText('1. Найти карту.\n- Проверить подвал.\n• Встретить незнакомца.')
    ).toBe('Найти карту.\nПроверить подвал.\nВстретить незнакомца.');
  });

  it('strips leading colons, dashes and bullets', () => {
    expect(normalizeMetaText(': текст')).toBe('текст');
    expect(normalizeMetaText('•  текст')).toBe('текст');
    expect(normalizeMetaText('- текст')).toBe('текст');
  });

  it('drops empty leading lines', () => {
    expect(normalizeMetaText('\n\n  \nГотово.')).toBe('Готово.');
  });

  it('is a no-op for already clean text', () => {
    expect(normalizeMetaText('Герой победил.')).toBe('Герой победил.');
  });
});

describe('cleanGeneratedProse', () => {
  it('removes <think> tags including unclosed ones', () => {
    expect(cleanGeneratedProse('<think>размышляю</think>\nГотовый текст')).toBe('Готовый текст');
    expect(cleanGeneratedProse('Текст<think>обрезано')).toBe('Текст');
  });

  it('strips think tags that appear in the middle of the text', () => {
    const out = cleanGeneratedProse('Проза <think>внутренний монолог</think> продолжается.');
    expect(out).not.toContain('внутренний монолог');
    expect(out).toContain('Проза');
    expect(out).toContain('продолжается.');
  });

  it('strips markdown code fences', () => {
    const raw = '```markdown\nГлава 1. Текст\n```';
    const out = cleanGeneratedProse(raw);
    expect(out).not.toContain('```');
    expect(out).toContain('Текст');
  });

  it('strips a fence without a language tag', () => {
    const out = cleanGeneratedProse('```\nОн вошёл в дом.\n```');
    expect(out).not.toContain('```');
    expect(out).toBe('Он вошёл в дом.');
  });

  it('strips an unclosed fence (ответ оборвался)', () => {
    const out = cleanGeneratedProse('```text\nОн вошёл в дом');
    expect(out).not.toContain('```');
    expect(out).toBe('Он вошёл в дом');
  });

  it('removes metadata block from prose', () => {
    const raw = 'Сюжет главы.\n\n---МЕТАДАННЫЕ_ГЛАВЫ---\n[САММАРИ]: что-то';
    expect(cleanGeneratedProse(raw)).toBe('Сюжет главы.');
  });

  it('removes a bare meta heading line', () => {
    expect(cleanGeneratedProse('Сюжет.\n\nСАММАРИ:\nГерой победил.')).toBe('Сюжет.');
  });

  it('removes meta block written with === dividers', () => {
    const raw = 'Сюжет главы.\n\n===МЕТАДАННЫЕ_ГЛАВЫ===\n[САММАРИ]:\nГерой победил.';
    expect(cleanGeneratedProse(raw)).toBe('Сюжет главы.');
  });

  it('removes meta block written as [МЕТАДАННЫЕ ГЛАВЫ]', () => {
    const raw = 'Сюжет главы.\n\n[МЕТАДАННЫЕ ГЛАВЫ]\n[САММАРИ]:\nГерой победил.';
    expect(cleanGeneratedProse(raw)).toBe('Сюжет главы.');
  });

  it('keeps prose when "саммари" starts a normal sentence', () => {
    const raw = 'Он задумался.\nСаммари его ощущений было сумбурным, но он шёл вперёд.';
    expect(cleanGeneratedProse(raw)).toBe(raw);
  });

  it('does not cut a paragraph that merely mentions саммари', () => {
    const raw = 'Первая строка.\nСаммари дня сложилось удачно. Он улыбнулся.';
    expect(cleanGeneratedProse(raw)).toBe(raw);
  });

  it('removes service prefixes and suffixes', () => {
    expect(cleanGeneratedProse('Вот текст главы:\nОн вошёл.')).toBe('Он вошёл.');
    expect(cleanGeneratedProse('Он вошёл.\n\nНадеюсь, вам понравилось')).toBe('Он вошёл.');
  });
});

describe('splitProseAndContinuation', () => {
  it('separates prose from summary and ideas', () => {
    const raw =
      'Он вошёл в комнату и замер.\n\n---МЕТАДАННЫЕ_ГЛАВЫ---\n[САММАРИ]:\nГерой вошёл в комнату.\n\n[ИДЕИ_ДЛЯ_СЛЕДУЮЩЕЙ_ГЛАВЫ]:\n1. Схватка с тенью.\n2. Побег через окно.';

    const result = splitProseAndContinuation(raw);
    expect(result.prose).toContain('комнату');
    expect(result.prose).not.toContain('МЕТАДАННЫЕ');
    expect(result.summary).toContain('вошёл');
    expect(result.continuationSuggestions).toEqual(['Схватка с тенью.', 'Побег через окно.']);
  });

  it('returns only prose when no metadata present', () => {
    const result = splitProseAndContinuation('Просто текст без метаданных.');
    expect(result.prose).toBe('Просто текст без метаданных.');
    expect(result.summary).toBeUndefined();
    expect(result.continuationSuggestions).toBeUndefined();
    expect(result.truncationSuspected).toBeUndefined();
  });

  it('cleanly splits a fenced and think-wrapped answer', () => {
    const raw = [
      '<think>продумываю сцену</think>',
      '```markdown',
      'Он вошёл в комнату и замер.',
      '```',
      '',
      '---МЕТАДАННЫЕ_ГЛАВЫ---',
      '[САММАРИ]:',
      'Герой вошёл в комнату.',
      '',
      '[ИДЕИ_ДЛЯ_СЛЕДУЮЩЕЙ_ГЛАВЫ]:',
      '1. Схватка с тенью.',
    ].join('\n');

    const result = splitProseAndContinuation(raw);
    expect(result.prose).toBe('Он вошёл в комнату и замер.');
    expect(result.summary).toBe('Герой вошёл в комнату.');
    expect(result.continuationSuggestions).toEqual(['Схватка с тенью.']);
  });

  it('keeps summary when the meta block uses [МЕТАДАННЫЕ ГЛАВЫ]', () => {
    const raw = [
      'Он открыл дверь.',
      '',
      '[МЕТАДАННЫЕ ГЛАВЫ]',
      '[САММАРИ]:',
      'Герой открыл дверь и увидел сад.',
      '',
      '[ИДЕИ_ДЛЯ_СЛЕДУЮЩЕЙ_ГЛАВЫ]:',
      '1. Пройти в сад.',
      '2. Позвать друга.',
    ].join('\n');

    const result = splitProseAndContinuation(raw);
    expect(result.prose).toBe('Он открыл дверь.');
    expect(result.summary).toBe('Герой открыл дверь и увидел сад.');
    expect(result.continuationSuggestions).toEqual(['Пройти в сад.', 'Позвать друга.']);
  });

  it('cleans a summary written as [САММАРИ]: on its own line', () => {
    const raw = [
      'Он вошёл в комнату и замер.',
      '',
      '---МЕТАДАННЫЕ_ГЛАВЫ---',
      '[САММАРИ]:',
      'Герой вошёл в комнату и увидел письмо.',
      '',
      '[ИДЕИ_ДЛЯ_СЛЕДУЮЩЕЙ_ГЛАВЫ]:',
      '1. Схватка с тенью.',
      '- Побег через окно.',
      '• Разговор с наставником.',
    ].join('\n');

    const result = splitProseAndContinuation(raw);
    expect(result.prose).toBe('Он вошёл в комнату и замер.');
    expect(result.summary).toBe('Герой вошёл в комнату и увидел письмо.');
    expect(result.continuationSuggestions).toEqual([
      'Схватка с тенью.',
      'Побег через окно.',
      'Разговор с наставником.',
    ]);
  });

  it('cleans a summary written as «Саммари: text»', () => {
    const raw = ['Он открыл дверь.', 'Саммари: Герой открыл дверь и увидел сад.'].join('\n');

    const result = splitProseAndContinuation(raw);
    expect(result.prose).toBe('Он открыл дверь.');
    expect(result.summary).toBe('Герой открыл дверь и увидел сад.');
  });

  it('cleans fullwidth colons and numbered/typed list markers in the meta block', () => {
    const raw = [
      'Текст главы.',
      '',
      '[САММАРИ]：',
      'Герой пережил бурю и вернулся домой.',
      '',
      '[ИДЕИ_ДЛЯ_СЛЕДУЮЩЕЙ_ГЛАВЫ]：',
      '1) Найти карту.',
      '- Проверить подвал.',
      '• Встретить незнакомца.',
    ].join('\n');

    const result = splitProseAndContinuation(raw);
    expect(result.prose).toBe('Текст главы.');
    expect(result.summary).toBe('Герой пережил бурю и вернулся домой.');
    expect(result.continuationSuggestions).toEqual([
      'Найти карту.',
      'Проверить подвал.',
      'Встретить незнакомца.',
    ]);
  });

  it('flags a suspected truncation when a long answer has no meta block and no terminator', () => {
    const longUnterminated = `${'слово '.repeat(60)}обрыв`;
    const result = splitProseAndContinuation(longUnterminated);
    expect(result.prose.length).toBeGreaterThan(200);
    expect(result.truncationSuspected).toBe(true);
  });

  it('does not flag truncation when prose ends with a sentence terminator', () => {
    const longTerminated = `${'слово '.repeat(60)}конец.`;
    expect(splitProseAndContinuation(longTerminated).truncationSuspected).toBeUndefined();
  });

  it('does not flag truncation for short answers', () => {
    expect(splitProseAndContinuation('Короткий обрыв без точки').truncationSuspected).toBeUndefined();
  });

  it('отбрасывает эхо служебной секции промпта после идей', () => {
    const raw = [
      'Ирис открыла дверь.',
      '',
      '[САММАРИ]:',
      'Героиня нашла вторую половину карты.',
      '',
      '[ИДЕИ_ДЛЯ_СЛЕДУЮЩЕЙ_ГЛАВЫ]:',
      '1. Разговор со смотрителем маяка.',
      '2. Погоня по соляной дороге.',
      '',
      '[ОБЪЁМ]',
      'Целевой объём: 800–1600 слов.',
      'Не сжимай сцену до пересказа, не растягивай водой.',
    ].join('\n');

    const result = splitProseAndContinuation(raw);
    expect(result.continuationSuggestions).toEqual([
      'Разговор со смотрителем маяка.',
      'Погоня по соляной дороге.',
    ]);
    expect(result.summary).toBe('Героиня нашла вторую половину карты.');
  });
});
