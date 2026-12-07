/**
 * Лог вызовов прогона: проекция журнала API.
 *
 * Журнал API остаётся **одним фактом** (`stores/useApiStatsStore`): здесь
 * строка только зеркалится в стор прогона, чтобы вкладка «Вызовы» показывала
 * все запросы с начала прогона — включая служебных агентов, которых нет в
 * этапах (паспорт главы, компактор Библии, финализатор, адаптер).
 *
 * Шов один — `utils/llmClient.ts`, там же, где закрывается запрос
 * (`finishRequest` / `failRequest`). Второго пути записи нет.
 */
import { useRunStore, type RunCallStatus } from '../stores/useRunStore';
import type { ActiveRequestInfo } from '../stores/useApiStatsStore';
import { SERVICE_AGENTS, serviceAgentInfo } from '../data/serviceAgents';

/**
 * Служебные агенты прогона: срабатывают сами, вне состава этапов.
 * Пометка «служебный» нужна именно им — этап виден по пайплайну.
 */
const RUN_SERVICE_IDS = ['chapterMeta', 'briefSeeder', 'bibleCompactor', 'finalizer', 'finaleAuditor', 'promptAdapter'];

/** Имена служебных агентов: в журнале API вызов подписан именем, а не id. */
const SERVICE_AGENT_NAMES = new Set(
  SERVICE_AGENTS.filter(entry => RUN_SERVICE_IDS.includes(entry.id)).map(entry =>
    serviceAgentInfo(entry.id).name.trim().toLowerCase()
  )
);

/** Служебный ли это агент: сравнение по имени, потому что id в запрос не едет. */
export function isServiceCall(agentName: string): boolean {
  return SERVICE_AGENT_NAMES.has(agentName.trim().toLowerCase());
}

/**
 * Зеркалит закрытый вызов в лог прогона. Пишет только во время прогона:
 * вызовы вне прогона остаются в журнале API, но монитор прогона про них молчит.
 */
export function mirrorCallToRun(
  active: ActiveRequestInfo | null,
  status: RunCallStatus,
  totalTokens = 0
): void {
  if (!active) return;
  const store = useRunStore.getState();
  if (!store.isRunning) return;
  store.pushRunCall({
    id: active.id,
    at: Date.now(),
    agentName: active.agentName,
    provider: String(active.provider),
    model: active.model,
    durationMs: Math.max(1, Date.now() - active.startedAt),
    totalTokens: Math.max(0, Math.round(totalTokens || 0)),
    status,
    service: isServiceCall(active.agentName),
  });
}
