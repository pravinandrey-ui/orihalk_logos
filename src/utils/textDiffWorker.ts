/**
 * Асинхронный фасад diff для диалогов сравнения.
 *
 * Считает в воркере, но всегда умеет тот же расчёт синхронно (фолбэк клиента
 * воркера): jsdom в юнит-тестах воркера не имеет. `diffManyAsync` отправляет
 * весь список срезов одним запросом — диалог истории не делает diff циклом на
 * главном потоке.
 */
import { DiffToken } from './diff/tokens';
import { diffPairs, type DiffPairsRequest, type DiffPairsResponse } from './textDiff';
import { createWorkerTask, type WorkerTaskRunOptions } from './workerTask';

type DiffKind = DiffPairsRequest['kind'];

const diffTask = createWorkerTask<DiffPairsRequest, DiffPairsResponse>({
  id: 'text-diff',
  concurrency: 1,
  timeoutMs: 30_000,
  create: () =>
    new Worker(new URL('../workers/textDiff.worker.ts', import.meta.url), { type: 'module' }),
  // Тот же `diffPairs`, что и в воркере: форма ответа задана одним местом.
  fallback: diffPairs,
});

/** Diff набора пар одним проходом: `[{ left, right }]` → токены каждой пары. */
async function diffPairsAsync(
  kind: DiffKind,
  pairs: Array<{ left: string; right: string }>,
  opts?: WorkerTaskRunOptions
): Promise<DiffToken[][]> {
  if (pairs.length === 0) return [];
  const response = await diffTask.run({ kind, pairs }, opts);
  return response.results;
}

/** Асинхронный пословный diff двух текстов. */
export async function diffWordsAsync(
  left: string,
  right: string,
  opts?: WorkerTaskRunOptions
): Promise<DiffToken[]> {
  const [tokens] = await diffPairsAsync('words', [{ left, right }], opts);
  return tokens ?? [];
}

/** Асинхронный построчный diff двух текстов. */
export async function diffLinesAsync(
  left: string,
  right: string,
  opts?: WorkerTaskRunOptions
): Promise<DiffToken[]> {
  const [tokens] = await diffPairsAsync('lines', [{ left, right }], opts);
  return tokens ?? [];
}

/**
 * Diff каждого среза к текущему тексту — один запрос в воркер. Возвращает
 * `null` для срезов с оборванной цепочкой (текст не материализован).
 */
export async function diffManyAsync(
  sources: Array<{ id: string; text: string | null }>,
  target: string,
  opts?: WorkerTaskRunOptions & { kind?: DiffKind }
): Promise<Map<string, DiffToken[]>> {
  const usable = sources.filter(
    (source): source is { id: string; text: string } => source.text !== null
  );
  const result = new Map<string, DiffToken[]>();
  if (usable.length === 0) return result;

  const batches = await diffPairsAsync(
    opts?.kind ?? 'words',
    usable.map(source => ({ left: source.text, right: target })),
    opts
  );
  usable.forEach((source, index) => {
    const tokens = batches[index];
    if (tokens) result.set(source.id, tokens);
  });
  return result;
}
