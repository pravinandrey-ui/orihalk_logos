import { create } from 'zustand';
import { AgentConfig, AgentId, AgentInputMode, isResettableAgentId } from '../types/agent';
import {
  PROMPT_SET_VERSIONS,
  getPromptSetDefaults,
  normalizePromptSetId,
  type PromptSetId,
} from '../agents/prompts/sets';
import { asRecord, asString, errorMessage } from '../utils/jsonValue';
import {
  AgentConfigsBySet,
  loadAgentSets,
  persistAgentSets,
} from './agentConfigPersistence';

function generateAgentId(): string {
  return `custom_${Math.random().toString(36).substring(2, 8)}${Date.now().toString(36)}`;
}

/**
 * Стор агентов с наборами промптов.
 *
 * Все чтения идут через `configsBySet` — переименование поля из `configs` даёт
 * ошибку компиляции вместо тихого дефолта, если где-то осталось старое чтение.
 * Набор выбирает тип книги (`resolvePromptSetId`), а в «Агентах» — переключатель.
 */
interface AgentState {
  /** Все агенты по наборам промптов: у каждого набора свой полный комплект. */
  configsBySet: AgentConfigsBySet;
  /** Для каждого набора: сохранённые промпты старше текущих дефолтов набора. */
  defaultsOutdatedBySet: Record<PromptSetId, boolean>;
  /** Версия дефолтов, с которой сохранён набор. */
  versions: Record<PromptSetId, number>;
  /**
   * Конфиг агента набора. `undefined` — своего агента в этом наборе нет:
   * тип честный, иначе вызывающий код получал обещание агента и падал позже.
   */
  getConfig: (id: AgentId, setId?: PromptSetId) => AgentConfig | undefined;
  getConfigs: (setId?: PromptSetId) => Record<AgentId, AgentConfig>;
  updateAgentPrompt: (id: AgentId, systemPrompt: string, setId?: PromptSetId) => void;
  updateAgentConfig: (id: AgentId, partial: Partial<AgentConfig>, setId?: PromptSetId) => void;
  /** Создать своего агента в наборе. Возвращает его id. */
  addCustomAgent: (
    config: Omit<AgentConfig, 'id' | 'builtIn'>,
    setId?: PromptSetId
  ) => AgentId;
  /** Удалить своего агента набора (встроенные и служебные удалить нельзя). */
  removeCustomAgent: (id: AgentId, setId?: PromptSetId) => void;
  /** Сбросить встроенного/служебного агента к дефолту набора. */
  resetAgent: (id: AgentId, setId?: PromptSetId) => void;
  /** Сбросить набор целиком (другой набор не трогается). */
  resetAllAgents: (setId?: PromptSetId) => void;
  /** Применить новые дефолты набора и пометить версию как актуальную. */
  applyNewDefaults: (setId?: PromptSetId) => void;
  /** Оставить пользовательские промпты набора, но убрать баннер обновления. */
  dismissDefaultsUpdate: (setId?: PromptSetId) => void;
  /**
   * Скопировать правки одного набора в другой.
   *
   * Нужно там, где книга переехала на жанровый набор, а свои правки автор делал
   * в базовом: вместо ручного переписывания промптов достаточно одной кнопки.
   * Переносятся только отличия от дефолтов источника — чужие тексты не
   * затираются.
   */
  copySetEdits: (fromSetId: PromptSetId, toSetId: PromptSetId) => void;
  exportConfigsToJson: (setId?: PromptSetId) => string;
  importConfigsFromJson: (
    jsonStr: string,
    setId?: PromptSetId
  ) => { success: boolean; error?: string };
}

const initial = loadAgentSets();

// Разовая запись после снятия лимитов, синхронизации промпта Outliner и
// миграции схемы, чтобы нормализация не повторялась при следующем запуске.
if (!initial.limitsNormalized || !initial.outlinerPromptSynced || initial.schemaMigrated) {
  persistAgentSets(initial.configsBySet, initial.versions, {
    keepSyncedOutliner: !initial.outlinerPromptSynced,
  });
}

export const useAgentStore = create<AgentState>((set, get) => {
  /** Общая запись изменений одного набора: одна точка сохранения. */
  const commit = (setId: PromptSetId, configs: Record<AgentId, AgentConfig>, version?: number) => {
    const versions = version !== undefined ? { ...get().versions, [setId]: version } : get().versions;
    const configsBySet = { ...get().configsBySet, [setId]: configs };
    persistAgentSets(configsBySet, versions);
    set({ configsBySet, versions });
  };

  return {
    configsBySet: initial.configsBySet,
    defaultsOutdatedBySet: initial.defaultsOutdatedBySet,
    versions: initial.versions,

    // Набор — тотальная запись по id встроенных и служебных агентов. Своего
    // агента из другого набора здесь нет, поэтому тип честно допускает
    // undefined: каст `as AgentConfig` обещал агента, которого нет.
    getConfig: (id, setId) => get().configsBySet[normalizePromptSetId(setId)][id],

    getConfigs: setId => get().configsBySet[normalizePromptSetId(setId)],

    updateAgentPrompt: (id, systemPrompt, setId) => {
      const resolved = normalizePromptSetId(setId);
      const configs = get().configsBySet[resolved];
      const existing = configs[id];
      if (!existing) return;
      commit(resolved, { ...configs, [id]: { ...existing, systemPrompt } });
    },

    updateAgentConfig: (id, partial, setId) => {
      const resolved = normalizePromptSetId(setId);
      const configs = get().configsBySet[resolved];
      const existing = configs[id];
      if (!existing) return;
      commit(resolved, { ...configs, [id]: { ...existing, ...partial } });
    },

    addCustomAgent: (config, setId) => {
      const resolved = normalizePromptSetId(setId);
      const id = generateAgentId();
      const agent: AgentConfig = { ...config, id, builtIn: false };
      commit(resolved, { ...get().configsBySet[resolved], [id]: agent });
      return id;
    },

    removeCustomAgent: (id, setId) => {
      if (isResettableAgentId(id)) return;
      const resolved = normalizePromptSetId(setId);
      const configs = get().configsBySet[resolved];
      if (!configs[id]) return;
      const next = { ...configs };
      delete next[id];
      commit(resolved, next);
    },

    resetAgent: (id, setId) => {
      if (!isResettableAgentId(id)) return;
      const resolved = normalizePromptSetId(setId);
      const fallback = getPromptSetDefaults(resolved)[id];
      if (!fallback) return;
      commit(resolved, { ...get().configsBySet[resolved], [id]: { ...fallback } });
    },

    resetAllAgents: setId => {
      const resolved = normalizePromptSetId(setId);
      commit(resolved, getPromptSetDefaults(resolved), PROMPT_SET_VERSIONS[resolved]);
      set(state => ({
        defaultsOutdatedBySet: { ...state.defaultsOutdatedBySet, [resolved]: false },
      }));
    },

    applyNewDefaults: setId => {
      const resolved = normalizePromptSetId(setId);
      const defaults = getPromptSetDefaults(resolved);
      // Новые дефолты для встроенных/служебных, свои агенты набора сохраняем.
      const next: Record<AgentId, AgentConfig> = { ...defaults };
      for (const [id, cfg] of Object.entries(get().configsBySet[resolved])) {
        if (!isResettableAgentId(id)) next[id] = cfg;
      }
      commit(resolved, next, PROMPT_SET_VERSIONS[resolved]);
      set(state => ({
        defaultsOutdatedBySet: { ...state.defaultsOutdatedBySet, [resolved]: false },
      }));
    },

    dismissDefaultsUpdate: setId => {
      const resolved = normalizePromptSetId(setId);
      commit(resolved, get().configsBySet[resolved], PROMPT_SET_VERSIONS[resolved]);
      set(state => ({
        defaultsOutdatedBySet: { ...state.defaultsOutdatedBySet, [resolved]: false },
      }));
    },

    copySetEdits: (fromSetId, toSetId) => {
      const from = normalizePromptSetId(fromSetId);
      const to = normalizePromptSetId(toSetId);
      if (from === to) return;
      const source = get().configsBySet[from];
      const sourceDefaults = getPromptSetDefaults(from);
      const target = get().configsBySet[to];
      const next = { ...target };
      for (const [id, config] of Object.entries(source)) {
        if (!target[id] || !isResettableAgentId(id)) continue;
        const fallback = sourceDefaults[id];
        if (!fallback) continue;
        const patch: Partial<AgentConfig> = {};
        for (const [field, value] of Object.entries(config)) {
          if (field === 'id' || field === 'builtIn' || field === 'meta') continue;
          if (value !== (fallback as unknown as Record<string, unknown>)[field]) {
            (patch as Record<string, unknown>)[field] = value;
          }
        }
        if (Object.keys(patch).length > 0) next[id] = { ...target[id], ...patch };
      }
      commit(to, next);
    },

    exportConfigsToJson: setId =>
      JSON.stringify(get().configsBySet[normalizePromptSetId(setId)], null, 2),

    importConfigsFromJson: (jsonStr, setId) => {
      const resolved = normalizePromptSetId(setId);
      try {
        const parsed = asRecord(JSON.parse(jsonStr));
        if (!parsed) return { success: false, error: 'Неверный формат JSON' };
        const updated = { ...get().configsBySet[resolved] };
        for (const key of Object.keys(parsed)) {
          if (key === '__meta' || key === 'sets') continue;
          const cfg = asRecord(parsed[key]);
          const systemPrompt = asString(cfg?.systemPrompt);
          if (!cfg || !systemPrompt) continue;
          const temperature = typeof cfg.temperature === 'number' ? cfg.temperature : undefined;
          const maxTokens = typeof cfg.maxTokens === 'number' ? cfg.maxTokens : undefined;
          if (updated[key]) {
            updated[key] = {
              ...updated[key],
              systemPrompt,
              temperature: temperature ?? updated[key].temperature,
              maxTokens: maxTokens ?? updated[key].maxTokens,
            };
          } else {
            updated[key] = {
              id: key,
              name: asString(cfg.name) || key,
              role: asString(cfg.role) || 'Свой агент',
              description: asString(cfg.description),
              responseFormat: cfg.responseFormat === 'json' ? 'json' : 'text',
              systemPrompt,
              temperature: temperature ?? 0.7,
              maxTokens,
              builtIn: false,
              inputMode: (asString(cfg.inputMode) || 'context') as AgentInputMode,
            };
          }
        }
        commit(resolved, updated);
        return { success: true };
      } catch (e: unknown) {
        return { success: false, error: errorMessage(e, 'Ошибка парсинга JSON') };
      }
    },
  };
});
