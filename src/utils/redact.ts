/**
 * Редакция секретов на границе вывода: консоль, журнал ошибок, диагностика.
 *
 * Правило приложения: ключ API, токен, пароль и приватный ключ не должны
 * попадать ни в один текст, который можно скопировать из интерфейса или
 * прочитать из журнала. Здесь одна реализация на все такие тексты — иначе
 * каждый новый sinks (`console.error`, тост, отчёт) забывает про редакцию.
 *
 * Важно: это **защита от случайной утечки**, а не шифрование. Функция не
 * меняет данные приложения и не пишет на диск — она только готовит строку
 * для показа. Оригинал ошибки остаётся в `cause` для разработчика.
 */

/** Подстановка вместо секрета: по ней тесты ищут утечку, а не по самому ключу. */
export const REDACTED = '[REDACTED]';

/**
 * Имена полей, значения которых секретны по самой природе. Границы `\b`
 * обязательны: `authorName` — не секрет, а `apiKey` — секрет.
 */
const SECRET_FIELD = /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|authorization|password|passwd|secret|credentials?|x-(?:api|goog|provider|image)-key|proxy[_-]?auth[_-]?token|token)\b/i;

interface RedactionRule {
  pattern: RegExp;
  replacement: string | ((match: string, ...args: string[]) => string);
}

const TEXT_RULES: RedactionRule[] = [
  // PEM-блок целиком: иначе из приватного ключа останутся обрывки строк.
  {
    pattern: /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z ]+ )?PRIVATE KEY-----/g,
    replacement: REDACTED,
  },
  // JWT: три base64url-сегмента, первый почти всегда начинается с `eyJ`.
  {
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replacement: REDACTED,
  },
  // Ключи провайдеров и сервисов с узнаваемыми префиксами. Порог длины
  // отсекает тестовые заглушки (`sk-or-v1-test`) и подписи в документации.
  {
    pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/g,
    replacement: REDACTED,
  },
  {
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
    replacement: REDACTED,
  },
  {
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    replacement: REDACTED,
  },
  {
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    replacement: REDACTED,
  },
  {
    pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
    replacement: REDACTED,
  },
  // Заголовок в тексте ошибки: `Authorization: Bearer …`, `x-api-key: …`.
  {
    pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/gi,
    replacement: REDACTED,
  },
  {
    pattern: /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|authorization|proxy[_-]?auth[_-]?token)\s*[:=]\s*["']?[^\s"',;)}\]]{8,}/gi,
    replacement: REDACTED,
  },
  // Логин:пароль в URL (адрес прокси — частый гость в отчётах об ошибках).
  {
    pattern: /\b([a-z][a-z0-9+.-]*:\/\/)[^/\s:?@]+:[^/\s@]+@/gi,
    replacement: (_match, prefix: string) => `${prefix}${REDACTED}@`,
  },
];

/**
 * Убирает секреты из одного текста. Возвращает строку той же длины смысла:
 * сохраняет код ошибки, адрес безучётных данных и пояснение для автора.
 */
export function redactText(value: string): string {
  let result = value;
  for (const rule of TEXT_RULES) {
    // Ветвление нужно TypeScript: union `string | callback` не подходит ни под
    // одну перегрузку `String.replace` целиком.
    result =
      typeof rule.replacement === 'string'
        ? result.replace(rule.pattern, rule.replacement)
        : result.replace(rule.pattern, rule.replacement);
  }
  return result;
}

/**
 * Готовит к выводу произвольное значение: ошибку, объект, массив, строку.
 *
 * Поля с секретным именем заменяются целиком — даже если значение не
 * похоже на ключ (`apiKey: 'к'` всё равно секрет). Остальные строки проходят
 * через `redactText`, чтобы поймать ключ внутри сообщения или стека.
 */
export function redactSecrets(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return value;

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactText(value.message),
      ...(value.stack ? { stack: redactText(value.stack) } : {}),
    };
  }

  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map(item => redactSecrets(item, seen));
  }

  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] =
      SECRET_FIELD.test(key) && typeof item === 'string' && item.trim().length > 0
        ? REDACTED
        : redactSecrets(item, seen);
  }
  return result;
}
