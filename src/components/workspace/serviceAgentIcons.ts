import type { LucideIcon } from 'lucide-react';
import type { MetaAgentId } from '../../types/agent';
import {
  AI_ADAPT,
  AI_GENERATE,
  CHAPTER_META,
  COMPACT,
  COVER,
  FINALE,
  FINALE_AUDIT,
  IDEAS,
  IMPORT,
  ILLUSTRATION,
  IMPORT_ANALYSIS,
  PROOFREAD,
  PROMPT,
  SEED,
  STYLE_INSTRUCTION,
  STRUCTURE,
  SUMMARY,
} from '../icons/semantics';

/**
 * Иконка служебного агента — одна карта на всё приложение.
 *
 * Раньше она жила приватно в `ServiceAgentList`, и чипсы «Служебных · авто» в
 * степпере получили бы вторую копию. Смыслы приходят из реестра
 * `components/icons/semantics`: два агента одного смысла делят глиф осознанно,
 * а разные смыслы — никогда.
 */
export const SERVICE_AGENT_ICONS: Record<MetaAgentId, LucideIcon> = {
  bookArchitect: STRUCTURE,
  briefSeeder: SEED,
  briefGriller: PROMPT,
  promptAdapter: AI_ADAPT,
  chapterMeta: CHAPTER_META,
  bibleCompactor: COMPACT,
  finalizer: FINALE,
  finaleAuditor: FINALE_AUDIT,
  bookIdeaInventor: IDEAS,
  ideaDeveloper: AI_GENERATE,
  styleSecretary: STYLE_INSTRUCTION,
  workSummarizer: SUMMARY,
  coverArtist: COVER,
  illustrationArtist: ILLUSTRATION,
  proofreader: PROOFREAD,
  importAnalyst: IMPORT_ANALYSIS,
  importMetaAnalyst: IMPORT,
};
