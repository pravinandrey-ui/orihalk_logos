import type { ApiCallRecord } from '../stores/useApiStatsStore';

/**
 * CSV-выгрузка журнала вызовов API.
 *
 * Функция чистая (без DOM и стора): её проверяет юнит-тест, а скачивание делает
 * вызывающий код через `downloadArtifact`. Формат рассчитан на русский Excel:
 * разделитель `;` (в локали с запятой как десятичным знаком Excel не делит
 * строки по `,`), перевод строки `\r\n` и BOM в начале — без него Excel читает
 * кириллицу как кракозябры.
 */

/** BOM, которым начинается файл: обязателен для корректной кодировки в Excel. */
export const CSV_BOM = '\uFEFF';

const SEPARATOR = ';';
const LINE_BREAK = '\r\n';

/** Колонки журнала: машиночитаемый ключ → подпись в шапке. */
const COLUMNS: Array<{ key: string; label: string }> = [
  { key: 'timestamp', label: 'Дата и время' },
  { key: 'source', label: 'Источник' },
  { key: 'status', label: 'Статус' },
  { key: 'agentName', label: 'Агент' },
  { key: 'chapterNumber', label: 'Глава' },
  { key: 'provider', label: 'Провайдер' },
  { key: 'model', label: 'Модель' },
  { key: 'durationSec', label: 'Длительность, сек' },
  { key: 'promptTokens', label: 'Токены входа' },
  { key: 'completionTokens', label: 'Токены ответа' },
  { key: 'totalTokens', label: 'Всего токенов' },
  { key: 'cachedPromptTokens', label: 'Токены, кэш' },
  { key: 'errorMessage', label: 'Ошибка' },
];

const STATUS_LABELS: Record<ApiCallRecord['status'], string> = {
  success: 'успех',
  error: 'ошибка',
  aborted: 'отменён',
};

/** Экранирует поле CSV: кавычки удваиваются, поле с `;`/кавычкой/переводом — в кавычки. */
export function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (!/[;"\r\n]/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

/** Дата и время в локальном формате `YYYY-MM-DD HH:MM:SS` (Excel понимает его без разбора). */
function formatTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  if (!Number.isFinite(timestamp) || Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Одна запись журнала → строка значений в порядке `COLUMNS`. */
function recordToRow(record: ApiCallRecord): string[] {
  const source = record.source === 'external' ? 'внешний чат' : 'API';
  return [
    formatTimestamp(record.timestamp),
    source,
    STATUS_LABELS[record.status] ?? record.status,
    record.agentName,
    record.chapterNumber != null ? String(record.chapterNumber) : '',
    String(record.provider),
    record.model,
    (record.durationMs / 1000).toFixed(2).replace('.', ','),
    String(record.promptTokens),
    String(record.completionTokens),
    String(record.totalTokens),
    record.cachedPromptTokens ? String(record.cachedPromptTokens) : '',
    record.errorMessage ?? '',
  ];
}

/**
 * Собирает CSV текущего среза журнала. Пустой журнал даёт файл из одной шапки —
 * пользователь видит, что выгрузка состоялась, но записей нет.
 */
export function buildApiJournalCsv(records: readonly ApiCallRecord[]): string {
  const lines = [COLUMNS.map(column => escapeCsvField(column.label)).join(SEPARATOR)];
  for (const record of records) {
    lines.push(recordToRow(record).map(escapeCsvField).join(SEPARATOR));
  }
  return `${CSV_BOM}${lines.join(LINE_BREAK)}${LINE_BREAK}`;
}

/** Имя файла выгрузки: дата на момент выгрузки (YYYY-MM-DD). */
export function apiJournalFilename(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `orichalc-logos-api-journal-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}.csv`;
}
