import { describe, it, expect } from 'vitest';
import { applyContentUpdate } from '../chapterContentUpdate';
import { makeChapter } from '../../test/factories';
import type { ChapterRunInfo } from '../../types/analysis';

/**
 * Правило записи текста главы: что двигает версию текста, а что нет.
 *
 * Главный инвариант — «разметка ≠ правка текста»: расставленные акценты не
 * делают Библию устаревшей, не снимают срез истории и не ломают провенанс
 * прогона. Проверяется здесь, без стора, потому что это правило чтения книги,
 * а не сохранения.
 */
const run = (textUpdatedAt: number): ChapterRunInfo => ({
  textUpdatedAt,
  stages: [
    {
      agentId: 'writer',
      kind: 'prose',
      channel: 'api',
      finishedAt: textUpdatedAt,
      meta: { provider: 'deepseek', model: 'deepseek-chat', promptOverride: false, promptVersion: 1 },
    },
  ],
});

/** Тот же прогон, но порождённый другим агентом: важен только его id. */
const runBy = (agentId: string, textUpdatedAt: number): ChapterRunInfo => {
  const base = run(textUpdatedAt);
  return { ...base, stages: base.stages.map(stage => ({ ...stage, agentId })) };
};

describe('applyContentUpdate: только разметка', () => {
  const written = makeChapter({
    content: 'Ирис сжала компас. Дверь закрылась.',
    contentUpdatedAt: 1000,
    pendingRun: run(1000),
    stageMarks: { analysis: { critic: 900 } },
  });

  const next = applyContentUpdate(written, {
    content: '**Ирис** сжала *компас*.\n> Дверь закрылась.',
    stamp: 2000,
    saveSnapshot: true,
  });

  it('версия текста не сдвигается', () => {
    expect(next.contentUpdatedAt).toBe(1000);
  });

  it('срез истории не снимается', () => {
    expect(next.contentHistory).toEqual(written.contentHistory);
  });

  it('провенанс прогона цел: pendingRun на месте, `run` не появился', () => {
    expect(next.pendingRun).toEqual(written.pendingRun);
    expect(next.run).toBeUndefined();
  });

  it('отметки этапов не сбрасываются', () => {
    expect(next.stageMarks).toEqual(written.stageMarks);
  });

  it('текст обновлён, объём считается без маркеров', () => {
    expect(next.content).toContain('**Ирис**');
    expect(next.wordCount).toBe(5);
  });
});

describe('applyContentUpdate: правка текста', () => {
  it('двигает версию, сбрасывает pendingRun и снимает срез', () => {
    const written = makeChapter({
      content: 'Ирис сжала компас.',
      contentUpdatedAt: 1000,
      pendingRun: run(1000),
    });

    const next = applyContentUpdate(written, {
      content: 'Ирис сжала карту.',
      stamp: 2000,
      saveSnapshot: true,
    });

    expect(next.contentUpdatedAt).toBe(2000);
    expect(next.pendingRun).toBeUndefined();
    expect(next.contentHistory).toHaveLength(1);
    expect(next.contentHistory[0].content).toBe('Ирис сжала компас.');
  });

  it('промоутит прогон, стартовавший из заменённой версии текста', () => {
    const written = makeChapter({
      content: 'Ирис сжала компас.',
      contentUpdatedAt: 1000,
      pendingRun: run(1000),
    });

    const next = applyContentUpdate(written, { content: 'Ирис сжала карту.', stamp: 2000 });

    expect(next.run?.textUpdatedAt).toBe(2000);
    expect(next.run?.stages[0].agentId).toBe('writer');
  });

  it('ручная правка не приписывается прогону другой версии', () => {
    const written = makeChapter({
      content: 'Текст прогона.',
      contentUpdatedAt: 2000,
      run: run(2000),
      pendingRun: run(1000),
    });

    const next = applyContentUpdate(written, { content: 'Правка вручную.', stamp: 3000 });

    expect(next.run?.textUpdatedAt).toBe(2000);
    expect(next.contentUpdatedAt).toBe(3000);
  });

  it('висящий маркер — это правка текста, а не разметка', () => {
    const written = makeChapter({ content: 'Он вошёл.', contentUpdatedAt: 1000 });

    const next = applyContentUpdate(written, { content: '**Он вошёл.', stamp: 2000 });

    expect(next.contentUpdatedAt).toBe(2000);
  });

  it('ревизия закрывает замечания автора как «применено»', () => {
    const written = makeChapter({
      content: 'Тьма сгущалась над лесом, и фонарь погас.',
      contentUpdatedAt: 1000,
      pendingRun: runBy('reviser', 1000),
      styleFeedback: {
        marks: [{ id: 'm1', verdict: 'bad', quote: 'Тьма сгущалась', createdAt: 0 }],
        notes: [],
      },
    });

    const next = applyContentUpdate(written, {
      content: 'Лес стоял тихо, фонарь ровно горел.',
      stamp: 2000,
    });

    expect(next.styleFeedback?.marks[0].appliedAt).toBe(2000);
    expect(next.styleFeedback?.marks[0].orphanedAt).toBeUndefined();
  });

  it('ручная правка оставляет замечания «устаревшими», а не применёнными', () => {
    const written = makeChapter({
      content: 'Тьма сгущалась над лесом, и фонарь погас.',
      contentUpdatedAt: 1000,
      styleFeedback: {
        marks: [{ id: 'm1', verdict: 'bad', quote: 'Тьма сгущалась', createdAt: 0 }],
        notes: [],
      },
    });

    const next = applyContentUpdate(written, { content: 'Другое начало главы.', stamp: 2000 });

    expect(next.styleFeedback?.marks[0].orphanedAt).toBe(2000);
    expect(next.styleFeedback?.marks[0].appliedAt).toBeUndefined();
  });

  it('правка только разметки провенанс замечаний не трогает', () => {
    const written = makeChapter({
      content: 'Тьма сгущалась над лесом.',
      contentUpdatedAt: 1000,
      styleFeedback: {
        marks: [{ id: 'm1', verdict: 'bad', quote: 'Тьма сгущалась', createdAt: 0 }],
        notes: [],
      },
    });

    const next = applyContentUpdate(written, {
      content: '**Тьма** сгущалась над лесом.',
      stamp: 2000,
    });

    expect(next.styleFeedback).toEqual(written.styleFeedback);
  });

  it('саммари и идеи меняются в обеих ветках', () => {
    const written = makeChapter({ content: 'Он вошёл.', contentUpdatedAt: 1000, summary: 'Старое' });

    const markup = applyContentUpdate(written, {
      content: '**Он** вошёл.',
      stamp: 2000,
      summary: 'Новое',
      continuationSuggestions: ['Открыть дверь.'],
    });
    expect(markup.summary).toBe('Новое');
    expect(markup.continuationSuggestions).toEqual(['Открыть дверь.']);
    expect(markup.contentUpdatedAt).toBe(1000);

    const text = applyContentUpdate(written, { content: 'Он вышел.', stamp: 2000 });
    expect(text.summary).toBe('Старое');
    expect(text.continuationSuggestions).toBeUndefined();
  });
});

describe('applyContentUpdate: идентичная запись', () => {
  const written = makeChapter({
    content: 'Ирис сжала компас.',
    contentUpdatedAt: 1000,
    pendingRun: run(1000),
  });

  it('не двигает версию текста и не сбрасывает провенанс прогона', () => {
    const next = applyContentUpdate(written, {
      content: 'Ирис сжала компас.',
      stamp: 2000,
      saveSnapshot: true,
    });
    expect(next.contentUpdatedAt).toBe(1000);
    expect(next.pendingRun).toEqual(written.pendingRun);
    expect(next.contentHistory).toEqual(written.contentHistory);
  });
});
