/**
 * Чтение конфигов агентов для интерфейса: набор выбирается типом книги.
 *
 * Единственный способ получить конфиги в компонентах: `useAgentStore.configsBySet`
 * — это хранилище по наборам, и «просто взять все конфиги» без выбора набора
 * означало бы тихо показать чужой промпт. Набор всегда выбирает книга
 * (`resolvePromptSetId`), второго входа «по переключателю» больше нет.
 */
import { useMemo } from 'react';
import type { Book } from '../types/book';
import type { AgentConfig, AgentId } from '../types/agent';
import { resolvePromptSetId } from '../data/workTypes';
import { useAgentStore } from './useAgentStore';

/** Конфиги набора, к которому относится книга (или базового, если книги нет). */
export function useAgentConfigs(book?: Book | null): Record<AgentId, AgentConfig> {
  const configsBySet = useAgentStore(state => state.configsBySet);
  const setId = book ? resolvePromptSetId(book) : 'base';
  return configsBySet[setId];
}

/** Один агент набора книги (подписка на изменение именно его набора). */
export function useAgentConfig(
  agentId: AgentId,
  book?: Book | null
): AgentConfig | undefined {
  const configs = useAgentConfigs(book);
  return useMemo(() => configs[agentId], [configs, agentId]);
}
