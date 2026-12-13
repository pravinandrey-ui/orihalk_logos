/**
 * Извлекает из ответа LLM первый валидный JSON-объект (или массив).
 *
 * LLM (особенно reasoning-модели) часто оборачивают JSON в текст, markdown-фенсы
 * или добавляют пояснения. Этот хелпер:
 *   1. Снимает markdown-фенсы ```json ... ``` 
 *   2. Находит первый символ { или [ и балансно сканирует до парной закрывающей скобки,
 *      корректно игнорируя скобки внутри строк и экранированные символы.
 */
export function extractJsonObject(raw: string): string {
  if (!raw) return '';

  let text = raw.trim();

  // 1. Снять markdown-фенсы (```json ... ``` / ``` ... ```)
  const fenceMatch = text.match(/```(?:json|javascript|js)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    text = fenceMatch[1].trim();
  }

  // 2. Найти первый { или [
  const start = text.search(/[{[]/);
  if (start === -1) return text;

  const openChar = text[start];
  const closeChar = openChar === '{' ? '}' : ']';

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }

  // Незакрытый объект — возвращаем остаток (JSON.parse всё равно бросит ошибку)
  return text.slice(start);
}

/** Известные JSON escape-последовательности (кроме `\u`, обрабатывается как есть). */
const KNOWN_ESCAPES = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't', 'u']);

/** Убирает висящую запятую в конце строки. */
function stripTrailingComma(input: string): string {
  return input.replace(/,\s*$/, '');
}

/**
 * Снимает «висящий хвост» — незавершённую запятую или ключ без значения
 * (`"key":`), которые модель могла оборвать на лимите токенов. Выполняется
 * циклом, т.к. после удаления ключа может обнажиться запятая (и наоборот).
 */
function stripDanglingTail(input: string): string {
  let result = input;
  let prev: string;
  do {
    prev = result;
    result = result.replace(/,\s*$/, '');
    result = result.replace(/,\s*"[^"]*"\s*:\s*$/, '');
    result = result.replace(/([{[])\s*"[^"]*"\s*:\s*$/, '$1');
  } while (result !== prev);
  return result;
}

/**
 * «Починяет» частичный/слегка битый JSON из ответа LLM, чтобы его можно было
 * распарсить. Операции (все идемпотентны для валидного JSON):
 *   - берём фрагмент от первого {/[;
 *   - экранируем сырые переводы строк/табуляции внутри строковых значений;
 *   - закрываем незакрытую строку;
 *   - убираем висящие запятые и «ключ без значения» на конце;
 *   - достраиваем незакрытые {} и [].
 *
 * Если вход не содержит JSON-начала, возвращаем его как есть.
 */
export function repairJsonObject(input: string): string {
  if (!input) return input;

  const text = input.trim();
  const start = text.search(/[{[]/);
  if (start === -1) return text;

  const src = text.slice(start);
  let out = '';
  const stack: string[] = [];
  let inString = false;
  let escapePending = false;

  // Записывает уже «логический» символ после обратного слеша, нормализуя
  // сырые служебные символы и отбрасывая невалидные escape-последовательности.
  const writeEscape = (ch: string) => {
    if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (KNOWN_ESCAPES.has(ch)) out += '\\' + ch;
    else out += ch;
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];

    if (inString) {
      if (escapePending) {
        escapePending = false;
        writeEscape(ch);
        continue;
      }
      if (ch === '\\') {
        escapePending = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
        out += '"';
        continue;
      }
      if (ch === '\n') {
        out += '\\n';
        continue;
      }
      if (ch === '\r') {
        out += '\\r';
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        continue;
      }
      out += ch;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += '"';
      continue;
    }
    if (ch === '{' || ch === '[') {
      stack.push(ch === '{' ? '}' : ']');
      out += ch;
      continue;
    }
    if (ch === '}' || ch === ']') {
      if (stack[stack.length - 1] === ch) {
        out = stripTrailingComma(out);
        stack.pop();
        out += ch;
      }
      // Чужеродная/лишняя закрывающая скобка — пропускаем, чтобы не нарушить баланс.
      continue;
    }
    if (ch === ',') {
      out = out.replace(/\s+$/, '');
      out += ',';
      continue;
    }
    out += ch;
  }

  // Незакрытая строка — достраиваем кавычку (висящий обратный слеш отбрасываем).
  if (inString) {
    out += '"';
  }

  out = stripDanglingTail(out);

  // Достраиваем недостающие закрывающие скобки в обратном порядке.
  for (let i = stack.length - 1; i >= 0; i--) {
    out = stripTrailingComma(stripDanglingTail(out));
    out += stack[i];
  }

  return out;
}

/**
 * Безопасный парсинг JSON из ответа LLM: сначала строгий разбор извлечённого
 * объекта, при неудаче — «починка» обрезанного/битого JSON и повторный разбор.
 */
export function parseJsonFromLLM<T = unknown>(raw: string): T {
  const extracted = extractJsonObject(raw);
  try {
    return JSON.parse(extracted) as T;
  } catch {
    return JSON.parse(repairJsonObject(extracted)) as T;
  }
}

/**
 * Поля, в которых модель кладёт текст правки главы. Порядок — приоритет:
 * первое непустое значение становится текстом.
 *
 * Это **эвристика, а не контракт**: в реестре схем (`agents/schemaRegistry.ts`)
 * нет ни одной схемы с полем `prose`, поэтому основной путь «свой JSON-агент со
 * схемой на ревизии» — понятная ошибка (`customSchemaNoTextMessage`), а не удача.
 * Список приоритетов объявлен здесь и повторяется в подсказке агента
 * (`AgentInputModeHint.JSON_FORMAT_HINT`), чтобы его не угадывали по месту.
 */
const REVISION_TEXT_FIELDS = ['prose', 'revision', 'text', 'content', 'revised'] as const;

/**
 * Текст правки из разобранного по схеме ответа. `null` — текста в ответе нет
 * (объект без полей из `REVISION_TEXT_FIELDS`, массив, строка, `null`).
 *
 * Почему не `JSON.stringify`: в текст главы уезжал сам JSON, и автор вместо
 * правки получал `{"notes":[…],"score":7}`. Схема отвечает за структуру ответа,
 * а не заменяет текст правки.
 */
export function revisionTextFrom(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  for (const field of REVISION_TEXT_FIELDS) {
    const candidate = record[field];
    if (typeof candidate === 'string' && candidate.trim()) return candidate;
  }
  return null;
}
