import { ChatMessage } from '../types/api';

/**
 * Переиспользование контекста и кэш префикса.
 *
 * Провайдеры (кроме Anthropic с явным cache_control) не имеют настоящих сессий,
 * поэтому выигрыш даёт: (1) байт-идентичный стабильный префикс (Библия + синопсис)
 * и (2) переиспользование истории сообщений между вызовами одного прогона.
 *
 * Поток диалога привязан к паре «книга + глава» и сбрасывается при смене пары
 * или при ручном запуске агента.
 */
interface Turn {
  user: string;
  assistant: string;
}

const MAX_TURNS = 3;

/**
 * Бюджет истории в символах (~8K токенов при грубой оценке 4 символа на токен).
 * Ограничения только по числу ходов мало: три хода с длинными промптами и
 * ответами утраивали контекст и стоимость вызова.
 */
const HISTORY_CHAR_BUDGET = 32_000;

/** Грубая оценка токенов: та же пропорция, что в `estimateTokens`. */
function approxTokens(text: string): number {
  return Math.ceil((text || '').length / 4);
}

/** Оставляет самые свежие ходы, пока они помещаются в бюджет. */
function trimToBudget(turns: Turn[], budgetTokens = HISTORY_CHAR_BUDGET / 4): Turn[] {
  const kept: Turn[] = [];
  let used = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    const cost = approxTokens(turn.user) + approxTokens(turn.assistant);
    if (used + cost > budgetTokens && kept.length > 0) break;
    kept.unshift(turn);
    used += cost;
  }
  return kept;
}

const threads = new Map<string, Turn[]>();
let activeSessionKey: string | null = null;
/**
 * Стабильный префикс **задания** (лиды агента: ориентиры, стиль, аудитория).
 *
 * Единственный префикс, который здесь хранится: это то, что реально кэшируется
 * провайдером как общее начало запроса, и именно он уходит в Anthropic вторым
 * cache breakpoint. Второй («префикс контекста Библии») читали только тесты —
 * он дублировал эту роль и удалён.
 */
let currentStablePromptPrefix: string | null = null;
/** Глубина подавления: оценки стоимости собирают промпт, но не ведут сессию. */
let suppressed = 0;

/**
 * Выполняет сборку промпта «вхолостую»: контекст читается, но активная сессия и
 * стабильный префикс не трогаются. Нужно оценке стоимости (`estimateStageCost`),
 * которая вызывается на рендере: иначе она сбрасывала бы тред реального прогона.
 */
export function withoutSessionRegistration<T>(fn: () => T): T {
  suppressed += 1;
  try {
    return fn();
  } finally {
    suppressed -= 1;
  }
}

/**
 * Регистрирует использование контекста: задаёт активную сессию по паре
 * «книга + глава». Вызывается из contextBuilder при каждом построении контекста.
 */
export function registerContextUsage(bookId: string, chapterNumber: number): void {
  if (suppressed > 0) return;
  const key = `${bookId}:${chapterNumber}`;
  if (activeSessionKey !== key) {
    threads.clear();
    activeSessionKey = key;
    // Смена пары «книга + глава» обесценивает и префикс задания: он посчитан
    // для другой главы, и второй cache breakpoint обещал бы кэш, которого нет.
    currentStablePromptPrefix = null;
  }
}

/**
 * Регистрирует стабильный префикс задания (лиды агента).
 *
 * Префикс хранится рядом с сессией, а не в книге: это производное от промпта и
 * настроек, а не данные автора. Пустая строка означает «стабильного начала
 * нет» — например, у агента, который получает только контекст и текст главы.
 */
export function registerStablePromptPrefix(prefix: string): void {
  if (suppressed > 0) return;
  currentStablePromptPrefix = (prefix || '').trim() ? prefix : null;
}

/** Стабильный префикс задания: то, что провайдер может обслужить из кэша. */
export function getStablePromptPrefix(): string | null {
  return currentStablePromptPrefix;
}

/** Принудительный сброс треда — используется при ручном запуске агента. */
export function resetContextSession(): void {
  threads.clear();
  activeSessionKey = null;
  currentStablePromptPrefix = null;
}

/** История сообщений для одного агента (по его системному промпту). */
export function buildReusedMessages(systemPrompt: string): ChatMessage[] {
  const turns = threads.get(systemPrompt) || [];
  const messages: ChatMessage[] = [];
  // Бюджет применяется и на чтении: лимит на запись мог измениться, а старые
  // треды живут до сброса сессии.
  for (const turn of trimToBudget(turns)) {
    messages.push({ role: 'user', content: turn.user });
    messages.push({ role: 'assistant', content: turn.assistant });
  }
  return messages;
}

/** Запоминает завершённый обмен для переиспользования в следующих вызовах. */
export function recordTurn(systemPrompt: string, user: string, assistant: string): void {
  const turns = threads.get(systemPrompt) || [];
  turns.push({ user, assistant: assistant.slice(0, 4000) });
  threads.set(systemPrompt, trimToBudget(turns.slice(-MAX_TURNS)));
}
