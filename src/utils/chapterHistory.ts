/**
 * Журнал версий главы: дельты вместо копий текста.
 *
 * Книга хранится одним JSON-блобом в localStorage, поэтому пять полных срезов
 * на каждую из ста глав — это пять копий всего романа: реальный риск квоты. Схема
 * хранения простая и проверяемая юнит-тестами:
 *
 *  - **baseline** — самый старый срез в списке хранится целиком (`content`);
 *  - **патчи** — все новее хранятся патчами (`patch`) относительно соседа ниже
 *    по списку; патч — список `{ at, remove, insert }` в токенах `tokenizeWords`;
 *  - **легаси** — срезы старого формата приходят с `content` и читаются как есть;
 *  - **крупная правка** (больше 60 % текста) сохраняется полным срезом — дешёвая
 *    страховка от раздутых патчей; такой срез сам становится baseline цепочки.
 *
 * Обрыв цепочки (у среза нет ни `content`, ни пути до baseline) не маскируется:
 * `materializeSnapshot` возвращает `null`, и редактор показывает «версия
 * недоступна» вместо тихого мусора.
 */
import type { TextPatchOp, VersionSnapshot } from '../types/book';
import { diffWords, tokenizeWords } from './textDiff';

/** Сколько срезов хранит глава — как было до патчей. */
export const HISTORY_LIMIT = 5;

/**
 * Доля изменённого текста, после которой патч дороже полного среза.
 * 0.6 — «правка больше половины текста»: главу переписали, а не поправили.
 */
const FULL_SNAPSHOT_RATIO = 0.6;

/**
 * Патч между двумя версиями текста.
 *
 * Собирается обходом `diffWords`: серии `del`/`add` превращаются в одну операцию
 * (удалить N токенов и вставить текст), поэтому размер патча ≈ объём правки, а
 * не объём главы. Пробельные токены считаются так же, как слова: склейка токенов
 * восстанавливает исходный текст байт в байт.
 */
export function buildTextPatch(before: string, after: string): TextPatchOp[] {
  if (before === after) return [];
  const tokens = diffWords(before, after);
  const ops: TextPatchOp[] = [];

  let at = 0;
  let remove = 0;
  let insert = '';
  let pending = false;

  const flush = () => {
    if (!pending) return;
    ops.push({ at, remove, ...(insert ? { insert } : {}) });
    pending = false;
    remove = 0;
    insert = '';
  };

  for (const token of tokens) {
    const size = tokenizeWords(token.text).length;
    if (token.type === 'equal') {
      flush();
      at += size;
      continue;
    }
    pending = true;
    if (token.type === 'del') remove += size;
    else insert += token.text;
  }
  flush();

  return ops;
}

/** Применяет патч к тексту. Позиции клампятся: битый патч не роняет журнал. */
export function applyTextPatch(text: string, patch: readonly TextPatchOp[]): string {
  if (patch.length === 0) return text;
  const tokens = tokenizeWords(text);
  const result: string[] = [];
  let cursor = 0;

  for (const op of patch) {
    const at = Math.min(Math.max(0, op.at), tokens.length);
    for (let index = cursor; index < at; index += 1) result.push(tokens[index]);
    if (op.insert) {
      for (const token of tokenizeWords(op.insert)) result.push(token);
    }
    cursor = Math.min(tokens.length, at + Math.max(0, op.remove));
  }
  for (let index = cursor; index < tokens.length; index += 1) result.push(tokens[index]);

  return result.join('');
}

/**
 * Текст среза: `content` как есть, иначе — baseline ниже по списку плюс патчи
 * по пути. `null` — цепочка оборвана, показывать нечего.
 */
export function materializeSnapshot(
  history: readonly VersionSnapshot[],
  id: string
): string | null {
  const index = history.findIndex(snapshot => snapshot.id === id);
  if (index < 0) return null;

  const entry = history[index];
  if (typeof entry.content === 'string') return entry.content;

  let baselineIndex = -1;
  for (let cursor = index + 1; cursor < history.length; cursor += 1) {
    if (typeof history[cursor].content === 'string') {
      baselineIndex = cursor;
      break;
    }
  }
  if (baselineIndex < 0) return null;

  let text = history[baselineIndex].content as string;
  for (let cursor = baselineIndex - 1; cursor >= index; cursor -= 1) {
    const patch = history[cursor].patch;
    if (!patch) return null;
    text = applyTextPatch(text, patch);
  }
  return text;
}

/** Полный срез дешевле патча, когда правка переписала больше 60 % текста. */
export function shouldStoreFullSnapshot(
  before: string,
  after: string,
  patch: readonly TextPatchOp[]
): boolean {
  const longest = Math.max(tokenizeWords(before).length, tokenizeWords(after).length);
  if (longest === 0) return true;
  const changed = patch.reduce(
    (acc, op) => acc + op.remove + tokenizeWords(op.insert ?? '').length,
    0
  );
  return changed / longest > FULL_SNAPSHOT_RATIO;
}

interface PushSnapshotInput {
  history: readonly VersionSnapshot[];
  /** Текст, который становится новым срезом (версия до изменения). */
  content: string;
  wordCount: number;
  description?: string;
  source?: VersionSnapshot['source'];
  /** Итог главы на момент среза (сохраняется при разделении главы). */
  summary?: string;
  /** План главы на момент среза (сохраняется при разделении главы). */
  plan?: string;
  id: string;
  timestamp?: number;
  /**
   * Полное число срезов журнала (`Chapter.historyCount`). В памяти открытой
   * книги может лежать только «хвост» цепочки: без этого числа патч считался
   * бы от хвоста, а не от настоящей головы, и испортил бы журнал.
   */
  historyCount?: number;
}

/**
 * Новый срез поверх истории: патч к предыдущей голове, при крупной правке —
 * полный срез. Возвращает **новый** массив (история не мутируется).
 */
export function pushSnapshot(input: PushSnapshotInput): VersionSnapshot[] {
  const {
    history,
    content,
    wordCount,
    description,
    source,
    summary,
    plan,
    id,
    timestamp,
    historyCount,
  } = input;
  const stamp = timestamp ?? Date.now();

  // Полная цепочка или только «хвост»? Если журнал в памяти короче счётчика,
  // `history[0]` — не настоящая голова: патч от неё лёг бы поверх чужих срезов.
  const total = Math.max(historyCount ?? 0, history.length);
  const fullChain = history.length >= total;

  const previous = history[0];
  const previousText = previous ? materializeSnapshot(history, previous.id) : null;

  const base: VersionSnapshot = {
    id,
    timestamp: stamp,
    wordCount,
    ...(description ? { description } : {}),
    ...(source ? { source } : {}),
    ...(summary ? { summary } : {}),
    ...(plan ? { plan } : {}),
  };

  let snapshot: VersionSnapshot;
  if (!previous || previousText === null || !fullChain) {
    // Первый срез, оборванная цепочка или загружен только «хвост» — храним
    // текст целиком: патч от неизвестной головы нельзя материализовать.
    snapshot = { ...base, content };
  } else {
    const patch = buildTextPatch(previousText, content);
    snapshot = shouldStoreFullSnapshot(previousText, content, patch)
      ? { ...base, content }
      : { ...base, patch };
  }

  return trimHistory([snapshot, ...history], HISTORY_LIMIT);
}

/**
 * Обрезка до лимита: вытесняемый срез («новый oldest») материализуется в полный,
 * иначе цепочка патчей останется без baseline.
 */
export function trimHistory(
  history: readonly VersionSnapshot[],
  limit: number = HISTORY_LIMIT
): VersionSnapshot[] {
  if (history.length <= limit) return [...history];

  const kept = history.slice(0, limit).map(entry => ({ ...entry }));
  const oldest = kept[limit - 1];
  if (typeof oldest.content === 'string') return kept;

  const text = materializeSnapshot(history, oldest.id);
  if (text === null) return kept;

  kept[limit - 1] = { ...oldest, content: text, patch: undefined };
  return kept;
}
