/**
 * Человекочитаемые размеры и доли.
 *
 * Единственный форматтер байтов в приложении: плашка «Локальное хранилище»,
 * предупреждение о заполненной квоте и напоминание о бэкапе показывают одно и
 * то же число одной и той же записью («2,6 МБ», а не «2663 КБ» в одном месте и
 * «2.6 MB» в другом).
 *
 * Единица выбирается по величине (Б → КБ → МБ → ГБ → ТБ), шаг — 1024: браузер
 * отдаёт `navigator.storage.estimate()` в байтах, а пользователь читает
 * «476 ГБ» там, где КБ-поля старого статуса показывали «487357 МБ».
 * Разделитель дробной части — запятая, как во всём интерфейсе.
 */

const BYTE_UNITS = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'] as const;

/** Точка → запятая: один десятичный разделитель на всё приложение. */
function withComma(value: string): string {
  return value.replace('.', ',');
}

/** Убирает незначащие нули: «2,0» → «2», «0,001» остаётся как есть. */
function trimZeros(value: string): string {
  if (!value.includes(',')) return value;
  return value.replace(/,?0+$/, '');
}

/**
 * Размер в байтах → «999 Б», «1,5 КБ», «2,6 МБ», «476 ГБ».
 * Один знак после запятой до 10 единиц, дальше — целые.
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';

  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }

  // Байты — всегда целые; крупные единицы читаются без дробной части.
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  const text = unit === 0 ? value.toFixed(0) : trimZeros(withComma(value.toFixed(digits)));
  return `${text} ${BYTE_UNITS[unit]}`;
}

/**
 * Доля (0..1) → «0,001 %», «6,3 %», «42 %».
 *
 * Точность зависит от величины: у занятости хранилища интересны тысячные доли
 * процента, у обычных долей — десятые.
 */
export function formatPercent(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) return '0 %';
  const percent = Math.min(100, ratio * 100);
  const digits = percent >= 10 ? 0 : percent >= 1 ? 1 : 3;
  return `${trimZeros(withComma(percent.toFixed(digits)))} %`;
}
