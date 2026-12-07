import { describe, expect, it } from 'vitest';
import { AGENT_CONTRACTS } from '../runner/stageContracts';
import { getBuiltInAgentDefaults } from '../prompts/defaults';
import type { BuiltInAgentId } from '../../types/agent';

/**
 * Страж «промпт ↔ формат ответа».
 *
 * Контракт встроенного агента объявляет `answerShape`, а system-промпт требует
 * вполне конкретную форму ответа. Разъехаться они могут молча: агент «объявлен
 * прозой», а промпт заканчивается «Верни ОДИН валидный JSON-объект» — и разбор
 * ответа ловит прозу как ошибку контракта (или наоборот).
 *
 * Правило вывода формы из промпта намеренно простое и текстовое: маркер
 * `"replacements"` — патчи, «Верни ОДИН валидный JSON-объект» — JSON, иначе
 * проза. Промпты встроенных агентов живут файлами по агенту
 * (`prompts/builtin/<id>.ts`), поэтому маркер виден прямо в тексте.
 */

type Shape = 'prose' | 'json' | 'prose-or-patches';

function shapeFromPrompt(prompt: string): Shape {
  if (prompt.includes('"replacements"')) return 'prose-or-patches';
  if (prompt.includes('Верни ОДИН валидный JSON-объект')) return 'json';
  return 'prose';
}

const configs = getBuiltInAgentDefaults();
const agentIds = Object.keys(AGENT_CONTRACTS) as BuiltInAgentId[];

describe('форма ответа встроенных агентов', () => {
  it('контракт совпадает с требованием system-промпта', () => {
    const mismatched = agentIds
      .filter(id => AGENT_CONTRACTS[id].answerShape !== shapeFromPrompt(configs[id].systemPrompt))
      .map(id => ({
        id,
        declared: AGENT_CONTRACTS[id].answerShape,
        prompt: shapeFromPrompt(configs[id].systemPrompt),
      }));
    expect(mismatched).toEqual([]);
  });

  it('транспорт совпадает с формой: json ⇒ json, проза ⇒ text', () => {
    const mismatched = agentIds
      .filter(id => {
        const contract = AGENT_CONTRACTS[id];
        // `prose-or-patches` объявляет прозу: JSON-режим — решение этапа
        // (`runReviser`), а не декларация агента.
        const expectedFormat = contract.answerShape === 'json' ? 'json' : 'text';
        return contract.responseFormat !== expectedFormat;
      })
      .map(id => AGENT_CONTRACTS[id]);
    expect(mismatched).toEqual([]);
  });

  it('ревизор — патчи или проза, а не чистый JSON', () => {
    expect(AGENT_CONTRACTS.reviser.answerShape).toBe('prose-or-patches');
    expect(AGENT_CONTRACTS.reviser.responseFormat).toBe('text');
    // В system промпт называет режим в кавычках, квадратные скобки ставит
    // задание (`builtinAgents`): проверяем то, что видит сам агент.
    expect(configs.reviser.systemPrompt).toContain('РЕЖИМ: ПОЛНОЕ ПЕРЕПИСЫВАНИЕ');
    expect(configs.reviser.systemPrompt).toContain('полный обновлённый текст главы');
  });

  it('Хранитель мира объявлен JSON', () => {
    expect(AGENT_CONTRACTS.entityExtractor.answerShape).toBe('json');
    expect(configs.entityExtractor.responseFormat).toBe('json');
  });
});
