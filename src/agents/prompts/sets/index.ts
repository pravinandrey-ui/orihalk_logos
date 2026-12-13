/**
 * Реестр наборов промптов.
 *
 * Набор — полноценный комплект конфигов агентов (не «дельта» поверх базового):
 * `getPromptSetDefaults(setId)` возвращает все агенты, где отличающиеся тексты и
 * температуры набора уже подставлены. Поэтому хранилище держит конфиги **по
 * наборам**, и правка одного набора буквально не меняет другой.
 *
 * Отличие набора объявляется одним местом — `PROMPT_SET_OVERRIDES`: у сборника
 * это тексты (`systemPrompt`), у жанровых наборов — тексты писателя, контролёра
 * канона и критика плюс их температуры. Никаких веток «если collection» в коде:
 * новый набор = строка в `types.ts`, версия в `version.ts`, запись здесь.
 *
 * Где живёт каждый текст — `docs/prompts/registry.md` (колонка «Файл»).
 */
import type { AgentConfig, AgentId } from '../../../types/agent';
import { getAllAgentDefaults } from '../defaults';
import { COLLECTION_PROMPTS } from './collection';
import { GENRE_SET_PROMPTS, GENRE_SET_TEMPERATURES } from './genres';
import {
  GENRE_SET_IDS,
  PROMPT_SET_GROUPS,
  PROMPT_SET_IDS,
  PROMPT_SET_LABELS,
  isGenrePromptSetId,
  normalizePromptSetId,
} from './types';
import type { GenrePromptSetId, PromptSetId } from './types';

export {
  GENRE_SET_IDS,
  PROMPT_SET_GROUPS,
  PROMPT_SET_IDS,
  PROMPT_SET_LABELS,
  isGenrePromptSetId,
  normalizePromptSetId,
};
export type { GenrePromptSetId, PromptSetId };
export { PROMPT_SET_VERSIONS } from './version';
export { COLLECTION_PROMPTS } from './collection';
export { GENRE_SET_PROMPTS, GENRE_SET_TEMPERATURES } from './genres';

/** Патч конфигурации агента внутри набора: только реально отличающиеся поля. */
type AgentConfigPatch = Partial<AgentConfig>;

/**
 * Отличия набора от базовых дефолтов.
 *
 * Порядок объявлений — порядок приоритета жанров: «Научная фантастика» подходит и
 * твёрдой НФ, и хроноопере, поэтому книга с таким жанром получает `hardSciFi`
 * (он объявлен первым), а хронооперу автор выбирает вручную.
 */
export const PROMPT_SET_OVERRIDES: Record<PromptSetId, Partial<Record<AgentId, AgentConfigPatch>>> =
  {
    base: {},
    collection: Object.fromEntries(
      Object.entries(COLLECTION_PROMPTS).map(([agentId, systemPrompt]) => [
        agentId,
        systemPrompt ? { systemPrompt } : {},
      ])
    ) as Partial<Record<AgentId, AgentConfigPatch>>,
    ...(Object.fromEntries(
      GENRE_SET_IDS.map(setId => {
        const texts = GENRE_SET_PROMPTS[setId];
        const temps = GENRE_SET_TEMPERATURES[setId];
        const patch: Partial<Record<AgentId, AgentConfigPatch>> = {};
        for (const agentId of ['writer', 'continuityChecker', 'critic'] as AgentId[]) {
          const systemPrompt = texts[agentId as keyof typeof texts];
          if (!systemPrompt) continue;
          const temperature = temps[agentId];
          patch[agentId] = temperature === undefined ? { systemPrompt } : { systemPrompt, temperature };
        }
        return [setId, patch];
      })
    ) as Record<GenrePromptSetId, Partial<Record<AgentId, AgentConfigPatch>>>),
  };

/** Дефолтные конфиги набора: базовые + отличия набора. */
export function getPromptSetDefaults(setId: unknown): Record<AgentId, AgentConfig> {
  const resolved = normalizePromptSetId(setId);
  const defaults = getAllAgentDefaults();
  const overrides = PROMPT_SET_OVERRIDES[resolved];
  if (!overrides || Object.keys(overrides).length === 0) return defaults;

  const result: Record<AgentId, AgentConfig> = { ...defaults };
  for (const [agentId, patch] of Object.entries(overrides)) {
    const base = result[agentId];
    if (base && patch) result[agentId] = { ...base, ...patch };
  }
  return result;
}

/** Отличается ли набор от базового у конкретного агента (текст или температура). */
export function promptSetHasOverride(setId: PromptSetId, agentId: AgentId): boolean {
  const overrides = PROMPT_SET_OVERRIDES[setId];
  return Boolean(overrides && overrides[agentId]);
}
