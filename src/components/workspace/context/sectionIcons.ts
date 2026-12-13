import type { LucideIcon } from 'lucide-react';
import type { ContextSectionId } from '../../../data/contextSections';
import { EXTERNAL_CHAT, FINALE, IDEAS, PLAN, STYLE } from '../../icons/semantics';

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
  style: STYLE,
  plan: PLAN,
  ideas: IDEAS,
  finale: FINALE,
};
