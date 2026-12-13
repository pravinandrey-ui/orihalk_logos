import { describe, expect, it } from 'vitest';
import { measureBriefExperiment } from '../briefExperiment';
import { makeBook, makeChapter } from '../../test/factories';
import type { CreativeBrief } from '../../types/creativeBrief';

const FULL: CreativeBrief = {
  mechanism: 'Маяк показывает чужую память.',
  rules: 'Нельзя смотреть дважды.',
  cost: 'Каждый взгляд забирает год.',
  game: 'Смотрители торгуются годами.',
  conflict: 'Сомов ищет копию.',
};

const SCENE = {
  goal: 'Получить копию.',
  obstacle: 'Страж не пускает.',
  turn: 'Печать поддельная.',
  decision: 'Он рвёт копию.',
  cost: 'Теряет доступ.',
};

describe('measureBriefExperiment', () => {
  it('считает красную зону, карточки и замечания', () => {
    const critique = JSON.stringify({
      pacingScore: 7,
      dialogueScore: 7,
      emotionalImpactScore: 7,
      analysisSummary: '',
      strengths: [],
      weaknesses: [],
      concreteSuggestions: [],
      planCompliance: ['Герой не встречает маяк.'],
      genreFindings: [
        { check: 'улика', verdict: 'fail', evidence: 'в финале' },
        { check: 'цена', verdict: 'pass' },
      ],
    });
    const book = makeBook({
      creativeBrief: FULL,
      chapters: [
        makeChapter({ number: 1, content: 'Текст.', scenePlan: SCENE }),
        makeChapter({
          number: 2,
          content: 'Текст.',
          scenePlan: { goal: 'Цель' },
          analysisPayload: { critic: critique, updatedAt: 1 },
        }),
      ],
    });
    const metrics = measureBriefExperiment(book);
    expect(metrics.redZoneFilled).toBe(4);
    expect(metrics.chapters).toBe(2);
    expect(metrics.writtenChapters).toBe(2);
    expect(metrics.sceneCards).toBe(2);
    expect(metrics.sceneCardsReady).toBe(1);
    expect(metrics.planCompliance).toBe(1);
    expect(metrics.genreFailures).toBe(1);
  });

  it('пустой бриф даёт нулевую красную зону, не падая', () => {
    const metrics = measureBriefExperiment(makeBook());
    expect(metrics.redZoneFilled).toBe(0);
    expect(metrics.sceneCards).toBe(0);
  });
});
