import { describe, it, expect } from 'vitest';
import type { Chapter } from '../../types/book';
import {
  STYLE_NOTE_MAX,
  STYLE_QUOTE_MAX,
  type ChapterStyleFeedback,
  type StyleMark,
} from '../../types/styleFeedback';
import {
  buildStyleFeedbackBlock,
  buildStyleFeedbackSummary,
  clampNote,
  clampQuote,
  hasStyleFeedback,
  normalizeFeedback,
} from '../styleFeedback';

function mark(overrides: Partial<StyleMark> = {}): StyleMark {
  return {
    id: 'm1',
    verdict: 'bad',
    quote: 'Тьма сгущалась над лесом',
    createdAt: 0,
    ...overrides,
  };
}

function chapterWith(feedback: Chapter['styleFeedback']): Pick<Chapter, 'styleFeedback'> {
  return { styleFeedback: feedback };
}

describe('clampQuote', () => {
  it('схлопывает пробелы и не трогает короткую цитату', () => {
    expect(clampQuote('  Ария   вошла\n в лес  ')).toBe('Ария вошла в лес');
  });

  it('обрезает длинную цитату по границе предложения', () => {
    const text = 'Первое предложение главы. Второе предложение гораздо длиннее первого.';
    expect(clampQuote(text, 40)).toBe('Первое предложение главы.');
  });

  it('без границы предложения режет по слову и ставит многоточие', () => {
    const text = 'аааа бббб вввв гггг дддд';
    const cut = clampQuote(text, 14);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(15);
    expect(cut).not.toContain('дддд');
  });

  it('не выходит за потолок метки по умолчанию', () => {
    expect(clampQuote('слово '.repeat(200)).length).toBeLessThanOrEqual(STYLE_QUOTE_MAX + 1);
  });
});

describe('clampNote', () => {
  it('пустое «почему» становится undefined', () => {
    expect(clampNote('   ')).toBeUndefined();
    expect(clampNote(undefined)).toBeUndefined();
  });

  it('длинную заметку обрезает с многоточием', () => {
    const note = clampNote('а'.repeat(STYLE_NOTE_MAX + 50))!;
    expect(note.length).toBeLessThanOrEqual(STYLE_NOTE_MAX);
    expect(note.endsWith('…')).toBe(true);
  });
});

describe('normalizeFeedback', () => {
  it('снимает пустые цитаты и повторы одного вердикта', () => {
    const normalized = normalizeFeedback({
      marks: [
        mark({ id: 'a' }),
        mark({ id: 'b' }),
        mark({ id: 'c', quote: '   ' }),
        mark({ id: 'd', quote: 'Тьма сгущалась над лесом', verdict: 'good' }),
      ],
      notes: [],
    });

    expect(normalized.marks.map(m => m.id)).toEqual(['a', 'd']);
  });

  it('дедупит заметки по тексту без учёта регистра', () => {
    const normalized = normalizeFeedback({
      marks: [],
      notes: [
        { id: 'n1', text: 'Больше действия', createdAt: 0 },
        { id: 'n2', text: 'больше ДЕЙСТВИЯ', createdAt: 1 },
      ],
    });

    expect(normalized.notes).toHaveLength(1);
  });

  it('пустой набор остаётся пустым без ошибок', () => {
    expect(normalizeFeedback(undefined)).toEqual({ marks: [], notes: [] });
    expect(hasStyleFeedback(undefined)).toBe(false);
  });

  /**
   * Провенанс импорта живёт **на пункте** (`origin: 'import'`), а не в отдельном
   * поле книги: нормализация спредит заметку, поэтому поле сохраняется без
   * правок, а второй блок промпта и второй счётчик не появляются.
   */
  it('сохраняет происхождение заметки импорта', () => {
    const normalized = normalizeFeedback({
      marks: [],
      notes: [
        { id: 'import-1', text: 'нестыковка: Хозяин ждёт дольше', createdAt: 0, origin: 'import' },
      ],
    });

    expect(normalized.notes[0].origin).toBe('import');
  });

  it('импортные заметки считаются «есть что править» и попадают в сводку', () => {
    const feedback: ChapterStyleFeedback = {
      marks: [],
      notes: [
        {
          id: 'import-1',
          text: 'нестыковка: Хозяин ждёт дольше',
          createdAt: 0,
          origin: 'import',
          quote: 'он ждал этого дня',
        },
      ],
    };

    expect(hasStyleFeedback(feedback)).toBe(true);
    expect(buildStyleFeedbackSummary(feedback)).toEqual([
      'Заметка: «он ждал этого дня» — нестыковка: Хозяин ждёт дольше',
    ]);
    expect(buildStyleFeedbackBlock(chapterWith(feedback))).toContain('он ждал этого дня');
  });
});

describe('buildStyleFeedbackBlock', () => {
  it('без меток не появляется вовсе', () => {
    expect(buildStyleFeedbackBlock(undefined)).toBe('');
    expect(buildStyleFeedbackBlock(chapterWith({ marks: [], notes: [] }))).toBe('');
  });

  it('разделяет «так хорошо», «так плохо» и заметки', () => {
    const block = buildStyleFeedbackBlock(
      chapterWith({
        marks: [
          mark({ id: 'g', verdict: 'good', quote: 'Ветер срывал слова', note: 'ритм' }),
          mark({ id: 'b', verdict: 'bad', quote: 'Тьма сгущалась над лесом', note: 'штамп' }),
        ],
        notes: [{ id: 'n', text: 'Больше действия в диалогах', createdAt: 0 }],
      })
    );

    expect(block).toContain('[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]');
    expect(block).toContain('ТАК ХОРОШО');
    expect(block).toContain('Ветер срывал слова');
    expect(block).toContain('ТАК ПЛОХО');
    expect(block).toContain('Тьма сгущалась над лесом');
    expect(block).toContain('ЗАМЕТКИ АВТОРА');
    expect(block).toContain('Больше действия в диалогах');
    expect(block).toContain('почему: штамп');
  });

  it('подблок «так хорошо» не висит пустым', () => {
    const block = buildStyleFeedbackBlock(chapterWith({ marks: [mark()], notes: [] }));
    expect(block).not.toContain('ТАК ХОРОШО');
    expect(block).toContain('ТАК ПЛОХО');
  });
});

describe('buildStyleFeedbackSummary', () => {
  it('берёт только плохие метки и заметки: удачный пример — не замечание', () => {
    const summary = buildStyleFeedbackSummary({
      marks: [
        mark({ id: 'g', verdict: 'good', quote: 'Ветер срывал слова' }),
        mark({ id: 'b', verdict: 'bad', quote: 'Тьма сгущалась', note: 'штамп' }),
      ],
      notes: [{ id: 'n', text: 'Больше действия', createdAt: 0 }],
    });

    expect(summary).toHaveLength(2);
    expect(summary[0]).toContain('Тьма сгущалась');
    expect(summary[0]).toContain('штамп');
    expect(summary[1]).toBe('Больше действия');
    expect(summary.join(' ')).not.toContain('Ветер срывал слова');
  });

  it('без плохих меток и заметок сводка пуста', () => {
    expect(
      buildStyleFeedbackSummary({ marks: [mark({ verdict: 'good' })], notes: [] })
    ).toEqual([]);
  });
});

/**
 * Заметка, снятая с выделения, хранит цитату-якорь. Это не текст правила, а
 * «о каком месте главы речь»: без якоря заметка не находит себя в новом тексте и
 * не инвалидируется после ревизии.
 */
describe('заметка с цитатой', () => {
  it('цитата сохраняется и нормализуется', () => {
    const normalized = normalizeFeedback({
      marks: [],
      notes: [{ id: 'n', text: 'Больше действия', quote: '  Тьма   сгущалась ', createdAt: 0 }],
    });

    expect(normalized.notes[0].quote).toBe('Тьма сгущалась');
  });

  it('дедуп идёт по паре «цитата + текст»: заметки об одном месте не схлопываются', () => {
    const normalized = normalizeFeedback({
      marks: [],
      notes: [
        { id: 'n1', text: 'Больше действия', quote: 'Тьма сгущалась', createdAt: 0 },
        { id: 'n2', text: 'Больше действия', createdAt: 1 },
        { id: 'n3', text: 'больше ДЕЙСТВИЯ', quote: 'тьма сгущалась', createdAt: 2 },
      ],
    });

    expect(normalized.notes.map(item => item.id)).toEqual(['n1', 'n2']);
  });

  it('блок промпта печатает цитату заметки, а не только текст', () => {
    const block = buildStyleFeedbackBlock(
      chapterWith({
        marks: [],
        notes: [{ id: 'n', text: 'Больше действия', quote: 'Тьма сгущалась', createdAt: 0 }],
      })
    );

    expect(block).toContain('«Тьма сгущалась» — Больше действия');
  });
});

/**
 * Провенанс: замечание живёт в книге всегда, но в промпт уходят только
 * актуальные. Применённые (ревизия убрала цитату), устаревшие (правка мимо
 * ревизии) и перенесённые в правила книги молчат — иначе один и тот же пункт
 * ехал бы в ревизию бесконечно.
 */
describe('актуальность замечаний', () => {
  const full: ChapterStyleFeedback = {
    marks: [
      mark({ id: 'actual' }),
      mark({ id: 'applied', quote: 'Фонарь погас', appliedAt: 1 }),
      mark({ id: 'orphaned', quote: 'Вой в темноте', orphanedAt: 2 }),
      mark({ id: 'promoted', quote: 'Багровый закат', promotedAt: 3 }),
    ],
    notes: [
      { id: 'n-actual', text: 'Больше действия', createdAt: 0 },
      { id: 'n-applied', text: 'Меньше описаний', createdAt: 0, appliedAt: 4 },
    ],
  };

  it('hasStyleFeedback считает только актуальные', () => {
    expect(hasStyleFeedback(full)).toBe(true);
    expect(
      hasStyleFeedback({
        marks: [mark({ appliedAt: 1 })],
        notes: [{ id: 'n', text: 'Меньше описаний', createdAt: 0, orphanedAt: 1 }],
      })
    ).toBe(false);
  });

  it('блок не содержит применённых, устаревших и перенесённых пунктов', () => {
    const block = buildStyleFeedbackBlock(chapterWith(full));

    expect(block).toContain('Тьма сгущалась над лесом');
    expect(block).toContain('Больше действия');
    expect(block).not.toContain('Фонарь погас');
    expect(block).not.toContain('Вой в темноте');
    expect(block).not.toContain('Багровый закат');
    expect(block).not.toContain('Меньше описаний');
  });

  it('сводка тоже идёт только по актуальным', () => {
    const summary = buildStyleFeedbackSummary(full);
    expect(summary).toHaveLength(2);
    expect(summary.join(' ')).not.toContain('Фонарь погас');
  });
});
