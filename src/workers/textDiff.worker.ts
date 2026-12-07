/// <reference lib="webworker" />
/**
 * Воркер diff: только `onmessage`-обёртка над `diffPairs` из `utils/textDiff`.
 * Ни компонентов, ни сторов — граница слоёв сохраняется.
 *
 * Конверт сообщения общий для всех воркеров (`utils/workerTask.ts`):
 * `{ id, req }` → `{ id, result }` либо `{ id, error }`. Запрос без `req` не
 * молчит: пустой diff выглядел бы как «изменений нет» вместо сбоя.
 */
import { diffPairs, type DiffPairsRequest, type DiffPairsResponse } from '../utils/textDiff';

interface DiffWorkerEnvelope {
  id: number;
  req?: DiffPairsRequest;
}

interface DiffWorkerReply {
  id: number;
  result?: DiffPairsResponse;
  error?: string;
}

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

workerScope.onmessage = (event: MessageEvent<DiffWorkerEnvelope>) => {
  const envelope = event.data;
  if (!envelope || typeof envelope.id !== 'number') return;

  const reply = (payload: Omit<DiffWorkerReply, 'id'>): void => {
    const message: DiffWorkerReply = { id: envelope.id, ...payload };
    workerScope.postMessage(message);
  };

  const request = envelope.req;
  if (!request || !Array.isArray(request.pairs)) {
    reply({ error: 'Запрос diff без списка пар' });
    return;
  }

  try {
    reply({ result: diffPairs(request) });
  } catch (error) {
    reply({ error: error instanceof Error ? error.message : 'Ошибка diff' });
  }
};

export {};
