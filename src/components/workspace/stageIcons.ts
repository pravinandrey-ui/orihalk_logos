import type { LucideIcon } from 'lucide-react';
import type { PipelineStageIcon } from '../../types/pipeline';
import {
  AI_ADAPT,
  CRITIQUE,
  NOTES,
  PLAN,
  PROSE,
  STRICT_SCHEMA,
  WORLD,
} from '../icons/semantics';

/**
 * Иконка Lucide по имени этапа пайплайна (для чипсов и конструктора).
 *
 * Отдельный модуль: имя иконки нужно и чипсам пайплайна, и диалогу
 * непрерывной генерации, и `usePipelineView`, а файл с компонентом не должен
 * экспортировать ничего, кроме компонентов (Fast Refresh).
 *
 * Значения берутся из реестра смыслов (`icons/semantics`), а не из
 * `lucide-react` по месту: так один глиф не означает двух разных вещей.
 */
export function iconForStage(icon: PipelineStageIcon): LucideIcon {
  switch (icon) {
    case 'plan':
      return PLAN;
    case 'pen':
      return PROSE;
    case 'globe':
      return WORLD;
    case 'star':
      return CRITIQUE;
    case 'wand':
      return AI_ADAPT;
    case 'shield':
      return STRICT_SCHEMA;
    case 'message':
      // Этап «заметки» — отдельный глиф: `MessagesSquare` владеет только внешний чат.
      return NOTES;
    default:
      return PLAN;
  }
}
