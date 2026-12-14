import { DEFAULT_GENERATION_CHANNEL, type BookGenerationConfig } from '../../types/book';

/**
 * Конфиг прогона по умолчанию: полный цикл, пять глав, пауза между главами.
 *
 * Живёт отдельным модулем: его читают и диалог непрерывной генерации, и рабочая
 * зона, а файл диалога обязан экспортировать только компоненты (Fast Refresh).
 */
export const DEFAULT_GENERATION_CONFIG: BookGenerationConfig = {
  steps: ['plan', 'text', 'critique', 'revision', 'world'],
  targetChapterCount: 5,
  pauseBetweenChapters: true,
  channel: DEFAULT_GENERATION_CHANNEL,
};
