import type { LucideIcon } from 'lucide-react';
import type { ContextSectionId } from '../../../data/contextSections';
import {
  EXTERNAL_CHAT,
  FINALE,
  IDEAS,
  NOTES,
  PLAN,
  STYLE,
  STRUCTURE,
} from '../../icons/semantics';

/**
 * Значок раздела правой области. Отдельный от реестра файл, потому что реестр
 * (`data/contextSections.ts`) описывает **смысл** разделов и не должен тянуть
 * библиотеку иконок в слой данных.
 *
 * Глифы — из реестра смыслов: «План» раздела и «План» этапа — один смысл и один
 * глиф, а структура книги (архитектор) живёт отдельно.
 */
export const CONTEXT_SECTION_ICONS: Record<ContextSectionId, LucideIcon> = {
  brief: EXTERNAL_CHAT,
  scenes: STRUCTURE,
  style: STYLE,
  plan: PLAN,
  notes: NOTES,
  ideas: IDEAS,
  finale: FINALE,
};
