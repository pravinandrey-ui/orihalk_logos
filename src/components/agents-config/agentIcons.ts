import type { LucideIcon } from 'lucide-react';
import type { BuiltInAgentId } from '../../types/agent';
import { isBuiltInAgentId, isMetaAgentId } from '../../types/agent';
import {
  BIBLE,
  CONTINUITY,
  CRITIQUE,
  PLAN,
  PROSE,
  READER,
  REVISION,
  SERVICE_AGENT,
} from '../icons/semantics';
import { SERVICE_AGENT_ICONS } from '../workspace/serviceAgentIcons';

/**
 * Глиф агента — тот же «знак смысла», что у этапов и разделов.
 *
 * Служебные агенты уже носили пиктограммы в «Пайплайнах», а в «Деталях → Агенты»
 * та же запись выглядела безлико: один агент выглядел по-разному в двух местах.
 * Поэтому здесь одна карта на всё приложение, как `serviceAgentIcons`: значения
 * берутся **только** из реестра смыслов (`components/icons/semantics`).
 *
 * «Редактор» и «Ревизор» делят глиф осознанно: оба про правку текста, и это один
 * смысл, а не два разных (страж `iconSemantics.test.ts` допускает повтор только
 * внутри смысла).
 */
export const BUILT_IN_AGENT_ICONS: Record<BuiltInAgentId, LucideIcon> = {
  outliner: PLAN,
  writer: PROSE,
  editor: REVISION,
  reviser: REVISION,
  critic: CRITIQUE,
  entityExtractor: BIBLE,
  continuityChecker: CONTINUITY,
  betaReader: READER,
};

/** Все глифы агентов картой — для стража «один смысл — один глиф». */
export const AGENT_ICONS: Record<string, LucideIcon> = {
  ...BUILT_IN_AGENT_ICONS,
  ...SERVICE_AGENT_ICONS,
};

/**
 * Иконка агента по id: служебный — свой глиф, встроенный — по смыслу, свой —
 * «агент как класс» (у него нет ни места в команде, ни смысла в реестре).
 */
export function iconForAgent(id: string): LucideIcon {
  if (isMetaAgentId(id)) return SERVICE_AGENT_ICONS[id];
  if (isBuiltInAgentId(id)) return BUILT_IN_AGENT_ICONS[id];
  return SERVICE_AGENT;
}
