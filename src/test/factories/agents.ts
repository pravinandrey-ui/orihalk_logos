import type { AgentConfig } from '../../types/agent';
import { nextId } from './ids';

export function makeAgentConfig(overrides: Partial<AgentConfig> = {}): AgentConfig {
  return {
    id: nextId('agent'),
    name: 'Тестовый агент',
    role: 'Писатель',
    description: 'Агент для проверки запуска этапа.',
    responseFormat: 'text',
    systemPrompt: 'Ты — писатель. Пиши прозу.',
    temperature: 0.7,
    inputMode: 'context-chapter',
    ...overrides,
  };
}
