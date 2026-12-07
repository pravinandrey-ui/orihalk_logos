import { AgentConfig, AgentInputMode, BuiltInAgentId } from '../../../types/agent';
import { outlinerAgent } from './outliner';
import { writerAgent } from './writer';
import { editorAgent } from './editor';
import { entityExtractorAgent } from './entityExtractor';
import { continuityCheckerAgent } from './continuityChecker';
import { betaReaderAgent } from './betaReader';
import { criticAgent } from './critic';
import { reviserAgent } from './reviser';

/**
 * Единый стандарт для всех 8 агентов:
 *   Роль → Задача → Входные данные → Жёсткие правила → Формат вывода → Объём.
 *
 * JSON-агенты: точные ключи схемы, диапазоны, enum, «пустые массивы если нечего»,
 * запрет прозы и markdown-фенсов.
 * Текстовые агенты: «начинай сразу с текста», запрет мета-комментариев/фенсов,
 * правило объёма в отдельном разделе [ОБЪЁМ] — но без цифр: сами цифры приезжают
 * в задании блоком «ЦЕЛЕВЫЕ ОРИЕНТИРЫ» (system статичен ради кэша).
 *
 * Писанье и правка текста держат ещё три общих требования:
 *  - сенсорная деталь работает на смысл, а не квота: «не меньше двух ощущений
 *    на сцену» — дефект промпта, детектор живёт в `utils/sensoryPolicy.ts`;
 *  - реальное время: сцена идёт шаг за шагом, а не ретроспективным пересказом;
 *  - анти-утечка: образец задаёт приём, новых фактов вне паспорта не придумывают.
 *
 * `Record<BuiltInAgentId, …>` — страж полноты: забытый агент не собирается.
 */
export const DEFAULT_AGENT_CONFIGS: Record<BuiltInAgentId, AgentConfig> = {
  outliner: outlinerAgent,
  writer: writerAgent,
  editor: editorAgent,
  entityExtractor: entityExtractorAgent,
  continuityChecker: continuityCheckerAgent,
  betaReader: betaReaderAgent,
  critic: criticAgent,
  reviser: reviserAgent,
};

/** Что подаётся на вход каждому встроенному агенту по умолчанию. */
export const DEFAULT_AGENT_INPUT_MODES: Record<BuiltInAgentId, AgentInputMode> = {
  outliner: 'context',
  writer: 'plan',
  editor: 'chapter-content',
  entityExtractor: 'chapter-content',
  continuityChecker: 'chapter-content',
  betaReader: 'chapter-content',
  critic: 'chapter-content',
  reviser: 'chapter-content',
};
