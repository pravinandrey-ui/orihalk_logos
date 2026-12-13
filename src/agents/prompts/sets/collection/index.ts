/**
 * Набор промптов сборника: файл на агента, только реально отличающиеся тексты.
 *
 * Остальные агенты (редактор, бета-читатель, сеятель брифа, финализатор,
 * адаптер, сжиматель Библии, аналитики импорта) наследуют базовый текст — это
 * объявлено в реестре наборов (`../index.ts`), а не «по умолчанию молча»: список
 * отличающихся агентов виден и покрыт тестом.
 *
 * Саммари сборника наследуемым не считается: базовая сводка говорит о «едином
 * пересказе книги» и подталкивает модель сшивать рассказы общим сюжетом, поэтому
 * у набора свой текст `workSummarizer` (та же схема `body` + `styleNotes`).
 */
import type { AgentId } from '../../../../types/agent';
import { collectionOutlinerPrompt } from './outliner';
import { collectionWriterPrompt } from './writer';
import { collectionCriticPrompt } from './critic';
import { collectionReviserPrompt } from './reviser';
import { collectionEntityExtractorPrompt } from './entityExtractor';
import { collectionContinuityCheckerPrompt } from './continuityChecker';
import { collectionBookArchitectPrompt } from './bookArchitect';
import { collectionBookIdeaInventorPrompt } from './bookIdeaInventor';
import { collectionWorkSummarizerPrompt } from './workSummarizer';

/** Тексты набора сборника по id агента. */
export const COLLECTION_PROMPTS: Partial<Record<AgentId, string>> = {
  outliner: collectionOutlinerPrompt,
  writer: collectionWriterPrompt,
  critic: collectionCriticPrompt,
  reviser: collectionReviserPrompt,
  entityExtractor: collectionEntityExtractorPrompt,
  continuityChecker: collectionContinuityCheckerPrompt,
  bookArchitect: collectionBookArchitectPrompt,
  bookIdeaInventor: collectionBookIdeaInventorPrompt,
  workSummarizer: collectionWorkSummarizerPrompt,
};
