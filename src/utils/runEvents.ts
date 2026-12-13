/**
 * События прогона: единственный словарь того, что случилось во время
 * непрерывного написания.
 *
 * Зачем отдельный модуль. Раньше след прогона был размазан: статус — строка в
 * сторе, предупреждения — тосты, длительности — нигде. Теперь каждое событие
 * описано один раз (вид, важность, текст), а что с ним делать — решает
 * `utils/runNotifications.ts`. Чистые функции: без React, без DOM, без стора —
 * поэтому дедуп и кап буфера проверяются юнит-тестами без браузера.
 *
 * Буфер сессионный: события не пишутся ни в книгу, ни в хранилище. После
 * перезагрузки прогона всё равно нет.
 */

/** Что произошло. Вид определяет и важность, и место в журнале. */
export type RunEventKind =
  | 'start'
  | 'chapter'
  | 'stage'
  | 'pause'
  | 'resume'
  | 'warning'
  | 'error'
  | 'stop'
  | 'finish';

/** Насколько событие важное: от «просто факт» до «требует автора». */
type RunEventLevel = 'info' | 'warning' | 'error' | 'pause';

export interface RunEvent {
  /** Уникальный id в пределах сессии — ключ списка в журнале. */
  id: string;
  /** Момент события (`Date.now()`). */
  at: number;
  kind: RunEventKind;
  level: RunEventLevel;
  /** Одно предложение для журнала и уведомления. */
  text: string;
  /** Глава, к которой относится событие (если есть). */
  chapterNumber?: number;
  /** Канал прогона на момент события — «API» или «внешний чат». */
  channel?: string;
  /**
   * Служебный агент, который сработал (паспорт главы, компактор Библии…).
   * Монитор считает по нему чипсы «Служебные в этом прогоне», а журнал даёт
   * действие «Открыть в чате». Этапы пайплайна это поле не заполняют.
   */
  agentId?: string;
  /** Сколько длился этап или шаг (для журнала и ETA). */
  durationMs?: number;
}

/** То, что передаёт вызывающий: остальное досчитывает `createRunEvent`. */
export interface RunEventInput {
  kind: RunEventKind;
  text: string;
  at?: number;
  level?: RunEventLevel;
  chapterNumber?: number;
  channel?: string;
  /** Служебный агент — для чипсов «Служебные в этом прогоне». */
  agentId?: string;
  durationMs?: number;
}

/** Кап буфера: журнал не растёт бесконечно на длинной книге. */
export const RUN_EVENT_LIMIT = 200;

/**
 * Окно дедупа. Один и тот же текст в пределах окна — одно событие: прогон может
 * сообщить об одном и том же предупреждении и из этапа, и из его повтора, а
 * автору нужен факт, а не счётчик попыток.
 */
export const RUN_EVENT_DEDUPE_MS = 5000;

let eventSeq = 0;

/** Важность по виду события: одно место, а не `switch` в каждом компоненте. */
export function levelForKind(kind: RunEventKind): RunEventLevel {
  switch (kind) {
    case 'pause':
      return 'pause';
    case 'error':
      return 'error';
    case 'warning':
      return 'warning';
    default:
      return 'info';
  }
}

/** Собрать событие: id и важность по умолчанию — из вида. */
export function createRunEvent(input: RunEventInput): RunEvent {
  const at = input.at ?? Date.now();
  eventSeq += 1;
  return {
    id: `${at}-${eventSeq}`,
    at,
    kind: input.kind,
    level: input.level ?? levelForKind(input.kind),
    text: input.text,
    ...(input.chapterNumber !== undefined ? { chapterNumber: input.chapterNumber } : {}),
    ...(input.channel ? { channel: input.channel } : {}),
    ...(input.agentId ? { agentId: input.agentId } : {}),
    ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
  };
}

/**
 * Добавить событие в буфер: дедуп по окну + кап длины.
 *
 * Возвращает **тот же массив**, если событие — дубль: подписчики стора не
 * перерисовываются зря (прогон шлёт предупреждения пачками).
 */
export function appendRunEvent(
  events: RunEvent[],
  event: RunEvent,
  limit = RUN_EVENT_LIMIT
): RunEvent[] {
  const duplicate = events.some(
    item =>
      item.kind === event.kind &&
      item.text === event.text &&
      Math.abs(event.at - item.at) <= RUN_EVENT_DEDUPE_MS
  );
  if (duplicate) return events;
  const next = [...events, event];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/** Что накопилось: счётчики для «Предупреждения · 3» и сводки «пока вас не было». */
interface RunEventSummary {
  total: number;
  warnings: number;
  errors: number;
  pauses: number;
  chapters: number;
  /** Последнее событие — для строки «последнее: …». */
  last: RunEvent | null;
}

/** Сводка по видам: считает и весь буфер, и срез после ухода фокуса. */
export function summarizeEvents(events: RunEvent[]): RunEventSummary {
  const summary: RunEventSummary = {
    total: events.length,
    warnings: 0,
    errors: 0,
    pauses: 0,
    chapters: 0,
    last: events.length > 0 ? events[events.length - 1] : null,
  };
  for (const event of events) {
    if (event.kind === 'warning') summary.warnings += 1;
    else if (event.kind === 'error') summary.errors += 1;
    else if (event.kind === 'pause') summary.pauses += 1;
    else if (event.kind === 'chapter') summary.chapters += 1;
  }
  return summary;
}

/**
 * Длительность словами: секунды до минуты, минуты до часа, дальше — часы и
 * минуты. Округление вниз: «1 мин» лучше, чем «1 мин 59 с».
 */
export function formatRunDuration(ms: number | null | undefined): string | null {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return null;
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds} с`;
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) return `${totalMinutes} мин`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} ч` : `${hours} ч ${String(minutes).padStart(2, '0')} мин`;
}
