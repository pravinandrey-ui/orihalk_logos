import { describe, it, expect } from 'vitest';
import { mergeContinuity, runStructuralContinuity } from '../structuralContinuity';
import type { Book } from '../../types/book';
import type { ContinuityCheckResult, ContinuityIssue } from '../../types/agent';
import type { EntitiesState } from '../../types/entities';

/** Чистая Библия: ни разрушенных локаций «в кадре», ни мёртвых владельцев. */
function baseEntities(): EntitiesState {
  return {
    characters: [
      { id: 'c1', name: 'Ария', status: 'active', description: 'героиня', location: 'l1', inventory: [] },
      { id: 'c2', name: 'Иван', status: 'deceased', description: 'погиб в первой главе', inventory: [] },
    ],
    locations: [
      { id: 'l1', name: 'Терем', status: 'active', description: 'дом' },
      { id: 'l2', name: 'Руины', status: 'destroyed', description: 'бывшая крепость' },
    ],
    items: [
      { id: 'i1', name: 'Клинок', status: 'active', description: 'меч' },
      { id: 'i2', name: 'Медальон', status: 'active', description: 'украшение' },
    ],
    plotLines: [],
  };
}

function makeBook(entities: EntitiesState = baseEntities()): Book {
  return {
    id: 'b1',
    title: 'Тестовая книга',
    genre: 'Фэнтези',
    synopsis: '',
    updatedAt: 1,
    entities,
    chapters: [],
  } as unknown as Book;
}

function issueFor(result: ContinuityCheckResult, entityName: string): ContinuityIssue | undefined {
  return result.issues.find(i => i.entityName === entityName);
}

describe('runStructuralContinuity: инварианты Библии', () => {
  it('flags an active item whose owner is deceased', () => {
    const entities = baseEntities();
    entities.items[0].ownerId = 'c2';

    const result = runStructuralContinuity(makeBook(entities));

    const issue = issueFor(result, 'Клинок');
    expect(issue?.severity).toBe('warning');
    expect(issue?.source).toBe('local');
    expect(result.hasIssues).toBe(true);
  });

  it('flags an item left in a destroyed location', () => {
    const entities = baseEntities();
    entities.items[1].locationId = 'l2';

    const issue = issueFor(runStructuralContinuity(makeBook(entities)), 'Медальон');

    expect(issue?.severity).toBe('warning');
    expect(issue?.issue).toContain('Руины');
  });

  it('flags a living character staying in a destroyed location', () => {
    const entities = baseEntities();
    entities.characters[0].location = 'l2';

    const issue = issueFor(runStructuralContinuity(makeBook(entities)), 'Ария');

    expect(issue?.severity).toBe('warning');
    expect(issue?.issue).toContain('разрушенной локации');
  });

  it('flags an active plot line whose members are all dead', () => {
    const entities = baseEntities();
    entities.plotLines.push({
      id: 'p1',
      name: 'Месть',
      status: 'in_progress',
      involvedCharacters: ['c2'],
      description: 'линия мести',
    });

    const issue = issueFor(runStructuralContinuity(makeBook(entities)), 'Месть');

    expect(issue?.severity).toBe('warning');
  });

  it('treats a deceased character with inventory as an informational note', () => {
    const entities = baseEntities();
    entities.characters[1].inventory = ['меч'];

    const issue = issueFor(runStructuralContinuity(makeBook(entities)), 'Иван');

    expect(issue?.severity).toBe('info');
    // Только info — значит противоречий «на критику» нет.
    expect(runStructuralContinuity(makeBook(entities)).hasIssues).toBe(false);
  });

  it('stays silent on a clean book', () => {
    const result = runStructuralContinuity(makeBook());

    expect(result.issues).toHaveLength(0);
    expect(result.hasIssues).toBe(false);
    expect(result.score).toBe(100);
  });
});

describe('runStructuralContinuity: упоминания в тексте', () => {
  it('flags a deceased character performing an action (strong verb -> critical)', () => {
    const result = runStructuralContinuity(makeBook(), 'Иван вошёл в комнату и закрыл дверь.');

    const issue = issueFor(result, 'Иван');
    expect(issue?.severity).toBe('critical');
    expect(result.hasIssues).toBe(true);
  });

  it('downgrades an ambiguous action verb to a warning', () => {
    const result = runStructuralContinuity(makeBook(), 'Иван улыбнулся и кивнул.');

    expect(issueFor(result, 'Иван')?.severity).toBe('warning');
  });

  it('does not flag a legitimate mention without an action verb', () => {
    // «Могила Ивана» — легитимное упоминание погибшего, глагола действия нет.
    const result = runStructuralContinuity(makeBook(), 'Могила Ивана стоит у дороги.');

    expect(result.issues).toHaveLength(0);
    expect(result.hasIssues).toBe(false);
  });

  it('flags a lost item used in the text', () => {
    const entities = baseEntities();
    entities.items[0].status = 'lost';

    const issue = issueFor(
      runStructuralContinuity(makeBook(entities), 'Ария сжала Клинок в ладони.'),
      'Клинок'
    );

    expect(issue?.severity).toBe('warning');
    expect(issue?.issue).toContain('Потерянный предмет');
  });

  it('flags a destroyed location involved in the action', () => {
    const issue = issueFor(runStructuralContinuity(makeBook(), 'Ария вошла в Руины.'), 'Руины');

    expect(issue?.severity).toBe('warning');
  });

  it('does not analyse the text when no chapter content is provided', () => {
    const entities = baseEntities();
    entities.items[0].status = 'lost';

    const result = runStructuralContinuity(makeBook(entities));

    expect(result.issues).toHaveLength(0);
  });
});

describe('mergeContinuity', () => {
  function localIssue(partial: Partial<ContinuityIssue> = {}): ContinuityIssue {
    return {
      severity: 'critical',
      issue: 'Погибший персонаж Иван действует в тексте',
      entityName: 'Иван',
      explanation: '',
      suggestion: '',
      source: 'local',
      ...partial,
    };
  }

  /** Замечание от ИИ: без явного `source` (слияние должно проставить его само). */
  function llmIssue(partial: Partial<ContinuityIssue> = {}): ContinuityIssue {
    return {
      severity: 'warning',
      issue: 'Замечание ИИ',
      explanation: '',
      suggestion: '',
      ...partial,
    };
  }

  it('de-duplicates by entity name and normalized text', () => {
    const structural: ContinuityCheckResult = {
      hasIssues: true,
      score: 79,
      issues: [localIssue()],
      positiveHighlights: ['Хорошая сцена'],
    };
    const llm: ContinuityCheckResult = {
      hasIssues: true,
      score: 60,
      issues: [
        // То же замечание (другой регистр и пунктуация) — после слияния остаётся одно.
        llmIssue({
          severity: 'critical',
          issue: 'погибший персонаж иван действует в тексте!',
          entityName: 'Иван',
        }),
        llmIssue({ issue: 'Ария была в двух местах', entityName: 'Ария' }),
      ],
      positiveHighlights: ['Сильный диалог'],
    };

    const merged = mergeContinuity(structural, llm);

    expect(merged.issues).toHaveLength(2);
    expect(merged.issues[0].source).toBe('local');
    // ИИ-замечания без явного источника помечаются как «ИИ».
    expect(merged.issues[1].source).toBe('llm');
    expect(merged.score).toBe(60);
    expect(merged.hasIssues).toBe(true);
    expect(merged.positiveHighlights).toEqual(['Хорошая сцена', 'Сильный диалог']);
  });

  it('returns the local result untouched when the AI check is absent', () => {
    const structural: ContinuityCheckResult = {
      hasIssues: false,
      score: 100,
      issues: [
        {
          severity: 'info',
          issue: 'Заметка',
          entityName: 'Ария',
          explanation: '',
          suggestion: '',
          source: 'local',
        },
      ],
      positiveHighlights: [],
    };

    const merged = mergeContinuity(structural, null);

    expect(merged.issues).toHaveLength(1);
    // Только info — значит серьёзных противоречий нет.
    expect(merged.hasIssues).toBe(false);
    expect(merged.score).toBe(100);
  });

  it('caps the score when a critical issue is present', () => {
    const merged = mergeContinuity(null, {
      hasIssues: true,
      score: 100,
      issues: [localIssue({ source: undefined })],
      positiveHighlights: [],
    });

    expect(merged.score).toBeLessThanOrEqual(50);
  });
});
