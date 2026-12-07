/**
 * Токены пословного/построчного diff.
 *
 * Токенизация сохраняет исходные строки целиком: склейка `equal + del` даёт
 * левый текст, `equal + add` — правый. Это инвариант, на котором держится
 * колоночный показ «старое ⊣ текущее» и патчи журнала версий.
 */
export type DiffType = 'equal' | 'add' | 'del';

export interface DiffToken {
  type: DiffType;
  text: string;
}

export interface DiffStats {
  /** Сколько слов есть в правом тексте и отсутствует в левом. */
  added: number;
  /** Сколько слов есть в левом тексте и отсутствует в правом. */
  removed: number;
}

/** Токен — слово или пробельная группа; конкатенация токенов = исходный текст. */
export function tokenizeWords(text: string): string[] {
  if (!text) return [];
  return text.match(/\s+|\S+/g) ?? [];
}

/**
 * Токен — строка вместе с завершающим `\n`; конкатенация токенов = исходный
 * текст. Нужен для строчного диффа шаблонов (обёртка внешнего промпта).
 */
export function tokenizeLines(text: string): string[] {
  if (!text) return [];
  const parts = text.split('\n');
  return parts.map((line, index) => (index < parts.length - 1 ? `${line}\n` : line));
}

/** Добавляет токен, склеивая соседние токены одного типа. */
export function pushToken(tokens: DiffToken[], type: DiffType, text: string): void {
  if (!text) return;
  const last = tokens[tokens.length - 1];
  if (last && last.type === type) last.text += text;
  else tokens.push({ type, text });
}

/** Сколько слов добавлено/удалено (без учёта пунктуации и пробелов). */
export function diffStats(tokens: DiffToken[]): DiffStats {
  let added = 0;
  let removed = 0;
  for (const token of tokens) {
    if (token.type === 'add') added += countWordsIn(token.text);
    else if (token.type === 'del') removed += countWordsIn(token.text);
  }
  return { added, removed };
}

function countWordsIn(text: string): number {
  return text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
}
