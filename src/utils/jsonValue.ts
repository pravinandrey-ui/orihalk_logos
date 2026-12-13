/**
 * Сужение `unknown` для чужих payload'ов (ответы провайдеров, legacy-ключи
 * хранения, импорт бэкапа).
 *
 * Правило проекта: на границе внешних данных стоит `unknown`, а не `any` —
 * «красивый» тип без проверки даёт ложную безопасность, а `any` отключает
 * проверки типов целиком. Дальше данные сужаются этими функциями.
 */

/** Объект (не массив, не null) — иначе `null`. */
export function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Массив — иначе пустой массив (перебор без проверок на каждом шаге). */
export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Строка — иначе `fallback` (по умолчанию пустая). */
export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

/** Конечное число — иначе `fallback`. */
export function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Булево — иначе `fallback`. */
export function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Чтение вложенного значения по пути: `readPath(body, ['choices', 0, 'message'])`.
 * Нет ключа/индекса — `undefined`; дальше значение сужается `asRecord`/`asString`.
 */
export function readPath(value: unknown, path: ReadonlyArray<string | number>): unknown {
  let current: unknown = value;
  for (const step of path) {
    if (typeof step === 'number') {
      const list = Array.isArray(current) ? current : null;
      if (!list) return undefined;
      current = list[step];
    } else {
      const record = asRecord(current);
      if (!record) return undefined;
      current = record[step];
    }
    if (current === undefined) return undefined;
  }
  return current;
}

/** Текст ошибки из пойманного значения: для `catch (e: unknown)`. */
export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return fallback;
}
