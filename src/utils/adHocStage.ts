/**
 * Ad-hoc этап: агент вне пайплайна, выполненный вручную во внешнем чате.
 *
 * У служебных и своих агентов может не быть этапа в пайплайне книги. Раньше
 * кнопка «в чат» для них молча проваливалась в API — то есть автор выбирал
 * внешний канал, а платил за ключ. Синтетический этап закрывает эту дыру: у
 * него тот же контракт, что у обычного (`id`, `kind`, режим `external`),
 * поэтому диалог этапа, применение ответа и провенанс работают без особых
 * веток.
 *
 * Этап не сохраняется в книгу: он вычисляется на время диалога.
 */
import { AGENT_CONTRACTS } from '../agents/runner/stageContracts';
import { DEFAULT_EXTERNAL_CHAT_ID } from '../data/externalChats';
import { isBuiltInAgentId } from '../types/agent';
import type {
  PipelineStage,
  PipelineStageIcon,
  PipelineStageKind,
} from '../types/pipeline';

/** Префикс id: по нему видно, что этап не из пайплайна книги. */
export const ADHOC_STAGE_PREFIX = 'adhoc:';

const KIND_ICONS: Record<PipelineStageKind, PipelineStageIcon> = {
  plan: 'plan',
  prose: 'pen',
  world: 'globe',
  analysis: 'star',
  revision: 'wand',
};

interface AdHocStageInput {
  agentId: string;
  label: string;
  /** Тип этапа: у встроенных агентов берётся из контракта. */
  kind?: PipelineStageKind;
  externalChatId?: string;
}

/**
 * Синтетический этап для агента без этапа в пайплайне.
 *
 * `kind` встроенного агента берётся из `AGENT_CONTRACTS` (единый контракт),
 * своего — `analysis`: правку текста без этапа не угадать, а анализ безопасен.
 */
export function buildAdHocStage(input: AdHocStageInput): PipelineStage {
  const kind: PipelineStageKind =
    input.kind ??
    (isBuiltInAgentId(input.agentId)
      ? AGENT_CONTRACTS[input.agentId].kindCompat[0]
      : 'analysis');

  return {
    id: `${ADHOC_STAGE_PREFIX}${input.agentId}`,
    agentId: input.agentId,
    kind,
    label: input.label,
    icon: KIND_ICONS[kind],
    enabled: true,
    mode: 'external',
    externalChatId: input.externalChatId ?? DEFAULT_EXTERNAL_CHAT_ID,
  };
}

/** Этап синтетический: у него нет записи в пайплайне книги. */
export function isAdHocStage(stage: PipelineStage | null | undefined): boolean {
  return !!stage?.id.startsWith(ADHOC_STAGE_PREFIX);
}
