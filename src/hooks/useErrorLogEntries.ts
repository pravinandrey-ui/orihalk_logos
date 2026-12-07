import { useEffect, useState } from 'react';
import { getErrorLog, subscribeErrorLog, type ErrorLogEntry } from '../utils/errorReporter';

/**
 * Живой список записей журнала ошибок (`utils/errorReporter.ts`).
 *
 * Один хук на два места: инлайн-панель в «Настройках» и бейдж на вкладке —
 * чтобы счётчик и список не разъезжались. Данные лежат в `sessionStorage`,
 * поэтому ни загрузки, ни сети не требуется.
 */
export function useErrorLogEntries(): ErrorLogEntry[] {
  const [entries, setEntries] = useState<ErrorLogEntry[]>(() => getErrorLog());

  useEffect(() => subscribeErrorLog(setEntries), []);

  return entries;
}
