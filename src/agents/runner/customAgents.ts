/** Свои (пользовательские) агенты по конфигу. */

import { AgentConfig, AgentInputMode } from '../../types/agent';
import { Book } from '../../types/book';
import { cleanGeneratedProse } from '../../utils/proseCleaner';
import { getRelevantContext } from '../../utils/contextBuilder';
import { ideasBlockFor } from '../../utils/chapterIdeas';
import { customInputBlocks } from './stageContracts';

import { callWithFallback, cleanJsonString } from './call';
import { resolveAgentSystemPrompt } from './config';
import { agentCallRoute, type CallRoute } from '../../utils/stageModelRouting';
import type { TokenHandler } from './context';

/* ------------------------------------------------------------------ */
/* Свои агенты и обобщённые этапы пайплайна                            */
/* ------------------------------------------------------------------ */

export interface CustomAgentRunOptions {
  context?: string;
  chapterContent?: string;
  plan?: string;
  task?: string;
  onToken?: TokenHandler;
  /**
   * Готовый user-промпт. Пайплайн передаёт его из `buildStageUserPrompt`, чтобы
   * API-путь и внешний чат не собирали свои версии одного и того же текста.
   */
  userPrompt?: string;
  /**
   * Маршрут модели этапа. Не задан — маршрут «по агенту»: `agentCallRoute`.
   * Без него свой агент этапа молча шёл на модель агента, а провенанс показывал
   * модель этапа — вызов и телеметрия расходились.
   */
  route?: CallRoute | null;
}

/** Режим входа по умолчанию: старые конфиги поля не имеют. */
export function customAgentInputMode(config: AgentConfig): AgentInputMode {
  return config.inputMode || 'context';
}

/** Задача своего агента: явная подсказка важнее `customTaskHint`, затем дефолт. */
function resolveCustomTask(config: AgentConfig, task?: string): string {
  return (task || config.customTaskHint || 'Выполни свою задачу согласно описанию роли.').trim();
}

/**
 * Единственный сборщик user-промпта своего агента. Используется и API-путём
 * (`runCustomAgent`), и внешним чатом (`buildStageUserPrompt`), поэтому режимы
 * входа не могут разойтись между каналами.
 */
export function buildCustomAgentUserPrompt(
  config: AgentConfig,
  opts: { context?: string; chapterContent?: string; plan?: string; task?: string }
): string {
  const parts: string[] = [];
  if (opts.context) parts.push(opts.context);
  if (opts.plan) parts.push(`---\n[ПЛАН ГЛАВЫ]\n${opts.plan}`);
  if (opts.chapterContent) parts.push(`---\n[ТЕКСТ ГЛАВЫ]\n${opts.chapterContent}`);
  parts.push(`---\n[ЗАДАЧА]\n${resolveCustomTask(config, opts.task)}`);
  return parts.join('\n\n');
}

/**
 * Готовит опции входа своего агента под его `inputMode`: одна точка правды,
 * чтобы ручной запуск, пайплайн и внешний чат подавали одинаковый набор блоков.
 *
 * Набор блоков объявляет `customInputBlocks` (`stageContracts`), а не эта
 * функция: иначе режим «Контекст + текст главы» в одном из каналов подавал
 * пустоту, пока в другом работал.
 */
export function customAgentInputs(
  book: Book,
  config: AgentConfig,
  chapterNumber: number,
  chapter: { content?: string; plan?: string } | undefined
): Pick<CustomAgentRunOptions, 'context' | 'chapterContent' | 'plan'> {
  const blocks = customInputBlocks(customAgentInputMode(config));
  return {
    context: blocks.includes('context') ? getRelevantContext(book, chapterNumber) : undefined,
    chapterContent: blocks.includes('chapter') ? chapter?.content || '' : undefined,
    // Свой агент на плане получает идеи тем же блоком, что и встроенный
    // планировщик: иначе выбор пользователя терялся бы у не-встроенного этапа.
    plan: blocks.includes('plan')
      ? [chapter?.plan || '', ideasBlockFor(book, chapterNumber)].filter(Boolean).join('\n\n')
      : undefined,
  };
}

/** Прогон произвольного (своего) агента по его конфигу. */
export async function runCustomAgent(
  book: Book,
  config: AgentConfig,
  opts: CustomAgentRunOptions
): Promise<string> {
  const jsonMode = config.responseFormat === 'json';
  const userPrompt =
    opts.userPrompt ??
    buildCustomAgentUserPrompt(config, {
      context: opts.context,
      chapterContent: opts.chapterContent,
      plan: opts.plan,
      task: opts.task,
    });

  // JSON не выводим в живой буфер: стрим нужен только для индикатора прогресса.
  const onToken: TokenHandler | undefined = jsonMode ? () => {} : opts.onToken;

  const raw = await callWithFallback(
    resolveAgentSystemPrompt(config, book),
    userPrompt,
    config.temperature,
    jsonMode,
    config.name,
    onToken,
    config.maxTokens,
    opts.route ?? agentCallRoute(config.id, book),
    book.id,
    // Свой агент — одиночный ответ, а не диалог: история прошлых вызовов
    // подмешивала бы к заданию предыдущие тексты глав.
    { reuseContext: false }
  );
  return jsonMode ? cleanJsonString(raw) : cleanGeneratedProse(raw);
}

export function fallbackAgentConfig(id: string): AgentConfig {
  return {
    id,
    name: id,
    role: 'Свой агент',
    description: '',
    responseFormat: 'text',
    systemPrompt: 'Ты — полезный литературный ассистент.',
    temperature: 0.7,
    builtIn: false,
    inputMode: 'context',
  };
}
