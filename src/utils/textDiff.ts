/**
 * Фасад diff: пословное и построчное сравнение текстов.
 *
 * Алгоритм и токенизация живут по своим швам (`utils/diff/*`), здесь — только
 * публичные имена. Функции **синхронные**: журнал версий (`chapterHistory`)
 * строит патчи в момент записи и не должен зависеть от воркера. Для диалогов
 * сравнения есть асинхронный фасад `utils/textDiffWorker.ts`.
 */
import { diffTokenArrays } from './diff/core';
import {
  DiffStats,
  DiffToken,
  DiffType,
  diffStats,
  tokenizeLines,
  tokenizeWords,
} from './diff/tokens';

export type { DiffStats, DiffToken, DiffType };
export { diffStats, tokenizeLines, tokenizeWords };

/** Diff двух текстов по словам. */
export function diffWords(a: string, b: string): DiffToken[] {
  return diffTokenArrays(tokenizeWords(a), tokenizeWords(b));
}

/** Diff двух текстов по строкам — для читаемого сравнения шаблонов промптов. */
export function diffLines(a: string, b: string): DiffToken[] {
  return diffTokenArrays(tokenizeLines(a), tokenizeLines(b));
}

/** Пакетный запрос diff: так его принимает воркер (`workers/textDiff.worker.ts`). */
export interface DiffPairsRequest {
  kind: 'words' | 'lines';
  pairs: Array<{ left: string; right: string }>;
}

/** Ответ пакетного diff — форма `results` повторяется в ответе воркера. */
export interface DiffPairsResponse {
  results: DiffToken[][];
}

/**
 * Пакетный diff: одна функция и для воркера, и для фолбэка на главном потоке.
 * Форма ответа задаётся здесь, поэтому воркер не может ответить «по-своему» —
 * рассинхрон конверта уже один раз давал молчаливое «изменений нет».
 */
export function diffPairs(request: DiffPairsRequest): DiffPairsResponse {
  const diff = request.kind === 'lines' ? diffLines : diffWords;
  return { results: request.pairs.map(pair => diff(pair.left, pair.right)) };
}
