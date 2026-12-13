import { describe, expect, it } from 'vitest';
import { DEFAULT_AGENT_CONFIGS } from '../prompts/builtin';
import { META_AGENT_CONFIGS } from '../prompts/meta';

/**
 * Страж имён агентов: интерфейс без англицизмов.
 *
 * Имя агента — это подпись плитки, заголовок диалога «Внешний чат: …» и
 * плейсхолдер `{{agentName}}` шаблона обёртки. До 0.5.46 оно печаталось двумя
 * алфавитами сразу («Мастер прозы (Writer)»), хотя `docs/prompts/registry.md`
 * называет агентов только по-русски. Поэтому проверка идёт по имени, а не по
 * тексту промпта: латиница внутри системного промпта — норма (JSON-схемы,
 * термины), скобка после имени — нет.
 */
const ALL_AGENTS = [...Object.values(DEFAULT_AGENT_CONFIGS), ...Object.values(META_AGENT_CONFIGS)];

describe('имена встроенных агентов', () => {
  it('по-русски, без латинской скобки', () => {
    for (const agent of ALL_AGENTS) {
      expect(agent.name, `имя «${agent.id}»`).toMatch(/^[^A-Za-z()]+$/);
      expect(agent.name.trim(), `имя «${agent.id}» с лишними пробелами`).toBe(agent.name);
    }
  });

  it('имена уникальны', () => {
    const names = ALL_AGENTS.map(agent => agent.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
