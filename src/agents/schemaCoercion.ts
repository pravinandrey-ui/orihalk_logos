/**
 * Терпимые обёртки для схем ответов моделей.
 *
 * Локальные и дешёвые модели регулярно отдают «почти JSON»: массив строкой
 * (`"inventory": "меч, плащ"`), одну запись объектом вместо массива, число
 * строкой, статус по-русски. Строгая схема роняет тогда весь дифф, хотя смысл
 * ответа восстановим.
 *
 * Правило: смысл восстанавливаем, а не теряем. Полностью невосстановимый ответ
 * по-прежнему не проходит валидацию — это не «молчаливое прощение», а
 * нормализация того, что однозначно читается.
 *
 * Модуль чистый: только функции и `z.preprocess`, без React и глобального
 * состояния.
 */
import { z } from 'zod';

/** Разделители, которыми модели перечисляют элементы внутри строки. */
const LIST_SEPARATORS = /[,;|\n]+/;

/**
 * Строка → список строк. Одиночная строка режется по запятым, точкам с запятой,
 * `|` и переводам строк; пустые куски отбрасываются.
 */
export function toStringArray(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) {
    return value
      .map(item => (typeof item === 'string' ? item.trim() : typeof item === 'number' ? String(item) : ''))
      .filter(item => item.length > 0);
  }
  if (typeof value === 'string') {
    return value
      .split(LIST_SEPARATORS)
      .map(item => item.trim())
      .filter(item => item.length > 0);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return [String(value)];
  return [];
}

/** Список строк с дефолтом `[]`. */
export function stringArray() {
  return z.preprocess(value => toStringArray(value), z.array(z.string()));
}

/**
 * Массив объектов: одиночный объект (модели часто отдают одну запись без
 * обёртки) оборачивается в массив; `undefined`/`null` → `[]`.
 */
export function arrayOf<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(value => {
    if (value === undefined || value === null) return [];
    if (Array.isArray(value)) return value;
    if (typeof value === 'object') return [value];
    return value;
  }, z.array(schema));
}

/**
 * Словарь русских и «человеческих» синонимов статусов. Ключи — в нижнем
 * регистре, значения — канонические латинские статусы домена.
 */
const STATUS_ALIASES: Record<string, string> = {
  // Общие
  активен: 'active',
  активна: 'active',
  активный: 'active',
  активная: 'active',
  живой: 'active',
  жива: 'active',
  живая: 'active',
  жив: 'active',
  действует: 'active',
  действующий: 'active',
  // Смерть / потеря
  погиб: 'deceased',
  погибла: 'deceased',
  погибший: 'deceased',
  мёртв: 'deceased',
  мертв: 'deceased',
  мёртвая: 'deceased',
  умер: 'deceased',
  умерла: 'deceased',
  killed: 'deceased',
  dead: 'deceased',
  потерян: 'lost',
  потеряна: 'lost',
  утерян: 'lost',
  утеряна: 'lost',
  утрачен: 'lost',
  утрачена: 'lost',
  пропал: 'lost',
  пропала: 'lost',
  // Разрушение / неизвестность
  разрушен: 'destroyed',
  разрушена: 'destroyed',
  уничтожен: 'destroyed',
  уничтожена: 'destroyed',
  сгорел: 'destroyed',
  сгорела: 'destroyed',
  неизвестно: 'unknown',
  неизвестен: 'unknown',
  неизвестна: 'unknown',
  неизвестный: 'unknown',
  // Сюжетные линии
  завершена: 'resolved',
  завершён: 'resolved',
  завершен: 'resolved',
  закрыта: 'resolved',
  закрыт: 'resolved',
  разрешена: 'resolved',
  разрешён: 'resolved',
  выполнена: 'resolved',
  исполнена: 'resolved',
  в_процессе: 'in_progress',
  'в процессе': 'in_progress',
  в_работе: 'in_progress',
  развивается: 'in_progress',
  активная_линия: 'in_progress',
  заброшена: 'abandoned',
  заброшен: 'abandoned',
  отменена: 'abandoned',
  запланирована: 'planned',
  запланирован: 'planned',
  планируется: 'planned',
  // Служебные
  завершено: 'resolved',
  // Важность сущности (importance)
  главный: 'main',
  главная: 'main',
  ключевой: 'main',
  ключевая: 'main',
  второстепенный: 'minor',
  второстепенная: 'minor',
  второстепенное: 'minor',
  прочий: 'minor',
  прочая: 'minor',
};

/**
 * Перечисление статусов: trim + lowercase + словарь синонимов; неизвестное
 * значение → `fallback`.
 */
export function coerceEnum<T extends string>(
  value: unknown,
  values: readonly T[],
  fallback: T
): T {
  return coerceEnumOrNull(value, values) ?? fallback;
}

/** То же, но неизвестное значение даёт `null` (для необязательных полей). */
function coerceEnumOrNull<T extends string>(value: unknown, values: readonly T[]): T | null {
  const allowed = new Set<string>(values);
  const normalize = (raw: string): string => {
    const lower = raw.trim().toLowerCase();
    if (!lower) return '';
    if (allowed.has(lower)) return lower;
    const alias = STATUS_ALIASES[lower];
    if (alias && allowed.has(alias)) return alias;
    return '';
  };

  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item !== 'string') continue;
      const normalized = normalize(item);
      if (normalized) return normalized as T;
    }
    return null;
  }
  if (typeof value !== 'string') return null;
  const normalized = normalize(value);
  return normalized ? (normalized as T) : null;
}

/** Перечисление с дефолтом (отсутствующее поле тоже даёт `fallback`). */
export function enumOf<T extends string>(values: readonly T[], fallback: T) {
  return z.preprocess(value => coerceEnum(value, values, fallback), z.enum(toTuple(values)));
}

/**
 * Перечисление, которое остаётся `undefined`, если поля нет вовсе, — для
 * обновлений сущностей: «статус не менялся» и «статус стал active» это разные
 * вещи, и подставлять дефолт здесь нельзя.
 */
export function optionalEnumOf<T extends string>(values: readonly T[]) {
  return z.preprocess(
    value =>
      value === undefined || value === null || value === '' ? undefined : coerceEnumOrNull(value, values) ?? undefined,
    z.enum(toTuple(values)).optional()
  );
}

/** Приведение к кортежу для `z.enum` (он требует непустой readonly-кортеж). */
function toTuple<T extends string>(values: readonly T[]): [T, ...T[]] {
  return values as unknown as [T, ...T[]];
}

/** Число из строки с обрезкой в диапазон; нечисло → `fallback`. */
export function coerceNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value === 'string') {
    // Заменяем десятичную запятую и убираем пробелы/знаки процента.
    const normalized = value.trim().replace(/\s+/g, '').replace('%', '').replace(',', '.');
    if (!normalized) return fallback;
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** Число с дефолтом и обрезкой диапазона. */
export function clampedNumber(min: number, max: number, fallback: number) {
  return z.preprocess(value => coerceNumber(value, min, max, fallback), z.number());
}

/** Конечное число из числа/строки; всё остальное — `undefined`. */
export function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string') {
    const normalized = value.trim().replace(/\s+/g, '').replace(',', '.');
    if (!normalized) return undefined;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** Число без ограничения диапазона; отсутствующее значение даёт `fallback`. */
export function numberWithDefault(fallback: number) {
  return z.preprocess(value => toFiniteNumber(value), z.number().default(fallback));
}

/** Необязательное число: отсутствующее/нечисловое поле остаётся `undefined`. */
export function optionalNumber() {
  return z.preprocess(value => toFiniteNumber(value), z.number().optional());
}

/** Булево из строки/числа: `"true"`, `"да"`, `"1"` → `true`; неясное → `fallback`. */
export function coerceBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : fallback;
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (['true', 'yes', 'да', '1', 'истина', 'есть'].includes(lower)) return true;
    if (['false', 'no', 'нет', '0', 'ложь'].includes(lower)) return false;
  }
  return fallback;
}

/** Булево с дефолтом. */
export function boolish(fallback: boolean) {
  return z.preprocess(value => coerceBoolean(value, fallback), z.boolean());
}
