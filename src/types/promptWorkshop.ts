/**
 * Контракт deep-link в «Промпт-мастерскую».
 *
 * Мастерскую открывают из разных мест (мастер импорта Библиотеки, диалог внешнего
 * этапа, пайплайны), и каждому нужна своя под-вкладка и своя цель шаблона обёртки.
 * Запрос передаётся командой шины (`open-agent-tab.workshop`) и доезжает до
 * `ExternalPromptsPanel` пропсом `request`.
 */

/** Под-вкладки «Промпт-мастерской» (порядок совпадает с UI). */
export type WorkshopTab = 'wrapper' | 'brief' | 'style' | 'authors' | 'genre' | 'sandbox' | 'how';

/**
 * Цель шаблона обёртки: глобальный, конкретный чат или переопределение под агента.
 * Порядок разрешения шаблона — per-agent → per-chat → global → default.
 */
export type PromptTarget =
  | { kind: 'global' }
  | { kind: 'chat'; chatId: string }
  | { kind: 'agent'; agentId: string };

export interface PromptWorkshopRequest {
  tab: WorkshopTab;
  /** Предвыбранная цель шаблона (только для под-вкладки «Обёртка этапа»). */
  target?: PromptTarget;
}
