import { ExternalLink, Shuffle, Zap, type LucideIcon } from 'lucide-react';
import {
  PIPELINE_STAGE_KIND_LABELS,
  PipelineStageIcon,
  PipelineStageKind,
  StageMode,
} from '../../types/pipeline';
import { iconForStage } from '../workspace/stageIcons';

/** Типы этапов в порядке конструктора пайплайнов. */
export const KIND_OPTIONS: PipelineStageKind[] = ['plan', 'prose', 'world', 'analysis', 'revision'];

/** Режимы этапа: API, внешний чат, авто. */
export const MODE_OPTIONS: StageMode[] = ['api', 'external', 'auto'];

/**
 * Иконка, подпись, подсказка и цвет чипса режима этапа.
 *
 * Один реестр на всё приложение: поле «Режим» в конструкторе и сегменты шага
 * «Как работают агенты» в мастере книги читают его же — иначе подписи и цвета
 * одного режима расходились в двух файлах. Смысл глифа живёт в
 * `components/icons/semantics`; здесь только выбор режима.
 */
export const MODE_META: Record<
  StageMode,
  { label: string; hint: string; icon: LucideIcon; color: string; chip: string }
> = {
  api: {
    label: 'API',
    hint: 'Через провайдера, платно',
    icon: Zap,
    color: 'text-primary dark:text-primary',
    chip: 'border-primary/20 bg-primary/10 text-primary dark:border-primary/30',
  },
  external: {
    label: 'Внешний',
    hint: 'Через внешний чат',
    icon: ExternalLink,
    color: 'text-success dark:text-success',
    chip: 'border-success/25 bg-success/10 text-success dark:border-success/30 dark:bg-success/15 dark:text-success',
  },
  auto: {
    label: 'Авто',
    hint: 'API, при сбое — внешний',
    icon: Shuffle,
    color: 'text-muted-foreground dark:text-muted-foreground',
    chip: 'border-zinc-200 bg-zinc-100 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300',
  },
};

/**
 * Глиф этапа выводится из его типа — отдельного поля «Иконка» больше нет.
 *
 * Почему: два независимых селекта («Тип» и «Иконка») позволяли собрать «Мир с
 * пером», и подпись этапа спорила с его глифом. Теперь смена типа пишет и
 * `icon` (`PipelineStageCard` → `KIND_TO_ICON`), поэтому чипсы пайплайна и
 * конструктор не расходятся. Уже сохранённые этапы не переписываются: глифы
 * встроенных пресетов остаются как были.
 */
export const KIND_TO_ICON: Record<PipelineStageKind, PipelineStageIcon> = {
  plan: 'plan',
  prose: 'pen',
  world: 'globe',
  analysis: 'star',
  revision: 'wand',
};

/**
 * Иконка и подпись типа этапа. Глиф приходит из общего реестра смыслов через
 * `KIND_TO_ICON`: в поле «Тип», в закрытом триггере и в чипсе стоит **один**
 * глиф на тип, а не второй набор глифов «типа».
 */
export const KIND_META: Record<PipelineStageKind, { label: string; icon: LucideIcon }> = {
  plan: { label: PIPELINE_STAGE_KIND_LABELS.plan, icon: iconForStage(KIND_TO_ICON.plan) },
  prose: { label: PIPELINE_STAGE_KIND_LABELS.prose, icon: iconForStage(KIND_TO_ICON.prose) },
  world: { label: PIPELINE_STAGE_KIND_LABELS.world, icon: iconForStage(KIND_TO_ICON.world) },
  analysis: { label: PIPELINE_STAGE_KIND_LABELS.analysis, icon: iconForStage(KIND_TO_ICON.analysis) },
  revision: { label: PIPELINE_STAGE_KIND_LABELS.revision, icon: iconForStage(KIND_TO_ICON.revision) },
};

/** Компактная оценка объёма: 1500 → «~2K», 500 → «~500». */
export function formatTokenEstimate(value: number): string {
  return value >= 1000 ? `~${Math.round(value / 1000)}K` : `~${value}`;
}
