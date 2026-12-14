import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  PROMPT_BLOCK_ORDER,
  PROMPT_BLOCK_STABILITY,
  buildStagePromptParts,
  buildStageUserPrompt,
  type PromptBlockId,
} from '../runner';
import { BLOCK_MARKERS } from '../runner/stageContracts';
import { BUILT_IN_AGENT_IDS, type BuiltInAgentId } from '../../types/agent';
import type { Book } from '../../types/book';
import type { PipelineStage } from '../../types/pipeline';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * Страж формы промпта для prompt cache.
 *
 * Провайдеры кэшируют **общее начало** запроса. Значит выигрыш даёт не «короткий
 * промпт», а такой, у которого стабильные блоки (ориентиры, стиль, аудитория)
 * стоят сверху, а изменчивые (контекст Библии, план, текст, паспорт правок) —
 * ниже. Этот тест проверяет свойство, а не текст: порядок блоков и границу
 * стабильного префикса. Работает без сети и без модели.
 */

const KIND_BY_AGENT: Record<string, PipelineStage['kind']> = {
  outliner: 'plan',
  writer: 'prose',
  editor: 'revision',
  entityExtractor: 'world',
  continuityChecker: 'analysis',
  betaReader: 'analysis',
  critic: 'analysis',
  reviser: 'revision',
};

const PROMPTABLE: BuiltInAgentId[] = BUILT_IN_AGENT_IDS.filter(id => KIND_BY_AGENT[id]);

function stageFor(agentId: string): PipelineStage {
  return {
    id: `s-${agentId}`,
    agentId,
    kind: KIND_BY_AGENT[agentId] ?? 'analysis',
    label: agentId,
    icon: 'pen',
    enabled: true,
  } as PipelineStage;
}

/** Маркеры блоков: часть берётся из контракта, остальное — локально. */
const MARKERS: Partial<Record<PromptBlockId, RegExp>> = {
  targets: BLOCK_MARKERS.targets!,
  style: BLOCK_MARKERS.style!,
  audience: BLOCK_MARKERS.audience!,
  context: BLOCK_MARKERS.context!,
  canon: /\[КАНОН КНИГИ\]/,
  voices: /\[ГОЛОСА ПЕРСОНАЖЕЙ\]/,
  dialogue: /\[ДИАЛОГ\]/,
  scene: /\[СЦЕНА\]/,
  quality: /\[ПРОФИЛЬ КАЧЕСТВА ПРОЗЫ\]/,
  finaleCluster: /\[ФИНАЛ И КОНТРАКТ ГЛАВЫ/,
  antiRepeat: /\[НЕ ПОВТОРЯТЬ\]/,
  genreCraft: /\[ЖАНРОВЫЙ КОНТРАКТ\]/,
  scenePlan: /\[КАРТОЧКА СЦЕНЫ\]/,
  continuation: /\[НАПРАВЛЕНИЕ ПРОДОЛЖЕНИЯ\]/,
  finaleRoad: BLOCK_MARKERS.finaleRoad!,
  finalePlan: BLOCK_MARKERS.finalePlan!,
  pov: BLOCK_MARKERS.pov!,
  branch: BLOCK_MARKERS.branch!,
  ideas: BLOCK_MARKERS.ideasInWork!,
  styleMemory: /\[СТИЛЕВАЯ ПАМЯТЬ/i,
  plan: BLOCK_MARKERS.plan!,
  chapter: BLOCK_MARKERS.chapter!,
  passport: BLOCK_MARKERS.critique!,
  feedback: BLOCK_MARKERS.styleFeedback!,
  instruction: /\[ИНСТРУКЦИЯ\]/,
};

function makeBook(): Book {
  return {
    id: 'prefix-book',
    title: 'Книга',
    genre: 'Фэнтези',
    synopsis: 'Синопсис истории',
    createdAt: 0,
    updatedAt: 0,
    targetAudience: { age: 'adult', readerExpectation: 'Динамичный сюжет' },
    styleConfig: {
      selectedAuthors: [],
      selectedGenres: ['Фэнтези'],
      customToneInstructions: '',
      userQuotes: {},
    },
    entities: {
      characters: [{ id: 'c1', name: 'Ария', status: 'active', description: 'героиня' }],
      locations: [{ id: 'l1', name: 'Лес', status: 'active', description: 'тёмный лес' }],
      items: [],
      plotLines: [{ id: 'p1', name: 'Поиск', status: 'in_progress', description: 'линия' }],
    },
    chapters: [],
  } as unknown as Book;
}

/** Книга из семи глав: общей у них должна быть только стабильная часть. */
function bookWithSevenChapters(): Book {
  const book = makeBook();
  for (let n = 1; n <= 7; n += 1) {
    book.chapters.push({
      id: `ch${n}`,
      number: n,
      title: `Глава ${n}`,
      plan: `ПЛАН_ГЛАВЫ_${n}`,
      content: `ТЕКСТ_ГЛАВЫ_${n}`,
      summary: `ИТОГ_ГЛАВЫ_${n}`,
      wordCount: 2,
      status: 'draft',
    } as unknown as Book['chapters'][number]);
  }
  return book;
}

/** Длина общего начала двух строк. */
function commonPrefixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a[i] === b[i]) i += 1;
  return i;
}

beforeEach(() => {
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('стабильный префикс задания', () => {
  it('у глав 1 и 7 одной книги общий префикс — стабильные лиды, а не контекст', () => {
    const book = bookWithSevenChapters();

    const first = buildStagePromptParts(book, stageFor('writer'), 1);
    const seventh = buildStagePromptParts(book, stageFor('writer'), 7);

    // system статичен (инвариант «цифры не в system»), поэтому совпадает.
    expect(first.system).toBe(seventh.system);
    // Префикс книги одинаков в обеих главах — именно это увидит кэш.
    expect(seventh.stablePrefix).toBe(first.stablePrefix);
    expect(first.stablePrefix).toContain('[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]');
    expect(first.stablePrefix).toContain('[СТИЛЕВОЙ ПРОФИЛЬ');

    // Общее начало двух заданий не короче префикса: стабильная часть реально
    // стоит сверху, а не «где-то в середине».
    expect(commonPrefixLength(first.user, seventh.user)).toBeGreaterThanOrEqual(
      first.stablePrefix.length
    );

    // Разложение честное: user = префикс + тело.
    expect(first.body.startsWith(first.stablePrefix)).toBe(false);
    expect(first.stablePrefix + '\n\n' + first.body).toBe(first.user);
  });

  it('у агента без стабильных лидов префикс пуст — не обещаем несуществующий кэш', () => {
    const book = bookWithSevenChapters();
    const parts = buildStagePromptParts(book, stageFor('entityExtractor'), 3);

    expect(parts.stablePrefix).toBe('');
    expect(parts.body).toBe(parts.user);
  });

  it('стабильный префикс не содержит текста главы и паспорта правок', () => {
    const book = bookWithSevenChapters();
    const parts = buildStagePromptParts(book, stageFor('reviser'), 3, {
      critiqueSummary: 'УБРАТЬ_ВОДУ_ИЗ_СЦЕНЫ',
    });

    expect(parts.stablePrefix).not.toContain('ТЕКСТ_ГЛАВЫ_3');
    expect(parts.stablePrefix).not.toContain('УБРАТЬ_ВОДУ_ИЗ_СЦЕНЫ');
    expect(parts.stablePrefix).not.toContain('[ПАСПОРТ ПРАВОК]');
    // Всё изменчивое остаётся в теле задания — оно не потерялось.
    expect(parts.body).toContain('УБРАТЬ_ВОДУ_ИЗ_СЦЕНЫ');
    expect(parts.body).toContain('ТЕКСТ_ГЛАВЫ_3');
  });
});

describe('порядок блоков промпта', () => {
  it('стабильные блоки объявлены выше изменчивых у каждого агента', () => {
    for (const agentId of PROMPTABLE) {
      let seenVolatile = false;
      for (const blockId of PROMPT_BLOCK_ORDER[agentId]) {
        if (PROMPT_BLOCK_STABILITY[blockId] === 'volatile') {
          seenVolatile = true;
        } else {
          expect(seenVolatile, `${agentId}: стабильный блок «${blockId}» ниже изменчивого`).toBe(
            false
          );
        }
      }
    }
  });

  it('фактический промпт идёт в объявленном порядке у каждого агента', () => {
    const book = bookWithSevenChapters();

    for (const agentId of PROMPTABLE) {
      const prompt = buildStageUserPrompt(book, stageFor(agentId), 3, {
        critiqueSummary: 'Ослабить темп',
      });

      let previous = -1;
      for (const blockId of PROMPT_BLOCK_ORDER[agentId]) {
        const marker = MARKERS[blockId];
        if (!marker) continue;
        const at = prompt.search(marker);
        // Условные блоки (идеи, финал, метки автора) могут отсутствовать — это
        // не нарушение порядка, а отсутствие данных.
        if (at < 0) continue;
        expect(at, `${agentId}: блок «${blockId}» стоит не по порядку`).toBeGreaterThan(previous);
        previous = at;
      }
    }
  });
});
