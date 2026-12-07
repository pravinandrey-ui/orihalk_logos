/// <reference lib="webworker" />
/**
 * Воркер разбора ответа модели: `onmessage`-обёртка над `runJsonStageResult`.
 * Ни компонентов, ни сторов — только чистая функция из `agents/jsonStage`.
 *
 * Конверт сообщения общий для всех воркеров (`utils/workerTask.ts`):
 * `{ id, req }` → `{ id, result }` либо `{ id, error }`.
 */
import { runJsonStageResult, type JsonStageResult } from '../agents/jsonStage';
import type { SchemaId } from '../agents/schemaRegistry';

interface JsonStageWorkerRequest {
  raw: string;
  schemaId: SchemaId;
}

interface JsonStageWorkerEnvelope {
  id: number;
  req?: JsonStageWorkerRequest;
}

interface JsonStageWorkerReply {
  id: number;
  result?: JsonStageResult;
  error?: string;
}

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

workerScope.onmessage = (event: MessageEvent<JsonStageWorkerEnvelope>) => {
  const envelope = event.data;
  if (!envelope || typeof envelope.id !== 'number') return;

  const reply = (payload: Omit<JsonStageWorkerReply, 'id'>): void => {
    const message: JsonStageWorkerReply = { id: envelope.id, ...payload };
    workerScope.postMessage(message);
  };

  const request = envelope.req;
  if (!request || typeof request.raw !== 'string') {
    reply({ error: 'Запрос разбора без текста ответа' });
    return;
  }

  try {
    reply({ result: runJsonStageResult(request) });
  } catch (error) {
    reply({ error: error instanceof Error ? error.message : 'Ошибка разбора ответа' });
  }
};

export {};
