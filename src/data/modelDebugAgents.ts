import type { ProbeAgentId } from '../types/debugProbe';

/**
 * Реестр охвата режима отладки: данные, а не разметка.
 *
 * Почему данные: карточка настроек, чек-лист и нормализация сохранения читают
 * один список. Добавили служебного агента, чей результат пишется в книгу, — одна
 * строка здесь, и он появляется и в настройках, и в нормализации. Полноту
 * держит unit-тест (`utils/__tests__/modelDebug.test.ts`): агент, которого
 * отладка касается, не может остаться «невидимым» для автора.
 *
 * `blocking` — честный ответ на вопрос «встанет ли прогон»: финализатор нужен
 * прогону, поэтому он и без отладки ждёт паузы финала; остальные кладут пробу в
 * очередь и прогон продолжается.
 */
export interface ModelDebugAgentMeta {
  id: ProbeAgentId;
  label: string;
  /** Что именно ждёт решения — одна строка под именем агента. */
  when: string;
  /** Правда ли, что прогон ждёт решения этого агента. */
  blocking: boolean;
}

export const MODEL_DEBUG_AGENTS: ModelDebugAgentMeta[] = [
  {
    id: 'bibleCompactor',
    label: 'Сжатие Библии',
    when: 'Каждая сущность — отдельная проба: описание, инварианты и лор',
    blocking: false,
  },
  {
    id: 'workSummarizer',
    label: 'Саммари произведения',
    when: 'Тело сводки и заметки о стилистике — вместо записи в книгу',
    blocking: false,
  },
  {
    id: 'chapterMeta',
    label: 'Паспорт главы',
    when: 'Название, итог и идеи главы — глава остаётся с прежним итогом',
    blocking: false,
  },
  {
    id: 'finalizer',
    label: 'Финализатор',
    when: 'План завершения: прогон и так встаёт на паузе финала',
    blocking: true,
  },
  {
    id: 'entityExtractor',
    label: 'Хранитель мира',
    when: 'Дифф Библии: маркер свежести не двигается, пока не примените',
    blocking: false,
  },
];

/** Идентификаторы реестра — единственный источник допустимых значений. */
export const MODEL_DEBUG_AGENT_IDS: readonly ProbeAgentId[] = MODEL_DEBUG_AGENTS.map(
  agent => agent.id
);

/** Является ли значение известным агентом отладки. */
export function isProbeAgentId(value: unknown): value is ProbeAgentId {
  return typeof value === 'string' && MODEL_DEBUG_AGENT_IDS.includes(value as ProbeAgentId);
}

/** Метаданные агента: `undefined` — id вне реестра. */
export function modelDebugAgent(id: string): ModelDebugAgentMeta | undefined {
  return MODEL_DEBUG_AGENTS.find(agent => agent.id === id);
}
