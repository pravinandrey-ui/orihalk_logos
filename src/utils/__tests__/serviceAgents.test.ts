import { describe, expect, it } from 'vitest';
import { META_AGENT_IDS } from '../../types/agent';
import {
  RUN_SERVICE_AGENT_IDS,
  SERVICE_AGENTS,
  SERVICE_AGENT_GROUPS,
  serviceAgentInfo,
} from '../../data/serviceAgents';

/**
 * Полнота реестра служебных агентов.
 *
 * Реестр — единственное место, где написано «когда агент запускается». Если
 * новый `MetaAgentId` появится в типе, но не в реестре, автор снова не увидит
 * агента в пайплайнах и мониторе — поэтому страж, а не глазомер.
 */
describe('SERVICE_AGENTS', () => {
  it('описывает каждого служебного агента ровно один раз', () => {
    const ids = SERVICE_AGENTS.map(entry => entry.id);
    expect([...ids].sort()).toEqual([...META_AGENT_IDS].sort());
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('у каждой записи есть группа из реестра и строка «когда запускается»', () => {
    const groups = new Set(SERVICE_AGENT_GROUPS.map(group => group.id));
    for (const entry of SERVICE_AGENTS) {
      expect(groups.has(entry.group), `неизвестная группа у ${entry.id}`).toBe(true);
      expect(entry.when.trim().length, `пустое «когда» у ${entry.id}`).toBeGreaterThan(0);
    }
  });

  it('имена берутся из дефолтов промптов, а не дублируются', () => {
    for (const entry of SERVICE_AGENTS) {
      const info = serviceAgentInfo(entry.id);
      expect(info.name.trim().length, `нет имени у ${entry.id}`).toBeGreaterThan(0);
    }
  });

  it('чипсы монитора — только агенты, которые срабатывают в прогоне', () => {
    expect(RUN_SERVICE_AGENT_IDS).toContain('chapterMeta');
    expect(RUN_SERVICE_AGENT_IDS).toContain('bibleCompactor');
    expect(RUN_SERVICE_AGENT_IDS).not.toContain('coverArtist');
  });

  it('финал и аудит финала честно названы ручным запуском с паузой прогона', () => {
    for (const id of ['finalizer', 'finaleAuditor'] as const) {
      const when = SERVICE_AGENTS.find(entry => entry.id === id)?.when ?? '';
      expect(when, `нечестное «когда» у ${id}`).toContain('Финал');
      expect(when, `нечестное «когда» у ${id}`).toMatch(/пауз/);
    }
  });
});
