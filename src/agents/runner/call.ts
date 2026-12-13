/** Вызов модели: параметры запроса, фолбэк на другого провайдера, JSON-ответы, флаг квоты. */

import { AgentConfig } from '../../types/agent';
import { Book } from '../../types/book';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { resolveTokenSaving } from '../../utils/tokenSaving';
import { estimateTokens, executeProviderCall, isQuotaError } from '../../utils/llmClient';
import {
  buildReusedMessages,
  getStablePromptPrefix,
  recordTurn,
} from '../../utils/contextSession';
import { ChatMessage, LLMProvider } from '../../types/api';
import { errorMessage } from '../../utils/jsonValue';
import { cleanJsonString } from '../jsonStage';
import { runJsonStageAsync } from '../jsonStageWorker';
import type { SchemaId, SchemaValue } from '../schemaRegistry';

import { resolveAgentSystemPrompt } from './config';
import type { TokenHandler } from './context';
import {
  CallRoute,
  CallTarget,
  ModelRouteUnavailableError,
  isModelRouteUnavailable,
  resolveAgentModelRoute,
  resolveCallRoute,
} from '../../utils/stageModelRouting';

/**
 * Доступна ли цель вызова: у локального сервера нет ключа — решает выбранная
 * модель, у остальных провайдеров — непустой ключ.
 */
function isTargetAvailable(target: CallTarget): boolean {
  if (target.provider === 'local') return (target.config.model || '').trim().length > 0;
  return (target.config.apiKey || '').trim().length > 0;
}

/** Понятный текст про недоступную цель вызова (без англицизмов в UI). */
function unavailableMessage(target: CallTarget): string {
  if (target.provider === 'local') {
    return 'Локальная модель не выбрана. Откройте Настройки API и укажите модель локального сервера.';
  }
  return `Ключ API для провайдера (${target.provider.toUpperCase()}) не настроен! Откройте Настройки API.`;
}

/**
 * Прежняя точка входа для очистки JSON. Сам конвейер живёт в
 * `agents/jsonStage` — один источник истины для API-воркера и внешнего чата.
 */
export { cleanJsonString };

export function isUserAbort(message?: string): boolean {
  return !!message && (message.includes('прерван пользователем') || message.includes('отменен пользователем'));
}

/**
 * Опции транспорта для этапных агентов: переиспользование истории отключено.
 *
 * Флаг `contextReuse` — настройка экономии для диалогов; этап же каждый раз
 * несёт весь контекст и текст главы в `user`-промпте, поэтому подмешивание
 * прошлых обменов только раздувало вход (и счёт). Живёт рядом с транспортом,
 * потому что это его опция, а не свойство конкретного агента.
 */
export const STAGE_CALL = { reuseContext: false } as const;

/**
 * Выделяет необязательную первую строку «НАЗВАНИЕ: <название>» из ответа
 * планировщика (Outliner) и убирает её из текста плана. Если строки нет —
 * название пустое, а план возвращается без изменений: так старые сохранённые
 * промпты Outliner продолжают работать, а заголовок главы остаётся заглушкой.
 * Регулярное выражение терпит markdown-акценты (`**НАЗВАНИЕ:**`, `### НАЗВАНИЕ —`)
 * и повторы двоеточий/тире, потому что модели часто «жирнят» служебную строку.
 */

/**
 * Собирает параметры вызова с учётом экономии токенов (п.3):
 *  - переиспользование истории диалога (contextReuse) — прошлые обмены
 *    этого же агента добавляются перед текущим заданием;
 *  - кэш префикса (promptCaching) — стабильный системный блок помечается
 *    кэшируемым, а провайдеры с авто-кэшем подхватывают одинаковый префикс.
 *
 * Пара userPrompt/systemPrompt всегда остаётся самодостаточной (контекст внутри),
 * поэтому корректно работает и через прокси, и в прямом режиме. `messages`
 * добавляются только как надстройка для провайдеров, которые их поддерживают.
 */
function buildCallParams(
  systemPrompt: string,
  userPrompt: string,
  temperature: number,
  jsonMode: boolean,
  maxTokens: number | undefined,
  /** Провайдер маршрута: экономия читается из его карты, а не из глобальной. */
  provider: LLMProvider,
  /**
   * Переиспользовать историю прошлых обменов этого агента. Для диалоговых
   * вызовов (чат, адаптер) — да; для этапных — нет: прошлые `user`-промпты несут
   * весь контекст и текст главы, поэтому история только раздувала вход.
   */
  reuseHistory = true
): {
  params: { systemPrompt: string; userPrompt: string; temperature: number; jsonMode: boolean; maxTokens?: number; messages?: ChatMessage[]; cacheStablePrefix?: boolean; stableUserPrefix?: string; cachedPromptTokens?: number };
} {
  // Экономия — по провайдеру маршрута: у локального сервера кэш префикса и
  // параллельность часто приходится выключать, не трогая облачные модели.
  const { contextReuse, promptCaching } = resolveTokenSaving(provider);
  // Флаг — настройка, но этапный вызов её не использует: решение принимает
  // место вызова, а не агент (у одного агента бывает и этап, и диалог).
  const reuseEnabled = contextReuse && reuseHistory;
  // Стабильное начало задания (ориентиры, стиль, аудитория) — верхние блоки
  // user-промпта. Раньше здесь жил контекст Библии: он меняется от главы к
  // главе, поэтому обещание кэша было неверным, а второй cache breakpoint
  // Anthropic вообще не ставился.
  const stableUserPrefix = promptCaching ? getStablePromptPrefix() || undefined : undefined;
  const history = reuseEnabled ? buildReusedMessages(systemPrompt) : [];

  const messages: ChatMessage[] | undefined =
    history.length > 0
      ? [
          { role: 'system', content: systemPrompt },
          ...history,
          { role: 'user', content: userPrompt },
        ]
      : undefined;

  // Оценка кэшируемого объёма: system + стабильное начало задания. Ровно то,
  // что провайдер увидит как общий префикс двух соседних глав.
  const cachedPromptTokens = promptCaching
    ? estimateTokens(systemPrompt) + (stableUserPrefix ? estimateTokens(stableUserPrefix) : 0)
    : 0;

  return {
    params: {
      systemPrompt,
      userPrompt,
      temperature,
      jsonMode,
      maxTokens,
      messages,
      cacheStablePrefix: promptCaching,
      stableUserPrefix,
      cachedPromptTokens,
    },
  };
}

/**
 * Одноразовый сигнал «этап упал из-за лимита провайдера» для интерактивного
 * контура. Обработчики агентов в рабочей зоне сами ловят и «проглатывают»
 * ошибки, поэтому вместо обёртки над `runStage` сигнал централизуется в общем
 * транспорте `callWithFallback`: при финальном броске quota-ошибки выставляем
 * флаг, а `WritingWorkspace` после этапа в режиме `auto` его читает через
 * `consumeQuotaFallback()` и предлагает выполнить этап во внешнем чате.
 */
let quotaFallbackPending: { agentName: string; at: number } | null = null;

/**
 * Считать и сбросить флаг «подсказать внешний чат после ошибки лимита».
 * `agentName` защищает от чужого сигнала: параллельный/предыдущий агент не
 * должен показывать тост о лимите тому, чей вызов прошёл нормально.
 */
export function consumeQuotaFallback(agentName?: string): boolean {
  const pending = quotaFallbackPending;
  if (!pending) return false;
  if (agentName && pending.agentName !== agentName) return false;
  if (Date.now() - pending.at > 120_000) {
    quotaFallbackPending = null;
    return false;
  }
  quotaFallbackPending = null;
  return true;
}

export async function callWithFallback(
  systemPrompt: string,
  userPrompt: string,
  temperature: number,
  jsonMode: boolean,
  agentName: string,
  onToken?: TokenHandler,
  maxTokens?: number,
  /**
   * Маршрут вызова: модель этапа и её резерв. `null`/не задан — активный
   * провайдер и глобальный резерв из настроек (прежнее поведение).
   */
  route?: CallRoute | null,
  /** Книга вызова: расход попадает в её агрегат (`byBook`), а не только в общий. */
  bookId?: string,
  /**
   * Опции транспорта. `reuseContext: false` — этапный агент: история прошлых
   * обменов не подмешивается (в ней весь контекст и текст главы).
   */
  options: { reuseContext?: boolean } = {}
): Promise<string> {
  // Флаг относится к **последнему** вызову: новый вызов сбрасывает сигнал,
  // иначе квотная ошибка прошлого этапа всплывала бы ложным тостом позже.
  quotaFallbackPending = null;
  const callRoute = route ?? resolveCallRoute(null);
  const primary = callRoute.primary;
  const reuseHistory = options.reuseContext !== false;
  // Стрим разрешён и для JSON-агентов: живого текста в UI не показываем, зато
  // появляется индикатор прогресса и используется idle-таймаут вместо общего.
  const stream = !!onToken;

  if (!isTargetAvailable(primary)) {
    const message = unavailableMessage(primary);
    throw callRoute.explicit ? new ModelRouteUnavailableError(message) : new Error(message);
  }

  const { params } = buildCallParams(
    systemPrompt,
    userPrompt,
    temperature,
    jsonMode,
    maxTokens,
    primary.provider,
    reuseHistory
  );
  const contextReuse = resolveTokenSaving(primary.provider).contextReuse && reuseHistory;
  const finish = (text: string): string => {
    if (contextReuse) recordTurn(systemPrompt, userPrompt, text);
    return text;
  };
  // Провенанс этапа собирается после вызова, поэтому фактически ответившую цель
  // нужно вернуть наружу: иначе резервный провайдер записывался бы как основной.
  const reportTarget = (target: CallTarget): void => {
    callRoute.onActualTarget?.(target);
  };

  // Запускаем отслеживание активного запроса в сторе метрик
  const primaryRequest = useApiStatsStore
    .getState()
    .startRequest(
      agentName,
      primary.provider,
      primary.config.model,
      stream,
      jsonMode ? 'json' : 'text',
      bookId
    );
  const controller = primaryRequest.controller;

  try {
    // Статус в плашке считается из фазы и `activeRequest` (агент, провайдер,
    // модель) — `updateStage` здесь больше не нужен: он писал в карточку текст
    // «Ожидание ответа от…», который не снимался после перехода фазы и спорил с
    // бейджем. Переключение на резерв видно в журнале вызовов.
    useApiStatsStore.getState().setPhase('request', primaryRequest.id);

    const text = await executeProviderCall(primary.provider, primary.config, params, {
      signal: controller.signal,
      requestId: primaryRequest.id,
      onToken,
      stream,
    });
    reportTarget(primary);
    return finish(text);
  } catch (primaryError: unknown) {
    const primaryMessage = errorMessage(primaryError, 'неизвестная ошибка');
    // Если пользователь сам нажал "Прервать", не пробуем fallback
    if (controller.signal.aborted || isUserAbort(primaryMessage)) {
      throw primaryError;
    }

    console.warn(`Primary provider (${primary.provider}) failed:`, primaryError);
    const fallback = callRoute.fallback;

    if (fallback && isTargetAvailable(fallback)) {
      console.info(`Switching to fallback provider (${fallback.provider})...`);
      // Основная попытка уже закрыла свою запись в журнале (failRequest в
      // `executeProviderCall`), поэтому резерв — это **новая** запись запроса.
      // Иначе успех резерва не попадал в журнал вовсе, а сбой записывался бы на
      // основную модель. Контроллер тоже новый: отмена в UI должна обрывать
      // именно фактически выполняющийся запрос.
      const fallbackRequest = useApiStatsStore
        .getState()
        .startRequest(
          agentName,
          fallback.provider,
          fallback.config.model,
          stream,
          jsonMode ? 'json' : 'text',
          bookId
        );
      useApiStatsStore.getState().setPhase('request', fallbackRequest.id);

      try {
        const text = await executeProviderCall(fallback.provider, fallback.config, params, {
          signal: fallbackRequest.controller.signal,
          requestId: fallbackRequest.id,
          onToken,
          stream,
        });
        reportTarget(fallback);
        return finish(text);
      } catch (fallbackError: unknown) {
        const fallbackMessage = errorMessage(fallbackError, 'неизвестная ошибка');
        if (isQuotaError(primaryError)) {
        quotaFallbackPending = { agentName, at: Date.now() };
      }
        // Маршрут выбран этапом явно — молча подменять модель нельзя: этап
        // должен уйти во внешний чат с тем же промптом.
        if (callRoute.explicit) {
          throw new ModelRouteUnavailableError(
            `Модель этапа (${primary.provider}${primary.config.model ? `, ${primary.config.model}` : ''}) недоступна: ${primaryMessage}. Резерв (${fallback.provider}): ${fallbackMessage}`
          );
        }
        throw new Error(
          `Ошибка основного провайдера: ${primaryMessage}. Ошибка fallback-провайдера (${fallback.provider}): ${fallbackMessage}`,
          { cause: fallbackError }
        );
      }
    }

    if (callRoute.explicit) {
      throw new ModelRouteUnavailableError(
        `Модель этапа (${primary.provider}${primary.config.model ? `, ${primary.config.model}` : ''}) недоступна: ${primaryMessage}`
      );
    }

    if (isQuotaError(primaryError)) {
        quotaFallbackPending = { agentName, at: Date.now() };
      }
    throw primaryError;
  }
}

/**
 * Ошибка разбора/валидации JSON — единственная причина повторить ответ
 * уточняющим промптом. Транспортные и провайдерские сбои (сеть, таймаут, 5xx)
 * сюда не входят: их уже повторил `executeProviderCall`, а лишняя попытка
 * только тратит токены и маскирует настоящую причину под «плохой JSON».
 */
function isJsonAnswerError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = (error as { name?: unknown }).name;
  if (name === 'SyntaxError' || name === 'ZodError') return true;
  // Zod-ошибка может прийти через обёртку воркера: узнаём её по списку issues.
  return Array.isArray((error as { issues?: unknown }).issues);
}

/**
 * Общий прогон JSON-агента: стриминг-индикатор (без вывода сырого текста),
 * до 2 попыток с уточняющим промптом и Zod-валидацией ответа. Повторяется
 * только разбор/валидация: сбой провайдера сразу уходит вызывающему. Помощник
 * общий для Хранителя мира, Контролёра непрерывности и Критика, поэтому ретрай
 * и сохранение `isUserAbort` ведут себя одинаково у всех.
 */
export async function callJsonAgent<K extends SchemaId>(opts: {
  book: Book;
  agent: AgentConfig;
  userPrompt: string;
  /** Идентификатор Zod-схемы в реестре: разбор идёт в воркере. */
  schemaId: K;
  agentName: string;
  errorLabel?: string;
  /** Явный маршрут модели (этап); не задан — резолвится по агенту и книге. */
  route?: CallRoute | null;
  /** Наблюдатель сырого ответа: нужен канону, чтобы отличить починенный JSON. */
  onRaw?: (raw: string) => void;
}): Promise<SchemaValue<K>> {
  const { book, agent, userPrompt, schemaId, agentName, errorLabel, onRaw } = opts;
  const label = errorLabel || `Не удалось получить ответ агента «${agentName}»`;
  // Пустой обработчик включает стрим (индикатор прогресса), не засоряя буфер.
  const progressOnly: TokenHandler = () => {};
  // Модель этапа (основная + резерв): ручной запуск берёт первый включённый
  // этап с этим агентом — правило записано в `stageModelRouting`.
  const route = opts.route ?? resolveCallRoute(resolveAgentModelRoute(agent.id, book));

  let attempts = 0;
  let lastError = '';

  while (attempts < 2) {
    attempts++;
    const promptToSend =
      attempts === 1
        ? userPrompt
        : `${userPrompt}\n\nВнимание: прошлый ответ не прошел валидацию из-за ошибки: ${lastError}. Убедись, что отдаешь строго валидный JSON.`;

    // Транспорт вызывается вне `try` разбора: сеть, таймаут, 5xx и лимит — не
    // «плохой JSON». Они сразу пробрасываются (abort/model/quota обрабатывает
    // вызывающий), без второго круга запросов и ложной подписи о валидации.
    const response = await callWithFallback(
      resolveAgentSystemPrompt(agent, book),
      promptToSend,
      // Тон под книгу (`PipelineStage.temperature`) важнее конфига агента:
      // конфиг общий для всех книг, этап — принадлежит этой.
      route.temperature ?? agent.temperature,
      true,
      agentName,
      progressOnly,
      agent.maxTokens,
      route,
      book.id,
      // JSON-агент — это этап (Мир, Критик, непрерывность): история прошлых
      // обменов в него не подмешивается.
      { reuseContext: false }
    );

    try {
      onRaw?.(response);
      // Запрос уже завершён (finishRequest), но разбор ответа — отдельная фаза:
      // достраиваем её у последней записи журнала. Разбор и Zod-валидация идут
      // в воркере тем же конвейером, что и внешний чат (фолбэк — синхронно).
      useApiStatsStore.getState().setPhase('parsing');
      const validated = await runJsonStageAsync(response, schemaId);
      useApiStatsStore.getState().setPhase('done');
      return validated;
    } catch (err: unknown) {
      if (isUserAbort(errorMessage(err, '')) || isModelRouteUnavailable(err)) {
        // Прерывание и недоступная модель не лечатся повтором с уточнением.
        throw err;
      }
      if (!isJsonAnswerError(err)) {
        // Сбой самого разбора (воркер, отмена) — не повод переспрашивать модель.
        throw err;
      }
      lastError = errorMessage(err, 'Ошибка парсинга JSON');
      console.warn(`${agentName}: попытка ${attempts} не прошла валидацию`, err);
      if (attempts >= 2) {
        throw new Error(`${label}: ${lastError}`, { cause: err });
      }
    }
  }

  throw new Error(`${label}: ${lastError}`);
}

/**
 * Тонкий публичный хелпер для JSON-вызовов вне агентов пайплайна (например,
 * генерация батчей в мастер импорта Библиотеки): переиспользует транспорт
 * `callWithFallback` — резервный провайдер, кэш промпта, статистику и индикатор
 * `ApiActivityOverlay`. Возвращает сырой текст ответа модели; разбор и
 * Zod-валидация — на стороне вызывающего кода.
 */
export async function generateJsonCompletion(opts: {
  systemPrompt: string;
  userPrompt: string;
  agentName: string;
  temperature?: number;
  maxTokens?: number;
  onToken?: TokenHandler;
  /** Маршрут модели; вне пайплайна (импорт Библиотеки) не задаётся. */
  route?: CallRoute | null;
  /** Книга вызова; вне пайплайна её нет — расход остаётся в общем итоге. */
  bookId?: string;
}): Promise<string> {
  // Пустой обработчик включает стрим (индикатор прогресса) без вывода в буфер.
  const progressOnly: TokenHandler = () => {};
  return callWithFallback(
    opts.systemPrompt,
    opts.userPrompt,
    opts.temperature ?? 0.7,
    true,
    opts.agentName,
    opts.onToken ?? progressOnly,
    opts.maxTokens,
    opts.route,
    opts.bookId
  );
}
