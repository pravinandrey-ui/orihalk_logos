import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildCustomAgentUserPrompt,
  buildStageSystemPrompt,
  buildStageUserPrompt,
  buildExternalStagePrompt,
  customAgentInputs,
  DEFAULT_REVISER_CRITIQUE,
} from '../runner';
import {
  AGENT_CONTRACTS,
  BLOCK_MARKERS,
  customInputBlocks,
  getAgentContract,
} from '../runner/stageContracts';
import { AgentInputMode, BUILT_IN_AGENT_IDS, BuiltInAgentId } from '../../types/agent';
import { useAgentStore } from '../../stores/useAgentStore';
import type { Book } from '../../types/book';
import type { PipelineStage } from '../../types/pipeline';
import { stubWebStorage } from '../../test/helpers/storage';

function makeBook(): Book {
  return {
    id: 'b1',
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
      locations: [],
      items: [],
      plotLines: [],
    },
    chapters: [
      {
        id: 'ch1',
        number: 1,
        title: 'Начало',
        plan: 'План первой главы',
        content: 'Ария вошла в лес и услышала вой.',
        wordCount: 8,
        status: 'draft',
      },
    ],
  } as unknown as Book;
}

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

beforeEach(() => {
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const PROMPTABLE: BuiltInAgentId[] = BUILT_IN_AGENT_IDS.filter(id => KIND_BY_AGENT[id]);

describe('stage prompt parity', () => {
  it('builds the same user prompt for the API path and the external chat', () => {
    const book = makeBook();
    for (const agentId of PROMPTABLE) {
      const stage = stageFor(agentId);
      const api = buildStageUserPrompt(book, stage, 1);
      const chat = buildExternalStagePrompt(book, stage, 1);
      expect(chat.userPrompt).toBe(api);
      expect(chat.agentId).toBe(agentId);
      expect(buildStageSystemPrompt(book, stage)).toBe(chat.systemPrompt);
    }
  });

  it('has a contract for every built-in agent that can be a stage', () => {
    for (const agentId of PROMPTABLE) {
      expect(AGENT_CONTRACTS[agentId]).toBeDefined();
      expect(getAgentContract(agentId).kindCompat).toContain(stageFor(agentId).kind);
    }
  });

  it('actually contains the declared required blocks', () => {
    const book = makeBook();
    for (const agentId of PROMPTABLE) {
      const stage = stageFor(agentId);
      const prompt = buildStageUserPrompt(book, stage, 1, { critiqueSummary: 'Ослабить темп' });
      for (const block of getAgentContract(agentId).requiredBlocks) {
        const marker = BLOCK_MARKERS[block];
        if (!marker) continue;
        expect(prompt, `${agentId} → ${block}`).toMatch(marker);
      }
    }
  });

  it('keeps the response format declared by the contract', () => {
    for (const agentId of PROMPTABLE) {
      const format = getAgentContract(agentId).responseFormat;
      const prompt = buildExternalStagePrompt(makeBook(), stageFor(agentId), 1);
      expect(prompt.responseFormat).toBe(format);
    }
  });
});

describe('reviser critique summary', () => {
  it('passes real notes into the prompt', () => {
    const prompt = buildStageUserPrompt(makeBook(), stageFor('reviser'), 1, {
      critiqueSummary: 'Ослабить темп в середине',
    });
    expect(prompt).toContain('Ослабить темп в середине');
  });

  it('оборачивает сводку в паспорт правок и запрещает правку вне него', () => {
    const prompt = buildStageUserPrompt(makeBook(), stageFor('reviser'), 1, {
      critiqueSummary: 'Ослабить темп в середине',
    });

    expect(prompt).toContain('[ПАСПОРТ ПРАВОК]');
    expect(prompt).toContain('Вне паспорта менять нечего');
  });

  it('falls back to a neutral instruction without notes', () => {
    const prompt = buildStageUserPrompt(makeBook(), stageFor('reviser'), 1);
    expect(prompt).toContain(DEFAULT_REVISER_CRITIQUE);
  });
});

describe('editor and critique get style and audience', () => {
  it('editor prompt carries the style profile and audience', () => {
    const prompt = buildStageUserPrompt(makeBook(), stageFor('editor'), 1);
    expect(prompt).toContain('[ТЕКСТ ГЛАВЫ]');
    expect(prompt).toContain('[ЦЕЛЕВАЯ АУДИТОРИЯ]');
  });

  it('critic prompt carries the audience block', () => {
    const prompt = buildStageUserPrompt(makeBook(), stageFor('critic'), 1);
    expect(prompt).toContain('[ЦЕЛЕВАЯ АУДИТОРИЯ]');
  });
});

describe('стиль книги: правила, гибкость и метки главы', () => {
  function bookWithMarks(): Book {
    const book = makeBook();
    book.chapters[0].styleFeedback = {
      marks: [
        {
          id: 'm1',
          verdict: 'bad',
          quote: 'Тьма сгущалась над лесом',
          note: 'штамп финала',
          createdAt: 0,
        },
      ],
      notes: [{ id: 'n1', text: 'Больше действия в диалогах', createdAt: 0 }],
    };
    return book;
  }

  it('ревизор и редактор видят дословные метки главы', () => {
    const book = bookWithMarks();
    for (const agentId of ['reviser', 'editor']) {
      const prompt = buildStageUserPrompt(book, stageFor(agentId), 1, {
        critiqueSummary: 'Ослабить темп',
      });
      expect(prompt, agentId).toMatch(BLOCK_MARKERS.styleFeedback!);
      expect(prompt, agentId).toContain('Тьма сгущалась над лесом');
      expect(prompt, agentId).toContain('Больше действия в диалогах');
    }
  });

  it('писателю метки не уходят: он эту главу ещё не написал', () => {
    const prompt = buildStageUserPrompt(bookWithMarks(), stageFor('writer'), 1);
    expect(prompt).not.toMatch(BLOCK_MARKERS.styleFeedback!);
  });

  it('без меток блока нет — пустой заголовок в промпт не попадает', () => {
    const prompt = buildStageUserPrompt(makeBook(), stageFor('reviser'), 1);
    expect(prompt).not.toMatch(BLOCK_MARKERS.styleFeedback!);
  });

  /**
   * Провенанс замечаний виден и в промпте: применённое (ревизия убрала цитату) и
   * устаревшее (правка мимо ревизии) в блок не едут — иначе один и тот же пункт
   * возвращался бы в каждый следующий прогон.
   */
  it('применённые и устаревшие замечания в промпт не попадают', () => {
    const book = makeBook();
    book.chapters[0].styleFeedback = {
      marks: [
        {
          id: 'm1',
          verdict: 'bad',
          quote: 'Тьма сгущалась над лесом',
          createdAt: 0,
          appliedAt: 10,
        },
      ],
      notes: [{ id: 'n1', text: 'Больше действия в диалогах', createdAt: 0, orphanedAt: 20 }],
    };

    for (const agentId of ['reviser', 'editor']) {
      const prompt = buildStageUserPrompt(book, stageFor(agentId), 1, {
        critiqueSummary: 'Ослабить темп',
      });
      expect(prompt, agentId).not.toMatch(BLOCK_MARKERS.styleFeedback!);
      expect(prompt, agentId).not.toContain('Тьма сгущалась над лесом');
    }
  });

  /**
   * «Переписать по замечаниям» больше не собирает паспорт из тех же цитат:
   * единственный источник правок — блок автора, поэтому паспорт без сводки
   * обязан ссылаться на него, а не говорить «правки не заданы».
   */
  it('без сводки паспорт ссылается на блок замечаний автора', () => {
    const prompt = buildStageUserPrompt(bookWithMarks(), stageFor('reviser'), 1);

    expect(prompt).toMatch(BLOCK_MARKERS.styleFeedback!);
    expect(prompt).toContain('[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]');
    expect(prompt).not.toContain(DEFAULT_REVISER_CRITIQUE);
  });

  it('правила книги и строка гибкости доезжают до писателя', () => {
    const book = makeBook();
    book.styleConfig = {
      ...book.styleConfig!,
      styleRules: ['Напряжение через действие'],
      styleVariance: 'free',
    };
    const prompt = buildStageUserPrompt(book, stageFor('writer'), 1);

    expect(prompt).toContain('[ПРАВИЛА СТИЛЯ КНИГИ]');
    expect(prompt).toContain('Напряжение через действие');
    expect(prompt).toContain('Гибкость манеры: Свободно');
  });

  it('без явной гибкости действует «сбалансированно»', () => {
    const prompt = buildStageUserPrompt(makeBook(), stageFor('writer'), 1);
    expect(prompt).toContain('Гибкость манеры: Сбалансированно');
  });
});

/**
 * Блоки графа повествования. Фокал и ветка — условные блоки: у главы без `pov`
 * и без `branchId` их нет вовсе (третье лицо и основная линия — прежнее
 * поведение), а у главы с ними они обязаны доехать до писателя, редактора и
 * ревизора. Без этого структурная настройка осталась бы настройкой в никуда.
 */
describe('точка зрения и ветка в промпте', () => {
  function bookWithPov(): Book {
    const book = makeBook();
    book.chapters[0].pov = 'Ария';
    return book;
  }

  function bookWithBranch(): Book {
    const book = makeBook();
    book.chapters.push({
      ...book.chapters[0],
      id: 'ch2',
      number: 2,
      title: 'Вариант',
      predecessorIds: ['ch1'],
      branchId: 'br1',
    } as Book['chapters'][number]);
    book.branches = [{ id: 'br1', title: 'Ирис уходит', forkChapterId: 'ch1' }];
    return book;
  }

  it('фокал доезжает до писателя, редактора и ревизора', () => {
    for (const agentId of ['writer', 'editor', 'reviser']) {
      const prompt = buildStageUserPrompt(bookWithPov(), stageFor(agentId), 1);
      expect(prompt, agentId).toMatch(BLOCK_MARKERS.pov!);
      expect(prompt, agentId).toContain('Ария');
    }
  });

  it('без точки зрения блока нет — промпт не меняется', () => {
    for (const agentId of ['writer', 'editor', 'reviser']) {
      const prompt = buildStageUserPrompt(makeBook(), stageFor(agentId), 1);
      expect(prompt, agentId).not.toMatch(BLOCK_MARKERS.pov!);
    }
  });

  it('блок ветки называет развилку и снимает канон основной линии', () => {
    const prompt = buildStageUserPrompt(bookWithBranch(), stageFor('writer'), 2);

    expect(prompt).toMatch(BLOCK_MARKERS.branch!);
    expect(prompt).toContain('Ирис уходит');
    expect(prompt).toContain('после главы 1');
  });

  it('у главы основной линии блока ветки нет', () => {
    const prompt = buildStageUserPrompt(bookWithBranch(), stageFor('writer'), 1);
    expect(prompt).not.toMatch(BLOCK_MARKERS.branch!);
  });
});

describe('custom agents', () => {
  function addCustom(inputMode: AgentInputMode): string {
    return useAgentStore.getState().addCustomAgent({
      name: 'Свой аналитик',
      role: 'Аналитик',
      description: '',
      responseFormat: 'text',
      temperature: 0.5,
      systemPrompt: 'Ты аналитик.',
      inputMode,
      customTaskHint: 'Оцени ритм',
    });
  }

  it('feeds both canon and chapter text in the combined mode', () => {
    const id = addCustom('context-chapter');
    const prompt = buildStageUserPrompt(makeBook(), stageFor(id), 1);
    expect(prompt).toContain('[АКТУАЛЬНЫЕ ПЕРСОНАЖИ');
    expect(prompt).toContain('[ТЕКСТ ГЛАВЫ]');
    expect(prompt).toContain('Оцени ритм');
  });

  it('omits the chapter text in the plain context mode', () => {
    const id = addCustom('context');
    const prompt = buildStageUserPrompt(makeBook(), stageFor(id), 1);
    expect(prompt).toContain('[АКТУАЛЬНЫЕ ПЕРСОНАЖИ');
    expect(prompt).not.toContain('[ТЕКСТ ГЛАВЫ]');
  });

  it('keeps only the task in the custom mode', () => {
    const id = addCustom('custom');
    const prompt = buildStageUserPrompt(makeBook(), stageFor(id), 1);
    expect(prompt).not.toContain('[АКТУАЛЬНЫЕ ПЕРСОНАЖИ');
    expect(prompt).toContain('[ЗАДАЧА]');
  });

  /**
   * Контракт данных своего агента — его режим входа (`customInputBlocks`).
   * Страж держит два утверждения: промпт содержит ровно объявленные блоки и
   * ручной запуск (`customAgentInputs`) собирает тот же промпт, что пайплайн.
   * Без него «Контекст + текст главы» в одном канале молча терял данные.
   */
  it('feeds exactly the blocks declared by the input mode', () => {
    const book = makeBook();
    const promptOf = (id: string) => buildStageUserPrompt(book, stageFor(id), 1);

    const contextId = addCustom('context');
    const contextPrompt = promptOf(contextId);
    expect(customInputBlocks('context')).toEqual(['context']);
    expect(contextPrompt).toMatch(BLOCK_MARKERS.context!);
    expect(contextPrompt).not.toMatch(BLOCK_MARKERS.chapter!);
    expect(contextPrompt).not.toMatch(BLOCK_MARKERS.plan!);

    const textId = addCustom('chapter-content');
    const textPrompt = promptOf(textId);
    expect(customInputBlocks('chapter-content')).toEqual(['chapter']);
    expect(textPrompt).toMatch(BLOCK_MARKERS.chapter!);
    expect(textPrompt).not.toMatch(BLOCK_MARKERS.context!);
    expect(textPrompt).not.toMatch(BLOCK_MARKERS.plan!);

    const planId = addCustom('plan');
    const planPrompt = promptOf(planId);
    expect(customInputBlocks('plan')).toEqual(['plan']);
    expect(planPrompt).toMatch(BLOCK_MARKERS.plan!);
    expect(planPrompt).not.toMatch(BLOCK_MARKERS.context!);
    expect(planPrompt).not.toMatch(BLOCK_MARKERS.chapter!);

    const bothId = addCustom('context-chapter');
    const bothPrompt = promptOf(bothId);
    expect(customInputBlocks('context-chapter')).toEqual(['context', 'chapter']);
    expect(bothPrompt).toMatch(BLOCK_MARKERS.context!);
    expect(bothPrompt).toMatch(BLOCK_MARKERS.chapter!);
    expect(bothPrompt).not.toMatch(BLOCK_MARKERS.plan!);
  });

  it('builds the same custom prompt for the manual run and the pipeline', () => {
    const book = makeBook();
    const chapter = book.chapters[0];
    for (const mode of ['context', 'chapter-content', 'plan', 'context-chapter', 'custom'] as AgentInputMode[]) {
      const id = addCustom(mode);
      const config = useAgentStore.getState().getConfig(id)!;
      const manual = buildCustomAgentUserPrompt(config, {
        ...customAgentInputs(book, config, 1, chapter),
        task: config.customTaskHint,
      });
      expect(manual, mode).toBe(buildStageUserPrompt(book, stageFor(id), 1));
    }
  });
});
