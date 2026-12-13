/**
 * Триаж замечаний и правок ревизии: P0/P1/P2/P3 + уверенность.
 *
 * Зачем отдельный модуль. Критик возвращает плоские списки (`weaknesses`,
 * `concreteSuggestions`), а ревизор — патчи с необязательной причиной. Ни один
 * из них не говорит, что из этого ломает факт, а что — вкус. В результате автор
 * получает 20 равноправных галочек и «перекручивает» текст. Триаж даёт дешёвый
 * детерминированный сигнал: по умолчанию выбираются только P0/P1.
 *
 * Это не «модель поняла». Правила прозрачны, живут в одном месте и проверяются
 * юнит-тестами: факт/непрерывность → P0, ясность/логика → P1, стиль/темп → P2,
 * вкус → P3. При сомнении уровень ниже: ложный P0 останавливает работу, а
 * пропущенный P2 — нет.
 */
import type { RevisionBrief } from '../types/revision';
import type {
  RevisionConfidence,
  RevisionImpact,
  RevisionRemarkGroup,
  TriagedPatch,
  TriagedRemark,
} from '../types/revision';
import type { RevisionPatch } from './patchApplier';

/** Что ломается: факт, логика сцены, стиль или вкус. */
const P0_RE =
  /(противореч|не сходится|не сходятся|ошибк[а-я]*\s+факт|потерян|пропал|исчез|мертв|ожил|дубл|невозможн|не может|нарушен[а-я]*\s+(логик|последовательн)|дат[аы]|год[ау]?\b|возраст)/iu;
const P1_RE =
  /(неяс|непонят|мотивац|причин|логик|переход|не раскрыт|не показан|упущен|не хватает|обязательств|связ|последовательн)/iu;
const P2_RE =
  /(темп|ритм|стил|диалог|эмоц|образ|метафор|сравнен|эпитет|описан|подробн|атмосфер|лексик)/iu;
const P3_RE =
  /(красив|украсить|усилить|разнообраз|оживить|добавить детал|можно было бы|стоит добавить|неплохо бы)/iu;
const LOW_CONFIDENCE_RE = /(возможно|кажется|местами|наверное|может быть|иногда)/iu;
const HARD_FACT_RE = /\b\d{1,4}\b|«[^»]{3,40}»/u;

const IMPACT_RANK: Record<RevisionImpact, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

/**
 * Уровень по тексту.
 *
 * `floor` — для источников, где severity уже выставлен проверкой (непрерывность,
 * план): слова могут поднять уровень, но не уронить критическое замечание в
 * «стиль» из-за случайного «описан» или «темп».
 */
function classifyImpact(
  text: string,
  base: RevisionImpact,
  floor = false
): RevisionImpact {
  let impact: RevisionImpact = base;
  if (P0_RE.test(text)) impact = 'P0';
  // P3 проверяется раньше P2: «усилить атмосферу» — вкус, а не требование стиля.
  else if (P3_RE.test(text)) impact = 'P3';
  else if (P2_RE.test(text)) impact = 'P2';
  else if (P1_RE.test(text)) impact = 'P1';
  if (floor && IMPACT_RANK[impact] > IMPACT_RANK[base]) return base;
  return impact;
}

function classifyConfidence(text: string, impact: RevisionImpact): RevisionConfidence {
  if (impact === 'P3' || LOW_CONFIDENCE_RE.test(text)) return 'low';
  if (impact === 'P0' || HARD_FACT_RE.test(text)) return 'high';
  return 'medium';
}

const WHY: Record<RevisionImpact, string> = {
  P0: 'факт или непрерывность',
  P1: 'смысл или логика сцены',
  P2: 'стиль и темп',
  P3: 'вкус, на смысл не влияет',
};

function makeRemark(
  group: RevisionRemarkGroup,
  index: number,
  text: string,
  base: RevisionImpact,
  floor = false
): TriagedRemark {
  const impact = classifyImpact(text, base, floor);
  return {
    id: `${group}:${index}`,
    group,
    index,
    text,
    impact,
    confidence: classifyConfidence(text, impact),
    why: WHY[impact],
  };
}

/**
 * Триаж паспорта правок.
 *
 * Непрерывность приходит строками вида `[critical] …`: уровень уже выставлен
 * проверкой, поэтому он и берётся базой, а ключевые слова могут только поднять
 * его до P0.
 */
export function triageRevisionBrief(brief: RevisionBrief): TriagedRemark[] {
  const remarks: TriagedRemark[] = [];

  brief.continuityIssues.forEach((text, index) => {
    const severity = /^\[critical\]/iu.test(text)
      ? 'P0'
      : /^\[info\]/iu.test(text)
        ? 'P2'
        : 'P1';
    remarks.push(makeRemark('continuityIssues', index, text, severity, true));
  });
  (brief.planGaps ?? []).forEach((text, index) => {
    remarks.push(makeRemark('planGaps', index, text, 'P1', true));
  });
  brief.weaknesses.forEach((text, index) => {
    remarks.push(makeRemark('weaknesses', index, text, 'P1'));
  });
  brief.suggestions.forEach((text, index) => {
    remarks.push(makeRemark('suggestions', index, text, 'P2'));
  });
  brief.betaPoints.forEach((text, index) => {
    remarks.push(makeRemark('betaPoints', index, text, 'P2'));
  });

  return remarks;
}

/** Ключи, выбранные по умолчанию: только P0/P1 (режим 20/80). */
export function defaultTriageSelection(remarks: TriagedRemark[]): string[] {
  return remarks.filter(remark => remark.impact === 'P0' || remark.impact === 'P1').map(r => r.id);
}

/**
 * Паспорт только с P0/P1 — для headless-режима 20/80.
 *
 * Авторский выбор не фильтруется: если человек отметил P2 руками, это его
 * решение. Здесь — только автоматически собранный бриф, где иначе P2/P3
 * «перекручивали» бы текст без ведома автора.
 */
export function filterBriefToDefaultTriage(brief: RevisionBrief): RevisionBrief {
  const selected = new Set(defaultTriageSelection(triageRevisionBrief(brief)));
  const pick = (group: RevisionRemarkGroup, items: string[]) =>
    items.filter((_, index) => selected.has(`${group}:${index}`));
  return {
    ...brief,
    continuityIssues: pick('continuityIssues', brief.continuityIssues),
    planGaps: pick('planGaps', brief.planGaps ?? []),
    weaknesses: pick('weaknesses', brief.weaknesses),
    suggestions: pick('suggestions', brief.suggestions),
    betaPoints: pick('betaPoints', brief.betaPoints),
  };
}

/** Сводка для строки «P0: 1 · P1: 3 · P2: 8». */
export function triageSummary(remarks: TriagedRemark[]): Record<RevisionImpact, number> {
  const summary: Record<RevisionImpact, number> = { P0: 0, P1: 0, P2: 0, P3: 0 };
  for (const remark of remarks) summary[remark.impact] += 1;
  return summary;
}

/**
 * Триаж применённых патчей — вход варианта C («выборочно»).
 *
 * Причина патча у модели необязательна: без неё патч считается P2 (правка
 * формы), а не P0 — догадка не должна останавливать принятие.
 */
export function triageRevisionPatches(patches: RevisionPatch[]): TriagedPatch[] {
  return patches.map((patch, index) => {
    const text = `${patch.reason ?? ''} ${patch.find} ${patch.replace}`.trim();
    const impact = classifyImpact(text, patch.reason ? 'P1' : 'P2');
    return {
      index,
      patch,
      impact,
      confidence: classifyConfidence(text, impact),
      why: patch.reason ? WHY[impact] : 'причина не указана — правка формы',
    };
  });
}

/** Индексы патчей, выбранные по умолчанию: только P0/P1. */
export function defaultPatchSelection(triaged: TriagedPatch[]): number[] {
  return triaged
    .filter(item => item.impact === 'P0' || item.impact === 'P1')
    .map(item => item.index);
}
