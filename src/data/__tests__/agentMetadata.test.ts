import { describe, expect, it } from 'vitest';
import { getBuiltInAgentDefaults } from '../../agents/prompts/defaults';
import { BUILT_IN_AGENT_IDS } from '../../types/agent';
import { AGENT_CONTRACTS } from '../../agents/runner/stageContracts';

/**
 * Ревизия встроенных агентов (план, этап 3.5): метаданные обязаны описывать
 * тот же контракт, что написан в системном промпте и в матрице этапов. Сам
 * текст промпта здесь не оценивается — только честность подписей.
 */
const defaults = getBuiltInAgentDefaults();

describe('метаданные встроенных агентов', () => {
  it('у всех восьми агентов заполнены имя, роль, описание и промпт', () => {
    expect(Object.keys(defaults).sort()).toEqual([...BUILT_IN_AGENT_IDS].sort());
    for (const id of BUILT_IN_AGENT_IDS) {
      const agent = defaults[id];
      expect(agent.name.trim(), `имя «${id}»`).not.toBe('');
      expect(agent.role.trim(), `роль «${id}»`).not.toBe('');
      expect(agent.description.trim(), `описание «${id}»`).not.toBe('');
      for (const marker of ['[РОЛЬ]', '[ЗАДАЧА]', '[ФОРМАТ ВЫВОДА]']) {
        expect(agent.systemPrompt, `«${id}»: нет ${marker}`).toContain(marker);
      }
    }
  });

  it('формат ответа совпадает с контрактом этапа', () => {
    for (const id of BUILT_IN_AGENT_IDS) {
      expect(defaults[id].responseFormat, `формат «${id}»`).toBe(
        AGENT_CONTRACTS[id].responseFormat
      );
    }
  });

  it('описания не обещают то, чего нет в промпте', () => {
    const outliner = defaults.outliner;
    expect(outliner.description).not.toMatch(/трёхакт|трехакт/i);
    expect(outliner.description).toMatch(/план главы/i);

    const writer = defaults.writer;
    expect(writer.description).not.toMatch(/утвержденному/);
    expect(writer.description).toMatch(/утверждённому/);

    const extractor = defaults.entityExtractor;
    expect(extractor.description).toMatch(/паспортом главы/i);
    expect(extractor.systemPrompt).toMatch(/ПАСПОРТ главы|паспорт главы/i);

    const reviser = defaults.reviser;
    expect(reviser.description).toMatch(/патч/i);
    expect(reviser.description).toMatch(/переписыван/i);
    expect(reviser.systemPrompt).toMatch(/ПОЛНОЕ ПЕРЕПИСЫВАНИЕ/);

    const critic = defaults.critic;
    expect(critic.description).toMatch(/1–10/);
    expect(critic.systemPrompt).toMatch(/1–10/);

    const beta = defaults.betaReader;
    expect(beta.description).toMatch(/эмоциональная кривая/i);
    expect(beta.systemPrompt).toMatch(/ЭМОЦИОНАЛЬНАЯ КРИВАЯ/);
  });

  it('русские имена без латинских подписей', () => {
    for (const id of BUILT_IN_AGENT_IDS) {
      expect(defaults[id].name, `имя «${id}»`).not.toMatch(/\([A-Za-z]/);
    }
    // Имя входит в отпечаток дефолтов, поэтому орфография не правится без бампа
    // версии промптов: здесь проверяем только отсутствие латинской подписи.
    expect(defaults.continuityChecker.name).toMatch(/непрерывности/i);
  });
});
