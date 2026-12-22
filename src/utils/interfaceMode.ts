/**
 * Сложность интерфейса и видимость ИИ — один словарь на всё приложение.
 *
 * «Лёгкий» — только авторское письмо и ручные инструменты; «Стандартный» —
 * авторское плюс ИИ-разделы, когда ИИ реально подключён; «Расширенный» —
 * дополнительно технические разделы и экспертные настройки.
 */
import { getString, setString } from './localStore';
import { STORAGE_KEYS } from './storageKeys';

export type InterfaceComplexity = 'light' | 'standard' | 'extended';

export const INTERFACE_COMPLEXITY_STORAGE_KEY = STORAGE_KEYS.interfaceComplexity;

export const INTERFACE_COMPLEXITIES: Array<{
  id: InterfaceComplexity;
  label: string;
  hint: string;
}> = [
  {
    id: 'light',
    label: 'Лёгкий',
    hint: 'Только письмо и ручные инструменты — без ИИ и лишних настроек',
  },
  {
    id: 'standard',
    label: 'Стандартный',
    hint: 'Всё для автора; ИИ-разделы появляются, когда ИИ подключён',
  },
  {
    id: 'extended',
    label: 'Расширенный',
    hint: 'Дополнительные разделы, промпты, модели и тонкие настройки',
  },
];

export const DEFAULT_INTERFACE_COMPLEXITY: InterfaceComplexity = 'standard';

export function isInterfaceComplexity(value: unknown): value is InterfaceComplexity {
  return value === 'light' || value === 'standard' || value === 'extended';
}

export function readInterfaceComplexity(): InterfaceComplexity {
  const raw = getString(INTERFACE_COMPLEXITY_STORAGE_KEY);
  return isInterfaceComplexity(raw) ? raw : DEFAULT_INTERFACE_COMPLEXITY;
}

export function writeInterfaceComplexity(value: InterfaceComplexity): void {
  setString(INTERFACE_COMPLEXITY_STORAGE_KEY, value);
}

export interface InterfaceVisibility {
  complexity: InterfaceComplexity;
  /** Можно открыть настройки подключения ИИ (Стандартный/Расширенный). */
  allowAiConfig: boolean;
  /** Показывать ИИ-разделы и действия в рабочей зоне, «Мире» и «Разборе». */
  showAi: boolean;
  /** Показывать экспертные разделы и технические подробности. */
  showExpert: boolean;
  /** Показывать диагностику/предупреждения в рабочем интерфейсе. */
  showDiagnostics: boolean;
}

export interface InterfaceVisibilityInput {
  complexity: InterfaceComplexity;
  /** Настроен ли ключ хотя бы одного текстового провайдера. */
  hasAnyKey: boolean;
  /** У открытой книги включены ИИ-этапы помимо ручного «Мира». */
  bookUsesAi: boolean;
}

export function resolveInterfaceVisibility({
  complexity,
  hasAnyKey,
  bookUsesAi,
}: InterfaceVisibilityInput): InterfaceVisibility {
  const allowAiConfig = complexity !== 'light';
  const showAi = allowAiConfig && (hasAnyKey || bookUsesAi);
  const showExpert = complexity === 'extended';
  return {
    complexity,
    allowAiConfig,
    showAi,
    showExpert,
    showDiagnostics: allowAiConfig,
  };
}


/**
 * Предупреждения для интерфейса: без ИИ они не формируются вовсе, а с ИИ
 * скрываются догадки при недостатке данных (`low-data` и «нет оценки анализа»).
 */
export function filterIssuesForInterface<
  T extends { certainty?: string; code?: string },
>(issues: T[], showAi: boolean): T[] {
  if (!showAi) return [];
  return issues.filter(
    issue => issue.certainty !== 'low-data' && issue.code !== 'analysis-missing'
  );
}
