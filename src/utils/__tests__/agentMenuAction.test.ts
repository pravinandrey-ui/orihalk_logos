import { describe, expect, it } from 'vitest';
import {
  ADHOC_MENU_BADGE,
  ADHOC_MENU_SUFFIX,
  STAGE_MENU_BADGE,
  channelHint,
  resolveAgentMenuAction,
} from '../agentMenuAction';

/**
 * Пункт меню «Проверки и правка»: навигация или запуск.
 *
 * Тест держит три обещания: агент из этапов книги не запускается сам, агент вне
 * этапов запускается и говорит об этом меткой, а причины отказа (занятость и
 * пустой текст главы) читаются одинаково у обоих видов.
 */

const DESCRIPTION = 'Поиск противоречий с каноном и хронологией';

describe('resolveAgentMenuAction', () => {
  it('этап есть: пункт делает этап текущим и помечен «этап»', () => {
    const decision = resolveAgentMenuAction({
      stage: { id: 'continuity' },
      agentId: 'continuityChecker',
      description: DESCRIPTION,
      hasContent: true,
    });
    expect(decision).toMatchObject({
      kind: 'stage',
      stageId: 'continuity',
      agentId: 'continuityChecker',
      badge: STAGE_MENU_BADGE,
      runNow: false,
      disabled: false,
      description: DESCRIPTION,
    });
  });

  it('этапа нет: пункт запускает агента сразу и помечен «вне прогона»', () => {
    const decision = resolveAgentMenuAction({
      stage: null,
      agentId: 'betaReader',
      description: DESCRIPTION,
      hasContent: true,
    });
    expect(decision.kind).toBe('adhoc');
    expect(decision.badge).toBe(ADHOC_MENU_BADGE);
    expect(decision.runNow).toBe(true);
    expect(decision.stageId).toBeNull();
    expect(decision.disabled).toBe(false);
    // Вторая строка честно говорит, что будет по клику.
    expect(decision.description).toBe(`${DESCRIPTION}${ADHOC_MENU_SUFFIX}`);
  });

  it('пустой текст главы гасит пункт обоих видов', () => {
    for (const stage of [{ id: 'editor' }, null]) {
      const decision = resolveAgentMenuAction({
        stage,
        agentId: 'editor',
        description: DESCRIPTION,
        requiresContent: true,
        hasContent: false,
      });
      expect(decision.disabled).toBe(true);
    }
  });

  it('занятость гасит пункт обоих видов', () => {
    for (const stage of [{ id: 'editor' }, null]) {
      const decision = resolveAgentMenuAction({
        stage,
        agentId: 'editor',
        description: DESCRIPTION,
        isBusy: true,
        hasContent: true,
      });
      expect(decision.disabled).toBe(true);
    }
  });

  it('агент вне прогона называет канал до клика', () => {
    const external = resolveAgentMenuAction({
      stage: null,
      agentId: 'betaReader',
      description: DESCRIPTION,
      hasContent: true,
      channel: 'external',
    });
    expect(external.description).toContain('сейчас: внешний чат');

    const api = resolveAgentMenuAction({
      stage: null,
      agentId: 'betaReader',
      description: DESCRIPTION,
      hasContent: true,
      channel: 'api',
      hasKey: true,
    });
    expect(api.description).toContain('сейчас: API');

    // Без ключа «API» не обещает работающий запуск.
    expect(channelHint('api', false)).toBe(' · сейчас: API, но ключа нет');
    // Канал не передан — старые вызовы не получают приписку.
    expect(channelHint(undefined, true)).toBe('');
  });

  it('агенту без требований к тексту пустая глава не мешает', () => {
    const decision = resolveAgentMenuAction({
      stage: null,
      agentId: 'entityExtractor',
      description: DESCRIPTION,
      hasContent: false,
    });
    expect(decision.disabled).toBe(false);
  });
});
