import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { BUILT_IN_AGENT_IDS } from '../../types/agent';

/**
 * Страж полноты этапов.
 *
 * Встроенный агент живёт в двух диспетчерах раннера:
 *  - сборка user-промпта (`stagePrompts.buildStageUserPrompt`) — общая для API,
 *    внешнего чата и оценки стоимости, поэтому внешний контур (`externalStage`)
 *    своей ветки больше не держит и разойтись с API не может;
 *  - исполнение этапа через API (`stageRunner.runStageApi`).
 *
 * Добавили агента и забыли ветку — этап молча деградирует в чужой промпт или
 * падает с «неизвестный встроенный агент». Тип этого не ловит (в этапе лежит
 * `string` из данных пайплайна), поэтому проверяем по исходникам.
 */
const RUNNER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../runner');

function runnerSource(file: string): string {
  return readFileSync(resolve(RUNNER_DIR, file), 'utf8');
}

/** Есть ли в диспетчере ветка `case '<agentId>':` для конкретного агента. */
function hasAgentBranch(source: string, agentId: string): boolean {
  return new RegExp(`case '${agentId}':`).test(source);
}

/**
 * Агенты, чей запуск идёт **своим путём**, а не через `runStageApi`.
 *
 * Реестр, а не исключение «по месту»: причина записана рядом, поэтому видно, что
 * ветка не забыта, а осознанно убрана. Новый встроенный агент обязан иметь ветку
 * в исполнителе этапов либо строку здесь — просочиться мимо стража нельзя.
 *
 * Ветки `outliner` и `reviser` убраны осознанно: они держали скрытый второй
 * вызов (план звал Критика, ревизия — ревизора с паспортом правок), и прогон
 * мог сходить в API дважды за один этап.
 */
const OWN_EXECUTION_PATH: Record<string, string> = {
  outliner:
    'план главы собирает `runChapterPlanner` (компоненты рабочей зоны) — ветка в `runStageApi` давала второй вызов Критика',
  reviser:
    'ревизия идёт `continuousRevisionStage`/`useRevisionRun`: у неё свой контур патчей и пауза замечаний автора',
};

describe('полнота обработки агентов в раннере', () => {
  // Один сборщик промпта на все каналы + API-исполнитель этапов.
  const prompts = runnerSource('stagePrompts.ts');
  const stage = runnerSource('stageRunner.ts');

  for (const agentId of BUILT_IN_AGENT_IDS) {
    it(`встроенный агент «${agentId}» обработан в сборщике промпта и в API-прогоне`, () => {
      // Сборщик промпта — общий для всех каналов, исключений у него нет.
      expect(
        hasAgentBranch(prompts, agentId),
        `Агент «${agentId}» должен иметь ветку в buildStageUserPrompt (runner/stagePrompts.ts)`
      ).toBe(true);

      if (OWN_EXECUTION_PATH[agentId]) return;
      expect(
        hasAgentBranch(stage, agentId),
        `Агент «${agentId}» должен иметь ветку в runStageApi (runner/stageRunner.ts) ` +
          'либо строку в OWN_EXECUTION_PATH с причиной'
      ).toBe(true);
    });
  }

  it('реестр «свой путь исполнения» не содержит чужих агентов', () => {
    const known = new Set<string>(BUILT_IN_AGENT_IDS);
    expect(Object.keys(OWN_EXECUTION_PATH).filter(id => !known.has(id))).toEqual([]);
  });
});
