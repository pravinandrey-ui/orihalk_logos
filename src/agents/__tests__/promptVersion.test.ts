import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { DEFAULT_AGENT_CONFIGS } from '../prompts/builtin';
import { META_AGENT_CONFIGS } from '../prompts/meta';
import { DEFAULT_PROMPTS_VERSION } from '../prompts/version';
import type { AgentConfig } from '../../types/agent';

/**
 * Страж версии промптов.
 *
 * Дефолтные промпты — это продуктовый текст: его правка меняет поведение всех
 * книг, поэтому она обязана сопровождаться бампом `DEFAULT_PROMPTS_VERSION`
 * (иначе у пользователей не появится уведомление «Доступны обновлённые дефолты»).
 *
 * Механика: отпечаток (sha256) канонической проекции промптов сравнивается с
 * базой в `promptFingerprint.baseline.json`. Файл создаётся при первом прогоне
 * и коммитится; дальше любая правка текста роняет тест.
 *
 * Изменили промпт осознанно:
 *   1) поднимите `DEFAULT_PROMPTS_VERSION` в `src/agents/prompts/version.ts`;
 *   2) база пересчитается сама на следующем прогоне (то же делает
 *      `npm run prompts:hash`, если хочется обновить файл заранее).
 *
 * Перегенерация по факту смены версии, а не «всегда»: страж ловит именно правку
 * без бампа — версии совпадают, отпечатки разные. Как только версия поднята, это
 * и есть санкция автора на изменение продуктового текста.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const BASELINE = resolve(HERE, 'promptFingerprint.baseline.json');

/** Канонический отпечаток: id + имя + текст, в стабильном порядке. */
function computePromptsHash(): string {
  const entries: AgentConfig[] = [
    ...Object.values(DEFAULT_AGENT_CONFIGS),
    ...Object.values(META_AGENT_CONFIGS),
  ];
  const projection = entries
    .map(agent => `${agent.id}\u0000${agent.name}\u0000${agent.systemPrompt}`)
    .sort()
    .join('\n');
  return createHash('sha256').update(projection, 'utf8').digest('hex');
}

describe('версия дефолтных промптов', () => {
  it('номер версии — положительное целое', () => {
    expect(Number.isInteger(DEFAULT_PROMPTS_VERSION)).toBe(true);
    expect(DEFAULT_PROMPTS_VERSION).toBeGreaterThan(0);
  });

  it('текст промптов не менялся без бампа версии', () => {
    const current = { version: DEFAULT_PROMPTS_VERSION, hash: computePromptsHash() };

    if (!existsSync(BASELINE)) {
      // Первый прогон: фиксируем базу (файл коммитится вместе с изменением).
      writeFileSync(BASELINE, `${JSON.stringify(current, null, 2)}\n`, 'utf8');
    }

    const stored = JSON.parse(readFileSync(BASELINE, 'utf8')) as {
      version: number;
      hash: string;
    };

    // Версия поднята — правка текста санкционирована, база пересчитывается.
    if (current.version > stored.version) {
      writeFileSync(BASELINE, `${JSON.stringify(current, null, 2)}\n`, 'utf8');
      return;
    }

    expect(
      current,
      'Текст дефолтных промптов изменился. Поднимите DEFAULT_PROMPTS_VERSION ' +
        'и выполните `npm run prompts:hash`, чтобы обновить базу.'
    ).toEqual(stored);
  });

  it('у каждого агента есть непустой системный промпт', () => {
    for (const agent of [...Object.values(DEFAULT_AGENT_CONFIGS), ...Object.values(META_AGENT_CONFIGS)]) {
      expect(agent.systemPrompt.trim().length).toBeGreaterThan(0);
    }
  });
});
