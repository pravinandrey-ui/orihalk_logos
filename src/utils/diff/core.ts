/**
 * Diff массивов токенов с **линейной памятью**.
 *
 * Реконструкция LCS идёт дихотомией (Хиршберг): на каждом шаге считаются ряды
 * длины `m` для первой и второй половины левого массива, выбирается точка
 * разреза с максимальной суммой, и задача делится пополам. Память — O(min(n,m)),
 * время — O(n·m), поэтому крупные входы считаются в воркере, а не на главном
 * потоке; от «бюджета ячеек» остался только грубый фолбэк для крайних случаев
 * (`limits.ts`).
 *
 * Инвариант поведения сохранён: склейка `equal + del` = левый массив,
 * `equal + add` = правый; внутри одной замены сначала идут удаления (это же
 * ожидает `textDiff.test.ts`).
 */
import { DIFF_WORK_BUDGET, estimateDiffWork } from './limits';
import { DiffToken, pushToken } from './tokens';

/** Все удаления, затем все вставки — «грубый, но полный» diff. */
function roughDiff(left: readonly string[], right: readonly string[]): DiffToken[] {
  const tokens: DiffToken[] = [];
  for (const token of left) pushToken(tokens, 'del', token);
  for (const token of right) pushToken(tokens, 'add', token);
  return tokens;
}

/**
 * Длина LCS для всех префиксов `b`: `row[j] = LCS(a, b[0..j))`.
 * Два ряда вместо матрицы — память O(m).
 */
function lcsPrefixRow(a: readonly string[], b: readonly string[]): Int32Array {
  const previous = new Int32Array(b.length + 1);
  const current = new Int32Array(b.length + 1);
  for (let i = 0; i < a.length; i += 1) {
    const token = a[i];
    current[0] = 0;
    for (let j = 1; j <= b.length; j += 1) {
      current[j] =
        token === b[j - 1] ? previous[j - 1] + 1 : Math.max(previous[j], current[j - 1]);
    }
    previous.set(current);
  }
  return previous;
}

/**
 * Длина LCS для всех суффиксов `b`: `row[j] = LCS(a, b[j..m))`.
 * Считается теми же рядами по развёрнутым массивам.
 */
function lcsSuffixRow(a: readonly string[], b: readonly string[]): Int32Array {
  const reversed = lcsPrefixRow([...a].reverse(), [...b].reverse());
  const result = new Int32Array(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) result[j] = reversed[b.length - j];
  return result;
}

/**
 * Рекурсивная реконструкция: отсекает общий префикс/суффикс, а середину делит
 * по точке максимальной суммы прямого и обратного LCS.
 */
function diffRange(
  a: readonly string[],
  a0: number,
  a1: number,
  b: readonly string[],
  b0: number,
  b1: number,
  out: DiffToken[]
): void {
  let start = 0;
  while (a0 + start < a1 && b0 + start < b1 && a[a0 + start] === b[b0 + start]) start += 1;
  for (let index = 0; index < start; index += 1) pushToken(out, 'equal', a[a0 + index]);
  a0 += start;
  b0 += start;

  let end = 0;
  while (a1 - end > a0 && b1 - end > b0 && a[a1 - end - 1] === b[b1 - end - 1]) end += 1;
  const aEnd = a1 - end;
  const bEnd = b1 - end;

  const n = aEnd - a0;
  const m = bEnd - b0;

  if (n === 0) {
    for (let j = b0; j < bEnd; j += 1) pushToken(out, 'add', b[j]);
  } else if (m === 0) {
    for (let i = a0; i < aEnd; i += 1) pushToken(out, 'del', a[i]);
  } else if (n === 1) {
    // Один токен слева: ищем его первое вхождение справа — этого достаточно.
    const token = a[a0];
    let found = -1;
    for (let j = b0; j < bEnd; j += 1) {
      if (b[j] === token) {
        found = j;
        break;
      }
    }
    if (found < 0) {
      pushToken(out, 'del', token);
      for (let j = b0; j < bEnd; j += 1) pushToken(out, 'add', b[j]);
    } else {
      for (let j = b0; j < found; j += 1) pushToken(out, 'add', b[j]);
      pushToken(out, 'equal', token);
      for (let j = found + 1; j < bEnd; j += 1) pushToken(out, 'add', b[j]);
    }
  } else {
    const mid = a0 + (n >> 1);
    const leftA = a.slice(a0, mid);
    const rightA = a.slice(mid, aEnd);
    const middleB = b.slice(b0, bEnd);
    const forward = lcsPrefixRow(leftA, middleB);
    const backward = lcsSuffixRow(rightA, middleB);
    let bestSplit = 0;
    let bestScore = -1;
    for (let j = 0; j <= m; j += 1) {
      const score = forward[j] + backward[j];
      if (score > bestScore) {
        bestScore = score;
        bestSplit = j;
      }
    }
    diffRange(a, a0, mid, b, b0, b0 + bestSplit, out);
    diffRange(a, mid, aEnd, b, b0 + bestSplit, bEnd, out);
  }

  for (let index = aEnd; index < a1; index += 1) pushToken(out, 'equal', a[index]);
}

/**
 * В каждой серии несовпадений сначала удаления, затем вставки. Порядок внутри
 * типа сохраняется, поэтому инвариант полноты не страдает, а «было → стало»
 * читается одинаково независимо от того, как алгоритм разрезал LCS.
 */
function orderHunks(tokens: DiffToken[]): DiffToken[] {
  const ordered: DiffToken[] = [];
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    if (token.type === 'equal') {
      pushToken(ordered, 'equal', token.text);
      index += 1;
      continue;
    }
    const deletions: string[] = [];
    const additions: string[] = [];
    while (index < tokens.length && tokens[index].type !== 'equal') {
      if (tokens[index].type === 'del') deletions.push(tokens[index].text);
      else additions.push(tokens[index].text);
      index += 1;
    }
    for (const text of deletions) pushToken(ordered, 'del', text);
    for (const text of additions) pushToken(ordered, 'add', text);
  }
  return ordered;
}

/**
 * Точный diff массивов токенов. Общий префикс и суффикс отсекаются заранее:
 * для соседних версий главы различается небольшой фрагмент, и бюджет работы
 * расходуется только на него. При превышении бюджета — грубый полный diff
 * (все удаления, затем все вставки).
 */
export function diffTokenArrays(left: readonly string[], right: readonly string[]): DiffToken[] {
  // Пустая сторона — одна серия изменений, а не токен на каждое слово:
  // «текст появился целиком» читается как одна вставка, а не как список слов.
  if (left.length === 0 || right.length === 0) {
    const only: DiffToken[] = [];
    const type = left.length === 0 ? 'add' : 'del';
    for (const text of left.length === 0 ? right : left) pushToken(only, type, text);
    return only;
  }

  let start = 0;
  while (start < left.length && start < right.length && left[start] === right[start]) start += 1;

  let endLeft = left.length;
  let endRight = right.length;
  while (endLeft > start && endRight > start && left[endLeft - 1] === right[endRight - 1]) {
    endLeft -= 1;
    endRight -= 1;
  }

  const tokens: DiffToken[] = [];
  for (let index = 0; index < start; index += 1) pushToken(tokens, 'equal', left[index]);

  const n = endLeft - start;
  const m = endRight - start;
  if (estimateDiffWork(n, m) > DIFF_WORK_BUDGET) {
    for (const token of roughDiff(left.slice(start, endLeft), right.slice(start, endRight))) {
      pushToken(tokens, token.type, token.text);
    }
  } else {
    const middle: DiffToken[] = [];
    diffRange(left, start, endLeft, right, start, endRight, middle);
    for (const token of orderHunks(middle)) pushToken(tokens, token.type, token.text);
  }

  for (let index = endLeft; index < left.length; index += 1) {
    pushToken(tokens, 'equal', left[index]);
  }

  return tokens;
}
