import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { GENRE_SET_IDS, PROMPT_SET_IDS, type PromptSetId } from '../prompts/sets/types';
import { getPromptSetDefaults, promptSetHasOverride } from '../prompts/sets';
import { PROMPT_SET_VERSIONS } from '../prompts/sets/version';
import { DEFAULT_PROMPTS_VERSION } from '../prompts/version';
import type { AgentId } from '../../types/agent';

/**
 * Страж версий наборов промптов.
 *
 * У каждого набора своя версия и свой отпечаток: правка текста жанрового набора
 * бампает только его, а не все двадцать. Поэтому в отпечаток входят **только
 * собственные тексты набора** (`promptSetHasOverride`) — иначе правка ядра
 * роняла бы восемнадцать жанровых стражей сразу и требовала восемнадцати бампов.
 *
 * Механика та же, что в `promptVersion.test.ts`: файл
 * `promptSetFingerprint.<setId>.json` создаётся при первом прогоне, дальше любая
 * правка без бампа `PROMPT_SET_VERSIONS[setId]` роняет тест.
 */
const HERE = dirname(fileURLToPath(import.meta.url));

const SETS_WITH_OWN_TEXTS: PromptSetId[] = PROMPT_SET_IDS.filter(
  setId => setId !== 'base' && Object.keys(getPromptSetDefaults(setId)).some(id => promptSetHasOverride(setId, id))
);

function baselinePath(setId: PromptSetId): string {
  return resolve(HERE, `promptSetFingerprint.${setId}.json`);
}

/** Канонический отпечаток собственных текстов набора: id + текст + температура. */
function computeSetHash(setId: PromptSetId): string {
  const defaults = getPromptSetDefaults(setId) as Record<AgentId, { systemPrompt: string; temperature?: number }>;
  const projection = (Object.keys(defaults) as AgentId[])
    .filter(agentId => promptSetHasOverride(setId, agentId))
    .sort()
    .map(agentId => {
      const config = defaults[agentId];
      return `${agentId}\u0000${config.systemPrompt}\u0000${config.temperature ?? ''}`;
    })
    .join('\n');
  return createHash('sha256').update(projection, 'utf8').digest('hex');
}

describe('версии наборов промптов', () => {
  it('версия базового набора — это версия дефолтов', () => {
    expect(PROMPT_SET_VERSIONS.base).toBe(DEFAULT_PROMPTS_VERSION);
  });

  it('у каждого из двадцати наборов есть положительная версия', () => {
    expect(Object.keys(PROMPT_SET_VERSIONS).sort()).toEqual([...PROMPT_SET_IDS].sort());
    for (const setId of PROMPT_SET_IDS) {
      expect(Number.isInteger(PROMPT_SET_VERSIONS[setId])).toBe(true);
      expect(PROMPT_SET_VERSIONS[setId]).toBeGreaterThan(0);
    }
  });

  it('собственные тексты есть у сборника и у каждого жанрового набора', () => {
    expect(SETS_WITH_OWN_TEXTS).toContain('collection');
    expect(SETS_WITH_OWN_TEXTS).toHaveLength(GENRE_SET_IDS.length + 1);
  });

  it.each(SETS_WITH_OWN_TEXTS)('набор «%s» не менялся без бампа версии', setId => {
    const file = baselinePath(setId);
    const current = { version: PROMPT_SET_VERSIONS[setId], hash: computeSetHash(setId) };

    if (!existsSync(file)) {
      // Первый прогон: фиксируем базу (файл коммитится вместе с набором).
      writeFileSync(file, `${JSON.stringify(current, null, 2)}\n`, 'utf8');
    }

    const stored = JSON.parse(readFileSync(file, 'utf8')) as { version: number; hash: string };

    // Версия набора поднята — правка его текстов санкционирована.
    if (current.version > stored.version) {
      writeFileSync(file, `${JSON.stringify(current, null, 2)}\n`, 'utf8');
      return;
    }

    expect(
      current,
      `Текст набора «${setId}» изменился. Поднимите PROMPT_SET_VERSIONS.${setId} ` +
        'и выполните `npm run prompts:hash`.'
    ).toEqual(stored);
  });
});
