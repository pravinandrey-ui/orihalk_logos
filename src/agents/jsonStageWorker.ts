/**
 * Асинхронный фасад разбора JSON: воркер + синхронный фолбэк.
 *
 * Воркер получает `schemaId`, а не саму Zod-схему: объект схемы не клонируется
 * через `postMessage`, резолв идёт по реестру с обеих сторон.
 */
import { runJsonStageResult, type JsonStageResult } from './jsonStage';
import type { SchemaId, SchemaValue } from './schemaRegistry';
import { createWorkerTask, type WorkerTaskRunOptions } from '../utils/workerTask';

interface JsonStageRequest {
  raw: string;
  schemaId: SchemaId;
}

const jsonStageTask = createWorkerTask<JsonStageRequest, JsonStageResult>({
  id: 'json-stage',
  concurrency: 1,
  timeoutMs: 20_000,
  create: () =>
    new Worker(new URL('../workers/jsonStage.worker.ts', import.meta.url), { type: 'module' }),
  // Та же функция, что и в воркере: форма `{ value }` задана одним местом.
  fallback: runJsonStageResult,
});

/** Разобрать и провалидировать ответ модели вне главного потока. */
export async function runJsonStageAsync<K extends SchemaId>(
  raw: string,
  schemaId: K,
  opts?: WorkerTaskRunOptions
): Promise<SchemaValue<K>> {
  const response = await jsonStageTask.run({ raw, schemaId }, opts);
  return response.value as SchemaValue<K>;
}
