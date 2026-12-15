import {
  LOCAL_DIAGNOSTIC_MESSAGES,
  localChatOkMessage,
  localModelMissingMessage,
  localModelsFoundMessage,
} from '../data/errorMessages';
import { getErrorMessage } from './errors';
import type { LocalDiagnosticFixId } from './localDiagnosticFixes';
import { localModelEndpoints, mixedContentWarning, normalizeLocalBase } from './localLlm';
import { probeLocalModel } from './modelLatencyProbe';
import { redactText } from './redact';

/**
 * Диагностика локального сервера — таблица решений, а не набор try/catch.
 *
 * Браузер не говорит, *почему* запрос к `localhost` не прошёл: «сервер не
 * запущен», «сервер без заголовков CORS» и «не тот путь» выглядят одинаково —
 * `TypeError: Failed to fetch`. Поэтому шаги идут от простого к сложному и каждый
 * отвечает на один вопрос: адрес разобран? протокол не заблокирует запрос? сервер
 * ответил? какие модели? отвечает ли выбранная модель? Отказ одного шага не
 * отменяет остальные, а причина и готовая команда — данные
 * (`utils/localDiagnosticFixes.ts`), не текст в компоненте.
 */

/** Собственный лимит шага: диагностика обязана закончиться, даже если сервер молчит. */
const REQUEST_TIMEOUT_MS = 6_000;

export type LocalDiagnosticStatus = 'ok' | 'warn' | 'error' | 'skip';

type LocalDiagnosticStepId = 'url' | 'protocol' | 'reachable' | 'models' | 'chat';

interface LocalDiagnosticStep {
  id: LocalDiagnosticStepId;
  /** Заголовок шага: что именно проверяли. */
  title: string;
  status: LocalDiagnosticStatus;
  /** Причина или результат — одной фразой, по-русски. */
  detail: string;
  /** Готовая подсказка из каталога решений; `null` — советовать нечего. */
  fixId: LocalDiagnosticFixId | null;
}

export interface LocalDiagnosisReport {
  baseUrl: string;
  model: string;
  /** Худший статус шагов — по нему UI выбирает тон блока. */
  status: LocalDiagnosticStatus;
  steps: LocalDiagnosticStep[];
}

/** Вес статуса для итога: ошибка перекрывает предупреждение, предупреждение — «пропуск». */
const STATUS_RANK: Record<LocalDiagnosticStatus, number> = { ok: 0, skip: 1, warn: 2, error: 3 };

function makeStep(
  id: LocalDiagnosticStepId,
  title: string,
  status: LocalDiagnosticStatus,
  detail: string,
  fixId: LocalDiagnosticFixId | null = null
): LocalDiagnosticStep {
  // Отчёт диагностики можно скопировать в issue: ни адрес с параметром
  // `api_key`, ни текст ошибки провайдера не должны унести секрет с собой.
  return { id, title, status, detail: redactText(detail), fixId };
}

function worstStatus(steps: LocalDiagnosticStep[]): LocalDiagnosticStatus {
  return steps.reduce<LocalDiagnosticStatus>(
    (worst, step) => (STATUS_RANK[step.status] > STATUS_RANK[worst] ? step.status : worst),
    'ok'
  );
}

/** Один запрос с собственным лимитом: шаг не должен висеть на молчащем сервере. */
async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Идентификаторы моделей из ответа OpenAI-совместимого сервера или Ollama. */
async function readModelIds(response: Response): Promise<string[]> {
  const payload: unknown = await response.json().catch(() => null);
  if (!payload || typeof payload !== 'object') return [];
  const record = payload as { data?: unknown; models?: unknown };
  const list = Array.isArray(record.data) ? record.data : Array.isArray(record.models) ? record.models : [];
  return list
    .map(item => {
      if (!item || typeof item !== 'object') return undefined;
      const entry = item as { id?: unknown; name?: unknown };
      const id = typeof entry.id === 'string' ? entry.id : typeof entry.name === 'string' ? entry.name : undefined;
      return id;
    })
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
}

/**
 * Отличие «сервер не запущен» от «сервер ответил, но без разрешения CORS».
 *
 * Браузер не отдаёт деталей отказа, поэтому повторяем запрос в непрозрачном
 * режиме: непрозрачный ответ означает, что сервер жив и ответил — читать ответ не
 * дало отсутствие заголовков CORS.
 */
async function looksLikeCorsBlock(url: string): Promise<boolean> {
  try {
    await fetchWithTimeout(url, { mode: 'no-cors' });
    return true;
  } catch {
    return false;
  }
}

/** `llama3` и `llama3:latest` — одна модель: сервер дописывает тег. */
function matchesModel(id: string, model: string): boolean {
  const a = id.trim().toLowerCase();
  const b = model.trim().toLowerCase();
  return a === b || a.startsWith(`${b}:`) || b.startsWith(`${a}:`);
}

function checkUrl(baseUrl: string): LocalDiagnosticStep {
  const title = 'Адрес сервера';
  if (!baseUrl) return makeStep('url', title, 'error', LOCAL_DIAGNOSTIC_MESSAGES['url-empty']);
  try {
    const parsed = new URL(baseUrl);
    // `localhost:11434` разбирается как URL со схемой `localhost:` — это не сервер,
    // а опечатка, и сказать об этом надо до сетевых шагов.
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('unsupported scheme');
    return makeStep('url', title, 'ok', `Адрес разобран: ${parsed.origin}`);
  } catch {
    return makeStep('url', title, 'error', LOCAL_DIAGNOSTIC_MESSAGES['url-invalid'], 'base-path');
  }
}

function checkProtocol(baseUrl: string, baseOk: boolean): LocalDiagnosticStep {
  const title = 'Протокол страницы';
  if (!baseOk) return makeStep('protocol', title, 'skip', 'Адрес не разобран — проверять протокол нечего.');
  const warning = mixedContentWarning(baseUrl);
  return warning
    ? makeStep('protocol', title, 'warn', warning)
    : makeStep('protocol', title, 'ok', LOCAL_DIAGNOSTIC_MESSAGES['protocol-ok']);
}

interface ReachableOutcome {
  step: LocalDiagnosticStep;
  /** Модели сервера; `null` — список получить не удалось. */
  ids: string[] | null;
}

async function checkReachable(baseUrl: string): Promise<ReachableOutcome> {
  const title = 'Доступность сервера';
  const endpoints = localModelEndpoints(baseUrl);

  for (const endpoint of endpoints) {
    try {
      const response = await fetchWithTimeout(endpoint.url);
      if (response.ok) {
        return {
          step: makeStep('reachable', title, 'ok', LOCAL_DIAGNOSTIC_MESSAGES['reachable-ok']),
          ids: await readModelIds(response),
        };
      }
      if (response.status === 401 || response.status === 403) {
        return {
          step: makeStep('reachable', title, 'error', LOCAL_DIAGNOSTIC_MESSAGES['reachable-auth']),
          ids: null,
        };
      }
      // 404 — у этого пути нет списка моделей; пробуем следующий кандидат.
      if (response.status !== 404) {
        return {
          step: makeStep(
            'reachable',
            title,
            'error',
            `Сервер ответил HTTP ${response.status} на запрос списка моделей.`
          ),
          ids: null,
        };
      }
    } catch {
      const corsBlocked = await looksLikeCorsBlock(endpoint.url);
      return {
        step: corsBlocked
          ? makeStep('reachable', title, 'error', LOCAL_DIAGNOSTIC_MESSAGES['reachable-cors'], 'cors')
          : makeStep('reachable', title, 'error', LOCAL_DIAGNOSTIC_MESSAGES['reachable-down'], 'start'),
        ids: null,
      };
    }
  }

  return {
    step: makeStep('reachable', title, 'error', LOCAL_DIAGNOSTIC_MESSAGES['reachable-404'], 'base-path'),
    ids: null,
  };
}

function checkModels(ids: string[], model: string): LocalDiagnosticStep {
  const title = 'Список моделей';
  if (ids.length === 0) return makeStep('models', title, 'warn', LOCAL_DIAGNOSTIC_MESSAGES['models-empty'], 'model');
  if (model && !ids.some(id => matchesModel(id, model))) {
    return makeStep('models', title, 'warn', localModelMissingMessage(model), 'model');
  }
  return makeStep('models', title, 'ok', localModelsFoundMessage(ids.length, model));
}

async function checkChat(baseUrl: string, model: string, reachable: boolean): Promise<LocalDiagnosticStep> {
  const title = 'Пробный ответ модели';
  if (!reachable) return makeStep('chat', title, 'skip', 'Сервер недоступен — пробный запрос не отправлялся.');
  if (!model) return makeStep('chat', title, 'skip', LOCAL_DIAGNOSTIC_MESSAGES['chat-skip']);
  try {
    const result = await probeLocalModel({ baseUrl, model });
    return makeStep('chat', title, 'ok', localChatOkMessage(result.totalMs, result.text));
  } catch (e) {
    const reason = getErrorMessage(e, '');
    const detail = reason
      ? `${LOCAL_DIAGNOSTIC_MESSAGES['chat-failed']} ${reason}`
      : LOCAL_DIAGNOSTIC_MESSAGES['chat-failed'];
    return makeStep('chat', title, 'error', detail);
  }
}

/**
 * Полный отчёт по локальному серверу: пять шагов, итоговый статус и адрес, на
 * котором всё проверялось. Функция не бросает — сбой каждого шага и есть её
 * результат.
 */
export async function diagnoseLocalEndpoint(params: {
  baseUrl?: string;
  model?: string;
}): Promise<LocalDiagnosisReport> {
  const baseUrl = normalizeLocalBase(params.baseUrl);
  const model = (params.model ?? '').trim();

  const urlStep = checkUrl(baseUrl);
  const baseOk = urlStep.status === 'ok';
  const protocolStep = checkProtocol(baseUrl, baseOk);
  const reachable = baseOk
    ? await checkReachable(baseUrl)
    : {
        step: makeStep('reachable', 'Доступность сервера', 'skip', 'Адрес не разобран — проверять нечего.'),
        ids: null,
      };
  const modelsStep = reachable.ids
    ? checkModels(reachable.ids, model)
    : makeStep('models', 'Список моделей', 'skip', 'Список моделей не получен — шаг пропущен.');
  const chatStep = await checkChat(baseUrl, model, reachable.step.status === 'ok');

  const steps = [urlStep, protocolStep, reachable.step, modelsStep, chatStep];
  return { baseUrl: redactText(baseUrl), model, status: worstStatus(steps), steps };
}
