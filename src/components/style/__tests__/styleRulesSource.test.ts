import { describe, expect, it } from 'vitest';
import { actualStyleFeedback } from '../../../stores/chapterStyleFeedback';

/**
 * «Собрать правила стиля» обобщает только актуальные замечания.
 *
 * Раньше в кандидаты попадали применённые и устаревшие пункты: модель
 * обобщала цитаты, которых в тексте уже нет. Источник — `partitionFeedback(...)
 * .actual`; здесь закреплено именно это правило отбора.
 */

describe('actualStyleFeedback', () => {
  it('оставляет только актуальные метки и заметки', () => {
    const source = actualStyleFeedback({
      marks: [
        {
          id: 'actual',
          verdict: 'bad',
          quote: 'Тьма сгущалась',
          note: 'Штамп',
          createdAt: 1,
        },
        {
          id: 'applied',
          verdict: 'bad',
          quote: 'Фонарь погас',
          note: 'Уже исправлено',
          createdAt: 2,
          appliedAt: 3,
        },
      ],
      notes: [
        { id: 'actual-note', text: 'Больше действия', createdAt: 4 },
        { id: 'orphaned-note', text: 'Больше деталей', createdAt: 5, orphanedAt: 6 },
      ],
    });

    expect(source.marks.map(mark => mark.id)).toEqual(['actual']);
    expect(source.notes.map(note => note.id)).toEqual(['actual-note']);
  });

  it('пустой набор остаётся пустым', () => {
    expect(actualStyleFeedback(undefined)).toEqual({ marks: [], notes: [] });
  });
});
