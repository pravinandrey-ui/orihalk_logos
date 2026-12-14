/**
 * Публичный API агентов: прогоны этапов и сборка промптов.
 *
 * Раннер разрезан по швам: `config` ← `context` ← `call` ← `promptBuilders` /
 * `metaAgents` / `builtinAgents` ← `externalStage` / `stageRunner`. Направление
 * зависимостей фиксировано — циклы недопустимы. Снаружи виден только этот индекс.
 */
export {
  findEffectiveAgentConfig,
  getEffectiveAgentConfig,
  resolveAgentSystemPrompt,
  stageTemperature,
} from './config';
export { consumeQuotaFallback, generateJsonCompletion } from './call';
export {
  PROMPT_BLOCK_ORDER,
  PROMPT_BLOCK_STABILITY,
  buildBetaReaderUserPrompt,
  buildCollectionArchitectUserPrompt,
  buildContinuityCheckerUserPrompt,
  buildCriticUserPrompt,
  buildEditorUserPrompt,
  buildEntityExtractorUserPrompt,
  buildBranchBlock,
  DEFAULT_REVISER_CRITIQUE,
  buildOutlinerUserPrompt,
  buildPovBlock,
  buildReviserUserPrompt,
  buildStableLeadBlocks,
  buildStablePromptPrefix,
  buildWriterUserPrompt,
  joinBlocks,
  resolveReviserCritique,
  splitPlanTitle,
  withTitleDirective,
} from './promptBuilders';
export type { PromptBlockId } from './promptBuilders';
export {
  enforceSourceQuotes,
  readWorldPassport,
  runBetaReader,
  runContinuityChecker,
  runCritic,
  runEditor,
  runEntityExtractor,
  runEntityExtractorDetailed,
  runWriter,
} from './builtinAgents';
export type { EntityExtractionResult, WorldExtractionResult } from './builtinAgents';
// Ревизия — свой модуль: её результат может быть и текстом, и отказом.
export { runReviser } from './reviserRun';
export type { RevisionMode, RevisionOutcome } from './reviserRun';
export {
  buildBookIdeaExternalPrompt,
  buildBookIdeaUserPrompt,
  parseBookIdeaText,
  runBookIdeaInventor,
} from './bookIdeaInventor';
export {
  buildBookArchitectUserPrompt,
  buildBriefGrillUserPrompt,
  buildBriefSeederUserPrompt,
  buildWorkSummaryExternalPrompt,
  parseBookOutlineText,
  parseBriefGrillQuestions,
  parseBriefGrillQuestionsOrNull,
  runBookArchitect,
  runBriefGriller,
  runBriefSeeder,
  runIdeaDeveloper,
  runSeriesCanon,
  runSeriesPlan,
  runWorkSummarizer,
} from './metaAgents';
export {
  buildIllustrationArtistUserPrompt,
  runIllustrationArtist,
  type IllustrationSuggestion,
} from './illustrationAgent';
export {
  buildBookArchitectExternalPrompt,
  buildBriefGrillExternalPrompt,
  buildIllustrationExternalPrompt,
  buildSeriesCanonExternalPrompt,
  buildSeriesPlanExternalPrompt,
  buildBriefSeederExternalPrompt,
  buildCollectionArchitectExternalPrompt,
  buildPromptAdapterExternalPrompt,
  parseAdaptedPromptsText,
  parseBookStructureText,
  parseBriefSeedText,
  parseCollectionStructureText,
} from './metaChannels';
export type { MetaExternalPrompt } from './metaChannels';
export { runChapterPlanner, runDependentOutline, runStaticOutline } from './outline';
export { collectionPlaceholderOutline, runCollectionArchitect } from './collectionOutline';
export { buildCollectionFrameBlock, buildStoryFrameBlock } from './storyBlocks';
export {
  buildCustomAgentUserPrompt,
  customAgentInputMode,
  customAgentInputs,
  runCustomAgent,
} from './customAgents';
export { buildExternalStagePrompt } from './externalStage';
export {
  buildStagePromptParts,
  buildStageSystemPrompt,
  buildStageUserPrompt,
  isBuiltInStage,
  resolveStageAgent,
} from './stagePrompts';
export type { StagePromptParts } from './stagePrompts';
export { AGENT_CONTRACTS, BLOCK_MARKERS, getAgentContract } from './stageContracts';
export type { AgentInputContract, InputBlock, ResponseFormat } from './stageContracts';
export { analysisStagesInApi, runStage } from './stageRunner';
export {
  ADAPTATION_BLOCKED_AGENTS,
  adaptPrompts,
  canAdaptPrompts,
  describeNonAdaptableAgents,
  estimatePromptAdapterCost,
  filterAdaptableAgents,
  filterAdaptedPrompts,
  formatKeptRatio,
  isAdaptableAgent,
  PROMPT_ADAPTER_BLOCKED_REASON,
  PROMPT_ADAPTER_MIN_RATIO,
  buildPromptAdapterUserPrompt,
  runPromptAdapter,
} from './promptAdapter';
export type {
  AdaptedPromptEntry,
  AdaptedPromptMap,
  AdaptedPromptPayload,
  AdaptationOutcome,
  PromptAdapterOptions,
  RejectedAdaptation,
} from './promptAdapter';
export {
  bibleCompactionChannel,
  buildBibleCompactionUserPrompt,
  entityKindLabel,
  parseBibleCompactionAnswer,
  runBibleCompactor,
} from './bibleCompactor';
export {
  buildStyleSecretaryUserPrompt,
  deterministicStyleCandidates,
  isRuleAlreadyInBook,
  normalizeStyleSecretaryResult,
  parseStyleSecretaryAnswer,
  runStyleSecretary,
  styleSecretaryChannel,
} from './styleAgents';
export type { StyleSecretaryResult } from './styleAgents';
export {
  buildFinaleAuditUserPrompt,
  buildFinalePlanUserPrompt,
  finaleAuditLlmAllowed,
  finaleChannel,
  finaleLlmAllowed,
  parseFinaleAuditAnswer,
  parseFinalePlanAnswer,
  runFinaleAudit,
  runFinalizer,
} from './finaleAgents';
export {
  buildBibleCompactorChatTask,
  buildChapterMetaChatTask,
  buildFinaleAuditChatTask,
  buildFinalizerChatTask,
  buildStyleSecretaryChatTask,
  rawChapterMetaUserPrompt,
  withBookVariables,
} from './metaChatTasks';
export type { MetaChatTask } from './metaChatTasks';
export {
  buildImportAnalystRequest,
  buildImportMetaRequest,
  parseImportAnalystResponse,
  parseImportMetaResponse,
  runImportAnalyst,
  runImportBookMeta,
} from './importAgents';
export type { ImportAgentRequest } from './importAgents';
export {
  CHAPTER_META_AGENT_ID,
  buildChapterMetaExternalPrompt,
  buildChapterMetaUserPrompt,
  chapterMetaChannel,
  normalizeChapterMeta,
  parseChapterMetaAnswer,
  runChapterMeta,
} from './chapterMetaAgent';
export type { ChapterMeta } from './chapterMetaAgent';
export type { BookIdeaInput } from './bookIdeaInventor';
export type { WorkSummarizerResult } from './metaAgents';
export type { OutlineChapter } from './outline';
export type { CustomAgentRunOptions } from './customAgents';
export type { ExternalStagePrompt } from './externalStage';
export type { StageOutput, StageRunOptions, StageRunResult } from './stageRunner';
export type { CompactableEntity, EntityKind } from './bibleCompactor';
export { runProofreader } from './proofreaderRun';
