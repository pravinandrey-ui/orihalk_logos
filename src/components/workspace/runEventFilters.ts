import type { RunEvent } from '../../utils/runEvents';

/**
 * Отбор событий журнала прогона.
 *
 * Значения и предикат живут в `.ts`, а не в `RunEventLog.tsx`: правило отбора —
 * не разметка, и его читают и полоса фильтров монитора, и сам список. Файл без
 * компонентов оставляет `RunEventLog.tsx` чистым для `react-refresh`.
 */

/** Что показывать: всё, только предупреждения/ошибки или только действия. */
export type RunEventFilter = 'all' | 'warnings' | 'actions';

/** Отбор событий для полосы фильтров: одно место, а не условие в разметке. */
export function filterRunEvents(events: RunEvent[], filter: RunEventFilter): RunEvent[] {
  if (filter === 'warnings') {
    return events.filter(event => event.kind === 'warning' || event.kind === 'error');
  }
  if (filter === 'actions') {
    return events.filter(event => event.kind === 'pause' || Boolean(event.agentId));
  }
  return events;
}
