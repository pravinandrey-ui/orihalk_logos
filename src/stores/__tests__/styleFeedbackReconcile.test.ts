import { describe, expect, it } from 'vitest';
import {
  partitionFeedback,
  reconcileStyleFeedback,
  styleFeedbackIsActual,
} from '../chapterStyleFeedback';
import type { ChapterStyleFeedback, StyleMark, StyleNote } from '../../types/styleFeedback';

/**
 * Согласование замечаний автора с новым текстом главы.
 *
 * Правило проекта: замечание никогда не исчезает молча — оно меняет группу.
 * «Применено» и «устарело» выводятся из провенанса текста, а не из флага в
 * интерфейсе: `applyContentUpdate` знает, кто заменил текст (ревизия/редактура vs
 * писатель/ручная правка), и передаёт это сюда.
 */
const STAMP = 5000;

function mark(overrides: Partial<StyleMark> = {}): StyleMark {
  return {
    id: overrides.id ?? 'm1',
    verdict: overrides.verdict ?? 'bad',
    quote: overrides.quote ?? 'Тьма сгущалась над лесом',
    note: overrides.note,
    createdAt: 0,
    ...overrides,
  };
}

function note(overrides: Partial<StyleNote> = {}): StyleNote {
  return {
    id: overrides.id ?? 'n1',
    text: overrides.text ?? 'Больше действия в диалогах',
    createdAt: 0,
    ...overrides,
  };
}

function feedback(marks: StyleMark[] = [], notes: StyleNote[] = []): ChapterStyleFeedback {
  return { marks, notes };
}

describe('reconcileStyleFeedback', () => {
  it('цитата на месте — замечание остаётся актуальным', () => {
    const next = reconcileStyleFeedback(
      feedback([mark()], [note({ quote: 'Тьма сгущалась' })]),
      'Тьма сгущалась над лесом, и фонарь погас.',
      'applied',
      STAMP
    );

    expect(next.marks[0].appliedAt).toBeUndefined();
    expect(next.marks[0].orphanedAt).toBeUndefined();
    expect(next.notes[0].appliedAt).toBeUndefined();
  });

  it('ревизия убрала цитату — «применено»', () => {
    const next = reconcileStyleFeedback(
      feedback([mark()], []),
      'Ветер стих, и фонарь снова загорелся.',
      'applied',
      STAMP
    );

    expect(next.marks[0].appliedAt).toBe(STAMP);
    expect(next.marks[0].orphanedAt).toBeUndefined();
  });

  it('ручная правка убрала цитату — «устарело»', () => {
    const next = reconcileStyleFeedback(
      feedback([mark()], []),
      'Совсем другой текст главы.',
      'orphaned',
      STAMP
    );

    expect(next.marks[0].orphanedAt).toBe(STAMP);
    expect(next.marks[0].appliedAt).toBeUndefined();
  });

  it('обрезанная цитата ищется по префиксу: многоточие не ломает поиск', () => {
    const truncated = mark({ quote: 'Тьма сгущалась над лесом, и фонарь…' });
    const survived = reconcileStyleFeedback(
      feedback([truncated], []),
      'Тьма сгущалась над лесом, и фонарь погас совсем.',
      'orphaned',
      STAMP
    );
    const gone = reconcileStyleFeedback(
      feedback([truncated], []),
      'Тьма сгущалась над полем, и фонарь погас.',
      'orphaned',
      STAMP
    );

    expect(survived.marks[0].orphanedAt).toBeUndefined();
    expect(gone.marks[0].orphanedAt).toBe(STAMP);
  });

  it('редакторская разметка в тексте не мешает найти цитату', () => {
    const next = reconcileStyleFeedback(
      feedback([mark({ quote: 'Тьма сгущалась над лесом' })], []),
      '**Тьма**   сгущалась\n> над лесом, и фонарь погас.',
      'orphaned',
      STAMP
    );

    expect(next.marks[0].orphanedAt).toBeUndefined();
  });

  it('вернувшаяся цитата снимает «устарело»', () => {
    const restored = reconcileStyleFeedback(
      feedback([mark({ orphanedAt: 100 })], []),
      'Тьма сгущалась над лесом, и фонарь погас.',
      'orphaned',
      STAMP
    );

    expect(restored.marks[0].orphanedAt).toBeUndefined();
    expect(styleFeedbackIsActual(restored.marks[0])).toBe(true);
  });

  it('уже применённое замечание второй проход не трогает', () => {
    const next = reconcileStyleFeedback(
      feedback([mark({ appliedAt: 100 })], []),
      'Текст без цитаты.',
      'orphaned',
      STAMP
    );

    expect(next.marks[0].appliedAt).toBe(100);
    expect(next.marks[0].orphanedAt).toBeUndefined();
  });

  it('заметка без цитаты не закрывается автоматически — ни ревизией, ни ручной правкой', () => {
    // У заметки без якоря нет способа проверить, выполнено ли замечание, поэтому
    // ревизия не имеет права тихо перевести его в «применено». Пункт остаётся
    // актуальным, пока автор сам не удалит или не перенесёт его.
    for (const outcome of ['applied', 'orphaned'] as const) {
      const next = reconcileStyleFeedback(feedback([], [note()]), 'Новый текст.', outcome, STAMP);

      expect(next.notes[0].appliedAt).toBeUndefined();
      expect(next.notes[0].orphanedAt).toBeUndefined();
      expect(styleFeedbackIsActual(next.notes[0])).toBe(true);
    }
  });

  it('заметка с цитатой закрывается по провенансу, как метка', () => {
    const anchored = note({ quote: 'Тьма сгущалась над лесом' });
    const applied = reconcileStyleFeedback(
      feedback([], [anchored]),
      'Совсем другой текст.',
      'applied',
      STAMP
    );
    const orphaned = reconcileStyleFeedback(
      feedback([], [anchored]),
      'Совсем другой текст.',
      'orphaned',
      STAMP
    );

    expect(applied.notes[0].appliedAt).toBe(STAMP);
    expect(orphaned.notes[0].orphanedAt).toBe(STAMP);
  });
});

describe('partitionFeedback', () => {
  it('раскладывает замечания по трём группам, ничего не теряя', () => {
    const groups = partitionFeedback(
      feedback(
        [
          mark({ id: 'actual', quote: 'Тьма сгущалась над лесом' }),
          mark({ id: 'applied', quote: 'Фонарь погас', appliedAt: 10 }),
          mark({ id: 'orphaned', quote: 'Вой в темноте', orphanedAt: 20 }),
        ],
        [note({ id: 'n-actual' }), note({ id: 'n-applied', appliedAt: 30 })]
      )
    );

    expect(groups.actual.marks.map(item => item.id)).toEqual(['actual']);
    expect(groups.applied.marks.map(item => item.id)).toEqual(['applied']);
    expect(groups.orphaned.marks.map(item => item.id)).toEqual(['orphaned']);
    expect(groups.actual.notes.map(item => item.id)).toEqual(['n-actual']);
    expect(groups.applied.notes.map(item => item.id)).toEqual(['n-applied']);
    expect(groups.orphaned.notes).toEqual([]);
  });

  it('заметка с цитатой остаётся заметкой, а не становится меткой', () => {
    // Регрессия: различитель по наличию `quote` отправлял заметку-якорь в
    // метки — карточка оставалась без вердикта и роняла рендер секции.
    const groups = partitionFeedback(feedback([], [note({ quote: 'Тьма сгущалась' })]));

    expect(groups.actual.marks).toEqual([]);
    expect(groups.actual.notes.map(item => item.id)).toEqual(['n1']);
  });

  it('пустой набор остаётся пустым во всех группах', () => {
    const groups = partitionFeedback(undefined);
    expect(groups).toEqual({
      actual: { marks: [], notes: [] },
      applied: { marks: [], notes: [] },
      orphaned: { marks: [], notes: [] },
    });
  });
});
