import type { PromptTarget } from '../../types/promptWorkshop';

/** Ключ черновика по цели: переключение цели не теряет несохранённую правку. */
export function promptTargetKey(target: PromptTarget): string {
  if (target.kind === 'chat') return `chat:${target.chatId}`;
  if (target.kind === 'agent') return `agent:${target.agentId}`;
  return 'global';
}
