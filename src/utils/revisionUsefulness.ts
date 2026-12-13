/**
 * Полезность замечаний по агентам: доля принятых.
 *
 * «Полезно / не полезно» здесь не отдельный опрос, а факт выбора автора:
 * замечание, взятое в ревизию, считается принятым. Так обратная связь не
 * требует лишнего клика и не расходится с тем, что реально ушло в правку.
 *
 * Модуль чистый: аналитика только читает провенанс глав, стор не нужен.
 */
import type {
  RevisionRemarkAgent,
  RevisionRemarkBreakdown,
  RevisionRemarkStats,
} from '../types/revision';

/** Склеивает две разбивки: главы и источники не теряются. */
export function mergeRemarkBreakdown(
  left: RevisionRemarkBreakdown,
  right: RevisionRemarkBreakdown
): RevisionRemarkBreakdown {
  const result: RevisionRemarkBreakdown = { ...left };
  for (const [agentId, stats] of Object.entries(right) as Array<
    [RevisionRemarkAgent, RevisionRemarkStats | undefined]
  >) {
    if (!stats) continue;
    const current = result[agentId] ?? { offered: 0, accepted: 0 };
    result[agentId] = {
      offered: current.offered + stats.offered,
      accepted: current.accepted + stats.accepted,
    };
  }
  return result;
}

/** Доля принятых 0..1; `null` — замечаний не было. */
export function acceptanceShare(stats: RevisionRemarkStats | undefined): number | null {
  if (!stats || stats.offered <= 0) return null;
  return Math.min(1, Math.max(0, stats.accepted / stats.offered));
}

/** Порог «шумного» агента: достаточно данных и меньше 40 % принятых. */
export const NOISY_AGENT_MIN_OFFERED = 5;
export const NOISY_AGENT_MAX_SHARE = 0.4;

/**
 * Агент шумит: предложил не меньше пяти замечаний, а приняли меньше 40 %.
 * Предупреждение — повод ослабить или отключить этап, а не запрет.
 */
export function isNoisyAgent(stats: RevisionRemarkStats | undefined): boolean {
  const share = acceptanceShare(stats);
  return share !== null && (stats?.offered ?? 0) >= NOISY_AGENT_MIN_OFFERED && share < NOISY_AGENT_MAX_SHARE;
}
