import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildExternalStagePrompt,
  buildOutlinerUserPrompt,
  buildReviserUserPrompt,
  buildWriterUserPrompt,
  getEffectiveAgentConfig,
  resolveAgentSystemPrompt,
} from '../runner';
import { useBookStore } from '../../stores/useBookStore';
import type { Book, ChapterWordRange } from '../../types/book';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeStage } from '../../test/factories';

beforeEach(() => {
  stubWebStorage();
});

function makeBook(chapterWordRange?: ChapterWordRange): Book {
  return {
    id: 'book-1',
    title: 'Пепел и сталь',
    genre: 'Фэнтези',
    synopsis: 'Герои ищут утраченный город.',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      {
        id: 'c1',
        number: 1,
        title: 'Начало',
        plan: 'План первой главы',
        content: '',
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 0,
      },
    ],
    createdAt: 0,
    updatedAt: 0,
    generationConfig: chapterWordRange
      ? {
          steps: ['plan', 'text', 'world'],
          targetChapterCount: 5,
          pauseBetweenChapters: true,
          chapterWordRange,
        }
      : { steps: ['plan', 'text', 'world'], targetChapterCount: 5, pauseBetweenChapters: true },
  };
}

/** Бриф разбирается в структуру один раз и в промпты отдельных глав не попадает. */
const BRIEF_MARKER = 'ПРОРАБОТАННЫЙ ЗАМЫСЕЛ';

function withBrief(book: Book): Book {
  return {
    ...book,
    creativeBrief: {
      conflict: 'Герой должен предать друга.',
      arc: 'От циника к защитнику.',
      finale: 'Герой признаёт вину.',
      turningPoints: ['Раскрытие предательства.'],
      hooks: ['Погоня по крышам.'],
      characters: ['Ирис'],
      locations: ['Порт Кальвейн'],
      parsedAt: 1,
    },
  };
}

describe('бриф не инжектится в промпты отдельных глав', () => {
  it('план, проза и ревизия не содержат блока замысла', () => {
    const book = withBrief(makeBook());

    expect(buildOutlinerUserPrompt(book, 1)).not.toContain(BRIEF_MARKER);
    expect(buildWriterUserPrompt(book, 1, 'План первой главы')).not.toContain(BRIEF_MARKER);
    expect(
      buildReviserUserPrompt('Черновик главы.', 'Слишком много воды.', book)
    ).not.toContain(BRIEF_MARKER);
  });
});

describe('buildWriterUserPrompt — объём из книги в блоке «ЦЕЛЕВЫЕ ОРИЕНТИРЫ»', () => {
  it('цифры называет блок задания, system остаётся статичным', () => {
    const book = makeBook({ min: 800, max: 1600 });
    const system = resolveAgentSystemPrompt(getEffectiveAgentConfig('writer', book), book);

    // Статичный system — условие кэша: никаких «книжных» цифр и плейсхолдеров.
    expect(system).not.toContain('{{chapterWord');
    expect(system).not.toContain('800–1600 слов');
    expect(system).toContain('«ЦЕЛЕВЫЕ ОРИЕНТИРЫ»');

    const prompt = buildWriterUserPrompt(book, 1, 'План первой главы');
    expect(prompt.startsWith('[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]')).toBe(true);
    expect(prompt).toContain('Объём главы: 800–1600 слов.');
    expect(prompt).toContain('[ИНСТРУКЦИЯ]');
    // Объём назван один раз — в блоке ориентиров.
    expect(prompt.split('800–1600').length).toBe(2);
  });

  it('без ориентира промпт не навязывает скрытое число слов', () => {
    const prompt = buildWriterUserPrompt(makeBook(), 1, 'План первой главы');
    expect(prompt).toContain('Объём главы не задан');
    expect(prompt).not.toContain('800–1600');
  });

  it('свой диапазон книги доезжает до блока', () => {
    const book = makeBook({ min: 500, max: 1500 });
    const prompt = buildWriterUserPrompt(book, 1, 'План первой главы');

    expect(prompt).toContain('Объём главы: 500–1500 слов.');
    expect(prompt).not.toContain('800–1600');
  });
});

describe('плейсхолдеры объёма в systemPromptOverride', () => {
  const OVERRIDE = 'Инструкция книги: объём главы — {{chapterWords}} слов (от {{chapterWordMin}}).';
  const stage = makeStage({ id: 'text', agentId: 'writer', systemPromptOverride: OVERRIDE });

  it('API-путь и внешний чат видят диапазон из книги', () => {
    const book = makeBook({ min: 500, max: 1499 });
    book.pipeline = { id: 'book-pipeline', name: 'Книжный', stages: [stage] };

    const effective = getEffectiveAgentConfig('writer', book);
    expect(effective.systemPrompt).toBe(OVERRIDE);
    // runWriter/runReviser и остальные run* используют ту же точку подстановки.
    expect(resolveAgentSystemPrompt(effective, book)).toBe(
      'Инструкция книги: объём главы — 500–1499 слов (от 500).'
    );

    const external = buildExternalStagePrompt(book, stage, 1);
    expect(external.systemPrompt).toBe(
      'Инструкция книги: объём главы — 500–1499 слов (от 500).'
    );
    expect(external.systemPrompt).not.toContain('{{chapterWords}}');
  });

});

describe('объём назван один раз — в блоке «ЦЕЛЕВЫЕ ОРИЕНТИРЫ» задания', () => {
  it('Writer и Reviser несут диапазон в задании, а не в system', () => {
    const book = makeBook({ min: 2500, max: 5000 });
    // Активная книга живёт в единственном сторе — его читают агенты по умолчанию.
    useBookStore.setState({ currentBook: book });

    for (const agentId of ['writer', 'reviser'] as const) {
      const resolved = resolveAgentSystemPrompt(getEffectiveAgentConfig(agentId, book), book);
      expect(resolved, `${agentId}: system должен остаться статичным`).not.toContain('2500–5000');
      expect(resolved).not.toContain('{{chapterWord');
    }

    const writerPrompt = buildWriterUserPrompt(book, 1, 'План');
    const reviserPrompt = buildReviserUserPrompt('Черновик.', 'Критика.', book);
    for (const prompt of [writerPrompt, reviserPrompt]) {
      expect(prompt).toContain('[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]');
      // Ровно один раз: второй экземпляр — это уже «два источника объёма».
      expect(prompt.split('2500–5000').length).toBe(2);
    }
  });
});

describe('buildReviserUserPrompt — сохранение объёма', () => {
  const systemOf = (book: Book) =>
    resolveAgentSystemPrompt(getEffectiveAgentConfig('reviser', book), book);

  it('правило «не растягивай» остаётся в system, цифры — в блоке', () => {
    const system = systemOf(makeBook());

    expect(system).toContain('±15%');
    expect(system).toContain('не растягивай');
    expect(system).toContain('сократи');
    expect(system).not.toContain('800–1600');
  });

  it('свой диапазон книги доезжает до блока задания', () => {
    const prompt = buildReviserUserPrompt('Черновик.', 'Критика.', makeBook({ min: 2500, max: 5000 }));

    expect(prompt).toContain('Объём главы: 2500–5000 слов.');
  });

  it('задание называет объём ровно один раз', () => {
    const prompt = buildReviserUserPrompt(
      'Черновик.',
      'Критика.',
      makeBook({ min: 800, max: 1600 })
    );

    expect(prompt).toContain('[ИНСТРУКЦИЯ]');
    expect(prompt.split('800–1600').length).toBe(2);
  });
});
