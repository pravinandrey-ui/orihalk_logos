import { describe, expect, it } from 'vitest';
import {
  resolveStructureFact,
  willRunBookArchitect,
  type StructureFactArgs,
} from '../buildWizardStructure';

/**
 * Факт на шаге «Запуск» и вызов архитектора обязаны совпадать. Раньше подпись
 * обещала «Архитектор книги» при любом режиме — в том числе когда выбран внешний
 * чат и ответ ещё не разобран; в том случае структура не создавалась вовсе.
 */
const args = (overrides: Partial<StructureFactArgs> = {}): StructureFactArgs => ({
  outlineMode: 'agent',
  structureChannel: 'external',
  hasKey: false,
  appliedChatCount: 0,
  parsedChatCount: 0,
  kind: 'book',
  ...overrides,
});

describe('resolveStructureFact', () => {
  it('внешний канал без разобранного ответа не обещает архитектора', () => {
    expect(resolveStructureFact(args())).toBe('external-pending');
    expect(
      willRunBookArchitect({
        generateStructure: true,
        outlineMode: 'agent',
        structureChannel: 'external',
        hasKey: true,
        chatOutlineReady: false,
        kind: 'book',
      })
    ).toBe(false);
  });

  it('разобранный ответ чата применяется и при ручном способе плана', () => {
    expect(resolveStructureFact(args({ appliedChatCount: 3, outlineMode: 'manual' }))).toBe('chat');
  });

  it('разбор при канале API честно назван неиспользованным', () => {
    expect(
      resolveStructureFact(args({ structureChannel: 'api', hasKey: true, parsedChatCount: 4 }))
    ).toBe('chat-unused');
  });

  it('архитектор вызывается только в API с ключом и без готового ответа чата', () => {
    expect(resolveStructureFact(args({ structureChannel: 'api', hasKey: true }))).toBe('architect');
    expect(
      willRunBookArchitect({
        generateStructure: true,
        outlineMode: 'agent',
        structureChannel: 'api',
        hasKey: true,
        chatOutlineReady: false,
        kind: 'book',
      })
    ).toBe(true);
    expect(
      willRunBookArchitect({
        generateStructure: true,
        outlineMode: 'agent',
        structureChannel: 'api',
        hasKey: true,
        chatOutlineReady: true,
        kind: 'book',
      })
    ).toBe(false);
  });

  it('без ключа и при ручном плане архитектор не обещается', () => {
    expect(resolveStructureFact(args({ structureChannel: 'api', hasKey: false }))).toBe('no-key');
    expect(
      resolveStructureFact(args({ structureChannel: 'api', hasKey: true, outlineMode: 'manual' }))
    ).toBe('manual');
  });

  it('у сборника свой архитектор рассказов', () => {
    expect(
      resolveStructureFact(args({ structureChannel: 'api', hasKey: true, kind: 'collection' }))
    ).toBe('collection-architect');
  });
});
