/**
 * Единственный форматтер токенов в приложении.
 *
 * Деньги ушли из приложения целиком: разные модели стоят по-разному, поэтому
 * любая сумма в валюте — оценка, которая врёт в обе стороны. Честная единица
 * учёта одна — **токены**: входные и ответные, по верхней границе, отдельными
 * числами.
 *
 * Формы записи те же, что у размеров (`utils/bytes.ts`): компактная для тесных
 * мест («1.2 млн») и точная с разбивкой для `title` («1 234 567»). Единицы
 * выбираются по величине, поэтому плашка в шапке, полоса прогона и карточки
 * статистики показывают одно и то же число одной и той же записью.
 */

/** Порог перехода к «тыс.». */
const THOUSAND = 1_000;
/** Порог перехода к «млн». */
const MILLION = 1_000_000;

/**
 * Компактная запись: `980`, `12 тыс.`, `1.2 млн`.
 *
 * До тысячи — целое число как есть: «980 токенов» читается точнее «0.98 тыс.».
 * Дальше одна цифра после точки до 10 единиц и целое от 10 — как у размеров.
 */
export function formatTokens(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  if (n < THOUSAND) return String(n);

  if (n < MILLION) {
    const scaled = n / THOUSAND;
    const digits = scaled >= 10 ? 0 : 1;
    return `${trimZeros(scaled.toFixed(digits))} тыс.`;
  }

  const scaled = n / MILLION;
  const digits = scaled >= 10 ? 0 : 1;
  return `${trimZeros(scaled.toFixed(digits))} млн`;
}

/** Точное число с разбивкой по разрядам: `1 234 567` (для `title`). */
export function formatExactTokens(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** `1.20` → `1.2`, `12.0` → `12`: незначащие нули в компактной записи не нужны. */
function trimZeros(value: string): string {
  if (!value.includes('.')) return value;
  return value.replace(/\.?0+$/, '');
}

/**
 * Подпись для `title`: компактная форма остаётся видимой, а точное число
 * приезжает подсказкой — «1.2 млн» на плашке и «1 234 567» при наведении.
 */
export function tokenTitle(value: number): string {
  return `${formatExactTokens(value)} токенов`;
}

/** Источник токенов: вход, ответ или кэш — одна подпись на всё приложение. */
type TokenSource = 'input' | 'output' | 'cache' | 'total';

const SOURCE_LABELS: Record<TokenSource, string> = {
  input: 'вход',
  output: 'ответ',
  cache: 'кэш',
  total: 'всего',
};

/** «вход» / «ответ» / «кэш» / «всего» — для подписей колонок и карточек. */
export function sourceLabel(source: TokenSource): string {
  return SOURCE_LABELS[source];
}

/**
 * Оценка по верхней границе — всегда с `≈` и словом «по верху»: контекст книги
 * растёт с главами, обещать точность нельзя.
 */
export function approximateTokens(value: number): string {
  return `≈ ${formatTokens(value)}`;
}
