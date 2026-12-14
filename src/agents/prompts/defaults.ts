import { AgentConfig, BuiltInAgentId, MetaAgentId } from '../../types/agent';
import { DEFAULT_AGENT_CONFIGS, DEFAULT_AGENT_INPUT_MODES } from './builtin';
import { META_AGENT_CONFIGS } from './meta';

/** Дефолтные конфиги встроенных агентов с проставленными builtIn и inputMode. */
export function getBuiltInAgentDefaults(): Record<BuiltInAgentId, AgentConfig> {
  const result = {} as Record<BuiltInAgentId, AgentConfig>;
  for (const id of Object.keys(DEFAULT_AGENT_CONFIGS) as BuiltInAgentId[]) {
    result[id] = {
      ...DEFAULT_AGENT_CONFIGS[id],
      builtIn: true,
      inputMode: DEFAULT_AGENT_INPUT_MODES[id],
    };
  }
  return result;
}

/** Дефолтные конфиги служебных агентов. */
export function getMetaAgentDefaults(): Record<MetaAgentId, AgentConfig> {
  return {
    bookArchitect: { ...META_AGENT_CONFIGS.bookArchitect },
    promptAdapter: { ...META_AGENT_CONFIGS.promptAdapter },
    bibleCompactor: { ...META_AGENT_CONFIGS.bibleCompactor },
    briefSeeder: { ...META_AGENT_CONFIGS.briefSeeder },
    briefGriller: { ...META_AGENT_CONFIGS.briefGriller },
    ideaDeveloper: { ...META_AGENT_CONFIGS.ideaDeveloper },
    finalizer: { ...META_AGENT_CONFIGS.finalizer },
    finaleAuditor: { ...META_AGENT_CONFIGS.finaleAuditor },
    workSummarizer: { ...META_AGENT_CONFIGS.workSummarizer },
    bookIdeaInventor: { ...META_AGENT_CONFIGS.bookIdeaInventor },
    importAnalyst: { ...META_AGENT_CONFIGS.importAnalyst },
    importMetaAnalyst: { ...META_AGENT_CONFIGS.importMetaAnalyst },
    styleSecretary: { ...META_AGENT_CONFIGS.styleSecretary },
    chapterMeta: { ...META_AGENT_CONFIGS.chapterMeta },
    coverArtist: { ...META_AGENT_CONFIGS.coverArtist },
    illustrationArtist: { ...META_AGENT_CONFIGS.illustrationArtist },
    proofreader: { ...META_AGENT_CONFIGS.proofreader },
  };
}

/** Единый набор дефолтов: встроенные + служебные агенты. */
export function getAllAgentDefaults(): Record<string, AgentConfig> {
  return { ...getBuiltInAgentDefaults(), ...getMetaAgentDefaults() };
}
