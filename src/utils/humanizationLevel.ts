/**
 * Интенсивность гуманизации: «строго / сбалансированно / выкл».
 *
 * Уровень — не «сколько правил применить», а насколько строго проверять:
 *  - `off`      — общий анти-AI блок и правило критика не подключаются; жанровые
 *                 правки остаются (это качество жанра, а не режим); корректор
 *                 доступен по кнопке;
 *  - `balanced` — блок включён, корректор доступен по кнопке;
 *  - `strict`   — блок включён, критик обязан назвать структурный дефект, если он
 *                 есть, а выгрузка требует либо вычитки, либо явного подтверждения.
 *
 * Хранение: глобальный дефолт в настройках плюс переопределение на книгу.
 * Значение книги важнее настройки, настройка важнее встроенного дефолта.
 */
import type { Book } from '../types/book';
import { ANTI_AI_CRITIC_RULE, ANTI_AI_EXCEPTIONS, ANTI_AI_RULES } from '../agents/prompts/sets/shared/rules';
import { useSettingsStore } from '../stores/useSettingsStore';

export type HumanizationLevel = 'strict' | 'balanced' | 'off';

export const HUMANIZATION_LEVELS: HumanizationLevel[] = ['strict', 'balanced', 'off'];

export const HUMANIZATION_LEVEL_LABELS: Record<HumanizationLevel, string> = {
  strict: 'Строго',
  balanced: 'Сбалансированно',
  off: 'Выкл',
};

export const HUMANIZATION_LEVEL_HINTS: Record<HumanizationLevel, string> = {
  strict:
    'Анти-AI правила включены, критик обязан назвать структурный дефект. Выгрузка — после корректора или явного подтверждения.',
  balanced:
    'Анти-AI правила включены, корректор доступен по кнопке. Обычный режим.',
  off:
    'Общий анти-AI блок и правило критика отключены. Жанровые правила остаются; корректор доступен по кнопке.',
};

/** Терпимое чтение: неизвестное значение — «сбалансированно». */
export function normalizeHumanizationLevel(value: unknown): HumanizationLevel {
  return value === 'strict' || value === 'off' ? value : 'balanced';
}

/** Уровень для книги: переопределение книги → настройка → «сбалансированно». */
export function resolveHumanizationLevel(book?: Book | null): HumanizationLevel {
  if (book?.humanizationLevel) return normalizeHumanizationLevel(book.humanizationLevel);
  try {
    return normalizeHumanizationLevel(useSettingsStore.getState().humanizationLevel);
  } catch {
    return 'balanced';
  }
}

/** Включён ли общий анти-AI блок для этого уровня. */
export function antiAiEnabled(level: HumanizationLevel): boolean {
  return level !== 'off';
}

/**
 * Снимает общие анти-AI операторы, когда уровень «выкл».
 *
 * Строки удаляются по точному тексту наших же констант: они статичны и живут в
 * одном месте, поэтому подстрочная замена детерминирована. Это единственный шов,
 * где уровень вмешивается в промпт, — сами тексты наборов остаются неизменными.
 */
export function applyHumanizationLevel(prompt: string, level: HumanizationLevel): string {
  if (!prompt || antiAiEnabled(level)) return prompt;
  return prompt
    .split(ANTI_AI_RULES)
    .join('')
    .split(ANTI_AI_EXCEPTIONS)
    .join('')
    .split(ANTI_AI_CRITIC_RULE)
    .join('')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n');
}

/** Корректор обязателен перед выгрузкой (только «строго»). */
export function requiresProofreading(level: HumanizationLevel): boolean {
  return level === 'strict';
}

/** Критик обязан назвать структурный дефект, если он есть (только «строго»). */
export function strictCriticRequired(level: HumanizationLevel): boolean {
  return level === 'strict';
}
