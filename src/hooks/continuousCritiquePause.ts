/**
 * Пауза «замечания → ревизия»: подготовка данных и выбор автора.
 *
 * Прогон не должен молча нести замечания Критика в ревизию: их надо увидеть и
 * отобрать. Здесь живёт вся логика подготовки (группировка по источникам и сборка
 * выбранного «паспорта правок»), чтобы `useContinuousGeneration` оставался циклом
 * по главам, а не UI-логикой.
 */
import { ANALYSIS_SOURCE_LABELS, AnalysisResult, buildRevisionBriefFromAnalyses } from '../utils/revisionBrief';
import { emptyRevisionBrief, RevisionBrief } from '../types/revision';
import { notesLabel } from '../utils/pluralize';
import {
  critiqueStageMessage,
  type CritiqueChoice,
  type PendingCritique,
  type PendingCritiqueGroup,
} from './continuousPauses';

/** Ключ пункта выбора: группа + позиция, чтобы одинаковый текст не «слипался». */
export function critiqueItemKey(groupIndex: number, itemIndex: number): string {
  return `${groupIndex}:${itemIndex}`;
}

/**
 * Данные паузы из накопленных analysis-результатов.
 * `null` — замечаний нет, спрашивать нечего (ревизия идёт как раньше).
 */
export function buildCritiquePause(
  chapterNumber: number,
  results: AnalysisResult[]
): PendingCritique | null {
  const brief = buildRevisionBriefFromAnalyses(results);
  // Дедуп **между** полями: один и тот же совет может прийти и слабым местом,
  // и рекомендацией. Раньше автор видел две галочки на один факт, а паспорт
  // схлопывал их позже — счётчик и список расходились.
  const seen = new Set<string>();
  const unique = (
    items: Array<{ text: string; field: keyof RevisionBrief }>
  ): Array<{ text: string; field: keyof RevisionBrief }> =>
    items.filter(item => {
      const key = item.text.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const groups: PendingCritiqueGroup[] = [
    {
      source: ANALYSIS_SOURCE_LABELS.critic,
      items: unique([
        ...brief.weaknesses.map(text => ({ text, field: 'weaknesses' as const })),
        ...brief.suggestions.map(text => ({ text, field: 'suggestions' as const })),
      ]),
    },
    {
      source: ANALYSIS_SOURCE_LABELS.betaReader,
      items: unique(brief.betaPoints.map(text => ({ text, field: 'betaPoints' as const }))),
    },
    {
      source: ANALYSIS_SOURCE_LABELS.continuityChecker,
      items: unique(
        brief.continuityIssues.map(text => ({ text, field: 'continuityIssues' as const }))
      ),
    },
  ].filter(group => group.items.length > 0);

  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  // План-дыры не делают паузу: выбирать в них нечего, они уходят всегда. Если
  // кроме них замечаний нет, пауза не нужна — бриф соберётся из результатов
  // анализа целиком (и дыры в нём будут).
  if (total === 0) return null;
  return { chapterNumber, groups, total, planGaps: brief.planGaps };
}

/** Все ключи пунктов — «по умолчанию отмечены все». */
export function allCritiqueKeys(pending: PendingCritique): string[] {
  const keys: string[] = [];
  pending.groups.forEach((group, groupIndex) => {
    group.items.forEach((_, itemIndex) => keys.push(critiqueItemKey(groupIndex, itemIndex)));
  });
  return keys;
}

/**
 * «Паспорт правок» из отмеченных пунктов. Ничего не отмечено — пустой бриф:
 * ревизия пройдёт без правок, но прогон не встанет намертво.
 */
export function pickCritiqueBrief(
  pending: PendingCritique,
  selectedKeys: ReadonlySet<string> | readonly string[]
): RevisionBrief {
  const selected = new Set(selectedKeys as Iterable<string>);
  const brief = emptyRevisionBrief();
  pending.groups.forEach((group, groupIndex) => {
    group.items.forEach((item, itemIndex) => {
      if (!selected.has(critiqueItemKey(groupIndex, itemIndex))) return;
      brief[item.field].push(item.text);
    });
  });
  // План-дыры едут без выбора: «глава не сделала своего» — факт книги, а не
  // предпочтение автора. Снятая галочка на остальных пунктах их не отменяет.
  brief.planGaps.push(...pending.planGaps);
  return brief;
}

/** Подпись кнопки в футере паузы: «Передать 4 замечания». */
export function critiquePauseSummary(total: number): string {
  return total > 0 ? `Передать ${notesLabel(total)}` : 'Ревизия без правок';
}

/** Условия паузы и её исполнение — от прогона, решение — здесь. */
interface CritiquePauseDecision {
  /** Ревизия через API, текст есть, автор не снял галочку. */
  wanted: boolean;
  /** «Больше не спрашивать в этом прогоне»: паузы не будет. */
  passAll: boolean;
  chapterNumber: number;
  results: AnalysisResult[];
  /** Отметить этап ревизии в прогрессе перед паузой. */
  markStage: () => void;
  pause: (pending: PendingCritique) => Promise<CritiqueChoice | null>;
}

/** `stopped` — прогон остановили, пока пауза висела (цикл обязан выйти). */
type CritiquePauseOutcome =
  | { stopped: true }
  | { stopped: false; passAll: boolean; brief?: RevisionBrief; skipRevision?: boolean };

/**
 * Нужна ли пауза и чем она закончилась. Замечаний нет — ревизия идёт как раньше,
 * без вопроса: спрашивать не о чем.
 */
export async function maybePauseForCritique(
  decision: CritiquePauseDecision
): Promise<CritiquePauseOutcome> {
  const { wanted, passAll, chapterNumber, results, markStage, pause } = decision;
  if (!wanted || passAll) return { stopped: false, passAll };
  const pending = buildCritiquePause(chapterNumber, results);
  if (!pending) return { stopped: false, passAll };
  markStage();
  const choice = await pause(pending);
  if (!choice) return { stopped: true };
  return {
    stopped: false,
    passAll: choice.passAll,
    brief: choice.brief,
    skipRevision: choice.skipRevision,
  };
}

/**
 * Пауза целиком: показать замечания, дождаться выбора автора.
 * `null` — прогон остановили, пока пауза висела.
 */
export function createPauseForCritique(
  {
    setPendingCritique,
    waitForCritique,
  }: {
    setPendingCritique: (info: PendingCritique | null) => void;
    waitForCritique: () => Promise<CritiqueChoice | null>;
  },
  setStatus: (text: string | null) => void
): (pending: PendingCritique) => Promise<CritiqueChoice | null> {
  return pending => {
    setPendingCritique(pending);
    setStatus(critiqueStageMessage(pending.chapterNumber));
    return waitForCritique();
  };
}
