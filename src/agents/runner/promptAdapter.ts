/** Адаптер промптов под книгу (мастер настройки). */

import { AgentConfig, AgentId } from '../../types/agent';
import { Book } from '../../types/book';
import { errorMessage } from '../../utils/jsonValue';
import { buildCreativeBriefContext } from '../../types/creativeBrief';
import { resolvePromptSetId } from '../../data/workTypes';
import { applyRevisionPatches, type RevisionPatch } from '../../utils/patchApplier';
import { demandsSensoryQuota, losesSensoryPolicy } from '../../utils/sensoryPolicy';
import { reportError } from '../../utils/errorReporter';
import { PromptAdapterResultSchema } from '../schemas';

import { callWithFallback, cleanJsonString, isUserAbort } from './call';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt } from './config';
import { buildBookStyleBlock } from './promptBuilders';

/* ------------------------------------------------------------------ */
/* Адаптер промптов под книгу (мастер настройки)                       */
/* ------------------------------------------------------------------ */

/** Потолок исходного промпта, который уходит адаптеру (чтобы не раздувать запрос). */
const PROMPT_ADAPTER_SOURCE_LIMIT = 6000;

/**
 * Доля от исходной длины, ниже которой ответ считаем усечённым и отклоняем.
 *
 * Порог жёсткий: молча принять «адаптацию», выбросившую половину правил, значит
 * потерять дисциплину промпта там, где её никто не заметит. Автору отказ виден
 * в диффе («Пропущено») и в строке «Объём», а решение — перезапустить или
 * применить вручную.
 */
export const PROMPT_ADAPTER_MIN_RATIO = 0.8;

/**
 * Ответ модели по одному агенту: либо готовый промпт целиком, либо пары правок.
 *
 * Режим правок — безопасный путь: модель возвращает только изменённые места,
 * служебные разделы остаются дословными, а собрать итог может приложение
 * (`applyRevisionPatches`). Промах якоря не портит промпт: агент выбывает из
 * режима правок и добирается обычным запросом полного текста.
 */
export type AdaptedPromptPayload = { systemPrompt: string } | { edits: RevisionPatch[] };

/** Принятая адаптация одного агента. */
export interface AdaptedPromptEntry {
  systemPrompt: string;
  /** `patched` — собрано из правок, `full` — модель вернула промпт целиком. */
  mode: 'patched' | 'full';
  /** Объём нового промпта к исходному (1 — столько же символов). */
  keptRatio: number;
}

export type AdaptedPromptMap = Record<string, AdaptedPromptEntry>;

/** Агент, чья адаптация не принята, и причина — для строки в диалоге. */
export interface RejectedAdaptation {
  agentId: string;
  name: string;
  reason: string;
}

export interface AdaptationOutcome {
  accepted: AdaptedPromptMap;
  rejected: RejectedAdaptation[];
}

/**
 * Можно ли адаптировать промпты этой книги.
 *
 * У сборника дисциплина рассказов задана **текстом набора** (закрытый финал
 * рассказа, изоляция персонажей и событий по рассказам), и переписывание
 * промптов её стирает. «Почти сохранить» правило нельзя: проверка была бы
 * эвристической, а цена ошибки — тихая порча пайплайна сборника. Стиль и тон
 * доезжают стилевым блоком (`buildBookStyleBlock`), поэтому адаптация сборнику
 * не нужна.
 */
export function canAdaptPrompts(book: Pick<Book, 'kind'>): boolean {
  return resolvePromptSetId(book) !== 'collection';
}

/** Почему адаптация недоступна — один текст для плашки в UI и для лога раннера. */
export const PROMPT_ADAPTER_BLOCKED_REASON =
  'Адаптация недоступна для сборника: набор задаёт дисциплину рассказов (закрытый финал рассказа, изоляция персонажей и событий по рассказам), и переписывание промптов её стирает. Стиль и тон книги доходят до писателя отдельным стилевым блоком — он работает и без адаптации.';

/**
 * Агенты, чью схему ответа переписывать нельзя.
 *
 * У этих агентов JSON-схема ответа не плоская: ключи вложенных записей
 * (`charactersToUpdate[].canonFacts`, `issues[].severity`, дифф мира при
 * импорте) читаются кодом по именам. Адаптер переписывает текст промпта — и
 * заодно молча меняет ключи схемы, а падение будет уже на разборе ответа и
 * испортит канон книги. Поэтому блокируем на уровне агента, а не книги:
 * решение про `canAdaptPrompts` — про тип произведения, а не про безопасность
 * схемы.
 */
export const ADAPTATION_BLOCKED_AGENTS: AgentId[] = [
  'entityExtractor',
  'continuityChecker',
  'importAnalyst',
];

/** Можно ли переписывать промпт этого агента (строгая схема — нельзя). */
export function isAdaptableAgent(agentId: AgentId): boolean {
  return !ADAPTATION_BLOCKED_AGENTS.includes(agentId);
}

/**
 * Плашка «кого не адаптируем и почему» — один текст для диалога адаптации и для
 * чат-канала.
 *
 * Имена берутся из фактического состава (`agents`), а не из списка в тексте:
 * мастер передаёт агентов выбранных этапов, и обещать «Хранителя мира» там, где
 * его в пайплайне нет, — та же неправда, что и «пропущен». `null` — блокировать
 * нечего, плашка не нужна.
 */
export function describeNonAdaptableAgents(agents: AgentConfig[]): string | null {
  const names = agents.filter(a => !isAdaptableAgent(a.id)).map(a => a.name);
  if (names.length === 0) return null;
  return `Не адаптируются: ${names.join(', ')} — у них строгая JSON-схема ответа, и переписанные ключи сломали бы разбор канона. Промпты этих агентов остаются прежними.`;
}

/** Отбрасывает агентов со строгой схемой: остальным адаптация разрешена. */
export function filterAdaptableAgents(agents: AgentConfig[]): AgentConfig[] {
  return agents.filter(a => isAdaptableAgent(a.id));
}

/** Процент для строки «Объём»: 94% — промпт сохранил почти всю длину. */
export function formatKeptRatio(entry: Pick<AdaptedPromptEntry, 'keptRatio'>): string {
  return `${Math.round(entry.keptRatio * 100)}%`;
}

/**
 * Приводит ответ модели к принятой адаптации либо к причине отказа.
 *
 * Порядок проверок один для обоих каналов и обоих режимов: собрать текст
 * (правки или полный промпт), отбросить пустое, отбросить усечённое, отбросить
 * вернувшуюся квоту сенсорных деталей и потерянное правило.
 *
 * Проверка сенсорики детерминированная (`utils/sensoryPolicy.ts`), а не
 * пожелание в тексте адаптера: модель, «улучшая» промпт под жанр, легко
 * дописывает «не меньше двух невизуальных ощущений» или выбрасывает правило
 * целиком — оба случая откатываются в отказ, и промпт набора остаётся цел.
 */
function resolveAdaptation(
  agent: AgentConfig,
  payload: AdaptedPromptPayload
): { entry: AdaptedPromptEntry } | { reason: string } {
  const source = agent.systemPrompt;
  let text: string;
  let mode: AdaptedPromptEntry['mode'];

  if ('edits' in payload) {
    // Пустой список правок — согласованный no-op: промпт остаётся исходным.
    // Это не ошибка и не повод для дорогого повтора.
    if (payload.edits.length === 0) {
      return {
        entry: { systemPrompt: source, mode: 'patched', keptRatio: 1 },
      };
    }
    const applied = applyRevisionPatches(source, payload.edits);
    if (applied.aborted || applied.applied.length === 0) {
      return {
        reason: applied.failed.length
          ? `правка не сошлась с текстом промпта: ${applied.failed[0].reason}`
          : 'в ответе не было ни одной правки',
      };
    }
    text = applied.text.trim();
    mode = 'patched';
  } else {
    text = payload.systemPrompt.trim();
    mode = 'full';
  }

  if (!text) return { reason: 'пустой ответ' };

  const keptRatio = source.length > 0 ? text.length / source.length : 1;
  if (source.length > 0 && keptRatio < PROMPT_ADAPTER_MIN_RATIO) {
    return {
      reason: `ответ короче ${Math.round(PROMPT_ADAPTER_MIN_RATIO * 100)}% исходного (${Math.round(keptRatio * 100)}%)`,
    };
  }

  if (demandsSensoryQuota(text)) {
    return { reason: 'адаптация вернула квоту сенсорных деталей' };
  }
  if (losesSensoryPolicy(source, text)) {
    return { reason: 'адаптация убрала правило сенсорной детали' };
  }

  return { entry: { systemPrompt: text, mode, keptRatio } };
}

/**
 * Отбирает из ответа адаптера валидные промпты и отдельно — отказы с причиной.
 *
 * Отказ не глотается: причина уходит в диалог («Пропущено» + строка), а раннер
 * добирает таких агентов полным текстом. Молчаливая замена `console.warn` тут
 * не годится — отказ по длине иначе не отличить от «модель промолчала».
 */
export function adaptPrompts(
  agents: AgentConfig[],
  parsed: Record<string, AdaptedPromptPayload>
): AdaptationOutcome {
  const accepted: AdaptedPromptMap = {};
  const rejected: RejectedAdaptation[] = [];

  for (const a of agents) {
    const payload = parsed[a.id];
    if (!payload) continue;
    const outcome = resolveAdaptation(a, payload);
    if ('entry' in outcome) accepted[a.id] = outcome.entry;
    else rejected.push({ agentId: a.id, name: a.name, reason: outcome.reason });
  }

  return { accepted, rejected };
}

/** Принятые адаптации без причин отказов — для чат-канала и внешних вызовов. */
export function filterAdaptedPrompts(
  agents: AgentConfig[],
  parsed: Record<string, AdaptedPromptPayload>
): AdaptedPromptMap {
  return adaptPrompts(agents, parsed).accepted;
}

/**
 * Ориентировочная оценка объёма адаптации промптов под книгу — показывается в
 * диалоге до запуска, чтобы пользователь понимал порядок расхода.
 *
 * Единица одна — токены («12–40 тыс. токенов»), денег в приложении нет:
 * стоимость зависит от тарифа провайдера, и приложение её больше не считает.
 *
 * `runPromptAdapter` делает один пакетный вызов; при сбое — по одному агенту,
 * поэтому `calls` = 1 (пакет). Токены считаются по верхней границе (÷2.2 для
 * кириллицы — та же поправка, что в `llmClient.estimateTokens`).
 */
export function estimatePromptAdapterCost(agents: AgentConfig[]): {
  calls: number;
  approxInputTokens: number;
  approxOutputTokens: number;
} {
  if (agents.length === 0) return { calls: 0, approxInputTokens: 0, approxOutputTokens: 0 };

  // Вход: до PROMPT_ADAPTER_SOURCE_LIMIT символов на агента + контекст книги.
  // Выход: переписанные промпты сопоставимой длины.
  const sourceChars = agents.reduce(
    (sum, a) => sum + Math.min(a.systemPrompt.length, PROMPT_ADAPTER_SOURCE_LIMIT) + 300,
    0
  );
  return {
    calls: 1,
    approxInputTokens: Math.ceil((sourceChars + 4000) / 2.2),
    approxOutputTokens: Math.ceil(sourceChars / 2.2),
  };
}

/** Опции запуска: режим правок и канал приходят из диалога, а не из книги. */
export interface PromptAdapterOptions {
  /** Собирать промпт из правок по якорям вместо полного переписывания. */
  patchMode?: boolean;
}

/** Инструкция режима — часть user-промпта, system остаётся статичным (кэш). */
function buildModeInstruction(patchMode: boolean): string {
  if (patchMode) {
    return `[РЕЖИМ]\nСобираем промпт из правок. Для каждого агента верни "edits": список пар { "find", "replace" }. "find" — дословная цитата из поля current (не короче 12 символов, встречается в этом промпте ровно один раз), "replace" — новый текст на её месте. Всё, что не попало в правки, останется дословно — правь только то, что действительно требует книга.`;
  }
  return `[РЕЖИМ]\nВерни полный обновлённый systemPrompt каждого агента. Не сокращай правила: переписывай формулировки, а не выбрасывай требования.`;
}

/**
 * Собирает user-prompt адаптера для заданного набора агентов. Инструкция про
 * экранирование задаётся в коде (а не в редактируемом промпте), чтобы действовать
 * и для уже сохранённых пользовательских конфигов: без неё большой «кавычконасыщенный»
 * JSON легко ломается на сырых переносах строк.
 */
function buildAdapterPromptBody(
  book: Book,
  targets: AgentConfig[],
  styleInstruction: string,
  briefContext: string,
  patchMode: boolean
): string {
  const agentSummary = targets.map(a => ({
    id: a.id,
    name: a.name,
    role: a.role,
    responseFormat: a.responseFormat,
    current: a.systemPrompt.slice(0, PROMPT_ADAPTER_SOURCE_LIMIT),
  }));

  return `[КНИГА]\nНазвание: «${book.title}»\nЖанр: ${book.genre}\nСинопсис: ${book.synopsis || '—'}\n${styleInstruction ? `\n[ЛИТЕРАТУРНЫЙ СТИЛЬ]\n${styleInstruction}\n` : ''}${briefContext}\n\n[АГЕНТЫ ДЛЯ АДАПТАЦИИ]\n${JSON.stringify(agentSummary)}\n\n${buildModeInstruction(patchMode)}\n\nАдаптируй системные промпты всех перечисленных агентов под эту книгу. Верни JSON строго указанного формата.\n\nВАЖНО: значения внутри JSON — это JSON-строки. Экранируй внутри них переводы строк как \\n, а двойные кавычки как \\". Не добавляй markdown-обёртки и текст вне JSON.`;
}

/**
 * User-промпт адаптера для внешнего чата: та же стилевая и брифовая сборка, что
 * уходит в API (`runPromptAdapter`), поэтому каналы не расходятся в требованиях.
 *
 * Агенты со строгой JSON-схемой отбрасываются здесь же: их промпт переписывать
 * нельзя ни через API, ни вручную в чате.
 */
export function buildPromptAdapterUserPrompt(
  book: Book,
  agents: AgentConfig[],
  options: PromptAdapterOptions = {}
): string {
  return buildAdapterPromptBody(
    book,
    filterAdaptableAgents(agents),
    buildBookStyleBlock(book),
    buildCreativeBriefContext(book.creativeBrief, 'full'),
    options.patchMode !== false
  );
}

/** Текст отказа по агентам, которых раннер так и не смог адаптировать. */
function describeRejections(rejected: RejectedAdaptation[]): string {
  return rejected
    .map(item => `«${item.name}» — ${item.reason}`)
    .join('; ');
}

/**
 * Мета-агент: адаптирует системные промпты агентов под конкретную книгу.
 * Промпт берётся из конфига служебного агента `promptAdapter` (редактируется в UI).
 * Ответ валидируется Zod; усечённые (слишком короткие) промпты отбрасываются
 * через `adaptPrompts`, чтобы не затереть рабочий override у книги.
 *
 * Сначала пробуем один пакетный запрос (экономия токенов на happy-path). Если он
 * падает или вернул пустой результат (напр. JSON обрезан из-за размера), повторяем
 * последовательно по одному агенту — такие ответы малы и не режутся.
 *
 * В режиме правок (`patchMode`, по умолчанию) модель присылает только изменённые
 * места. Если якорь не сошёлся, эти агенты не выбрасываются: для них делается
 * один запрос полного текста — так промах цитаты не оставляет книгу без
 * адаптации и не даёт полуправки.
 */
export async function runPromptAdapter(
  book: Book,
  agents: AgentConfig[],
  options: PromptAdapterOptions = {}
): Promise<AdaptedPromptMap> {
  const patchMode = options.patchMode !== false;

  // Набор типа не переписывается: выход до чтения конфига и до любого вызова API,
  // чтобы запрет нельзя было «почти выполнить» частичным результатом.
  if (!canAdaptPrompts(book)) {
    reportError(new Error(PROMPT_ADAPTER_BLOCKED_REASON), 'promptAdapter.blocked', {
      silent: true,
      quiet: true,
    });
    return {};
  }

  // Агенты со строгой JSON-схемой выбывают до чтения конфига и до вызова API по
  // той же причине: их переписанный промпт сломал бы разбор ответа.
  const adaptable = filterAdaptableAgents(agents);
  if (adaptable.length === 0) return {};

  const agent = getEffectiveAgentConfig('promptAdapter', book);
  // Один стилевой шов: адаптер видит манеру, правила книги и гибкость так же,
  // как писатель и ревизор (своя сборка блока стиля теряла правила книги).
  const styleInstruction = buildBookStyleBlock(book);
  const briefContext = buildCreativeBriefContext(book.creativeBrief, 'full');

  const attempt = async (targets: AgentConfig[], withPatches: boolean): Promise<AdaptationOutcome> => {
    const userPrompt = buildAdapterPromptBody(
      book,
      targets,
      styleInstruction,
      briefContext,
      withPatches
    );
    const raw = await callWithFallback(
      resolveAgentSystemPrompt(agent, book),
      userPrompt,
      agent.temperature,
      true,
      agent.name,
      undefined,
      agent.maxTokens,
      undefined,
      book.id
    );
    const parsed = PromptAdapterResultSchema.parse(JSON.parse(cleanJsonString(raw)));
    return adaptPrompts(targets, parsed);
  };

  const merged: AdaptedPromptMap = {};
  const rejected: RejectedAdaptation[] = [];
  let pending: AgentConfig[] = adaptable;

  // 1. Пакетный вызов: правки по якорям — дешёвый и безопасный путь по умолчанию.
  try {
    const batch = await attempt(adaptable, patchMode);
    Object.assign(merged, batch.accepted);
    pending = batch.rejected.map(item => adaptable.find(a => a.id === item.agentId)).filter(
      (a): a is AgentConfig => Boolean(a)
    );
    rejected.push(...batch.rejected);

    // Промах якоря — не порча промпта: добираем этих агентов полным текстом.
    if (patchMode && pending.length > 0) {
      const full = await attempt(pending, false);
      Object.assign(merged, full.accepted);
      const retried = new Set(Object.keys(full.accepted));
      for (const item of full.rejected) {
        const index = rejected.findIndex(r => r.agentId === item.agentId);
        if (index >= 0) rejected[index] = item;
      }
      pending = pending.filter(a => !retried.has(a.id));
    }
  } catch (err: unknown) {
    if (isUserAbort(errorMessage(err, ''))) throw err;
    reportError(err, 'promptAdapter.batch', { silent: true });
  }

  // 2. Добор по одному агенту: такие ответы малы и не режутся по размеру.
  let lastError: unknown = null;
  for (const a of pending) {
    try {
      Object.assign(merged, (await attempt([a], false)).accepted);
      const index = rejected.findIndex(r => r.agentId === a.id);
      if (index >= 0) rejected.splice(index, 1);
    } catch (err: unknown) {
      if (isUserAbort(errorMessage(err, ''))) throw err;
      lastError = err;
    }
  }

  if (Object.keys(merged).length === 0 && lastError) {
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  if (rejected.length > 0) {
    reportError(
      new Error(`Адаптер промптов: не принято — ${describeRejections(rejected)}`),
      'promptAdapter.rejected',
      { silent: true, quiet: true }
    );
  }

  return merged;
}
