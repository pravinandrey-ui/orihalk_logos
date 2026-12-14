import { AgentConfig, MetaAgentId } from '../../../types/agent';
import { bookArchitectAgent } from './bookArchitect';
import { promptAdapterAgent } from './promptAdapter';
import { bibleCompactorAgent } from './bibleCompactor';
import { briefSeederAgent } from './briefSeeder';
import { briefGrillerAgent } from './briefGriller';
import { ideaDeveloperAgent } from './ideaDeveloper';
import { finalizerAgent } from './finalizer';
import { finaleAuditorAgent } from './finaleAuditor';
import { workSummarizerAgent } from './workSummarizer';
import { bookIdeaInventorAgent } from './bookIdeaInventor';
import { importAnalystAgent } from './importAnalyst';
import { importMetaAnalystAgent } from './importMetaAnalyst';
import { styleSecretaryAgent } from './styleSecretary';
import { chapterMetaAgent } from './chapterMeta';
import { coverArtistAgent } from './coverArtist';
import { illustrationArtistAgent } from './illustrationArtist';
import { proofreaderAgent } from './proofreader';

/**
 * Служебные (мета) агенты: не связаны с этапами пайплайна, но редактируются
 * и сбрасываются в «Детали → Агенты» как встроенные. Раннер читает их через
 * `getEffectiveAgentConfig`.
 *
 * `Record<MetaAgentId, …>` — страж полноты: забытый агент не собирается.
 */
export const META_AGENT_CONFIGS: Record<MetaAgentId, AgentConfig> = {
  bookArchitect: bookArchitectAgent,
  promptAdapter: promptAdapterAgent,
  bibleCompactor: bibleCompactorAgent,
  briefSeeder: briefSeederAgent,
  briefGriller: briefGrillerAgent,
  ideaDeveloper: ideaDeveloperAgent,
  finalizer: finalizerAgent,
  finaleAuditor: finaleAuditorAgent,
  workSummarizer: workSummarizerAgent,
  bookIdeaInventor: bookIdeaInventorAgent,
  importAnalyst: importAnalystAgent,
  importMetaAnalyst: importMetaAnalystAgent,
  styleSecretary: styleSecretaryAgent,
  chapterMeta: chapterMetaAgent,
  coverArtist: coverArtistAgent,
  illustrationArtist: illustrationArtistAgent,
  proofreader: proofreaderAgent,
};
