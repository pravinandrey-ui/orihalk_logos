/**
 * «Почему текст такой»: один снимок того, что реально влияло на главу.
 *
 * Панель не гадает: она собирает те же блоки, что уходят в промпт, и те же
 * проверки, что видел автор. Это диагностика, а не второй редактор — книга
 * здесь не меняется.
 */
import type { Book, Chapter } from '../types/book';
import { isPlotLineClosedStatus } from '../types/entities';
import { resolveEffectivePipeline, resolveStageMode, stageMode } from './pipelineResolve';
import { describeStageRoute } from './stageModelRouting';
import { buildChapterContract } from './chapterContract';
import { buildCanonBlock, checkCanon } from './canonGate';
import { assessFinaleDistance } from './finaleControl';
import { buildFinalePlanBlock, buildFinaleRoadBlock } from './finalePromptBlocks';
import { buildGenreCraftBlock } from '../data/genreCraft';
import { buildProseQualityReport } from './proseQuality';
import { resolveQualityProfile, toProseQualityOptions } from './qualityProfile';
import { buildStyleMemoryBlock } from './styleMemory';
import { buildStyleFingerprint } from './styleFingerprint';
import { STYLE_VARIANCE_LABELS } from '../types/styleFeedback';
import { countWords } from './words';

export interface WhyStageRow {
  id: string;
  label: string;
  agentId: string;
  kind: string;
  declaredMode: string;
  actualChannel: string;
  primary: string;
  fallback: string;
  temperature?: number;
}

export interface WhyBlockRow {
  id: string;
  label: string;
  active: boolean;
  note: string;
}

export interface WhyRunRow {
  agentId: string;
  agentName: string;
  kind: string;
  channel: string;
  model: string;
  provider: string;
  promptVersion: number;
  finishedAt: number;
}

export interface WhyQualityRow {
  severity: string;
  kind: string;
  message: string;
  quote?: string;
}

export interface WhyRevisionRow {
  before?: number;
  after?: number;
  verdict: string;
  choice?: string;
  patches?: { total: number; applied: number };
}

export interface WhyThisTextModel {
  chapter: {
    id: string;
    number: number;
    title: string;
    words: number;
    hasText: boolean;
    /** Целевой объём, записанный в провенансе прогона. */
    target: { min: number; max: number } | null;
  } | null;
  stages: WhyStageRow[];
  style: {
    genres: string[];
    manners: string[];
    variance: string;
    tone: string;
    tense: string;
    pov: string;
    /** Отпечаток стиля на момент письма и совпадает ли он с текущим. */
    fingerprint: { written: string; current: string; same: boolean };
    budgets: {
      similesPer1000Words: number;
      similePerParagraph: number;
      smellMarkersPer1000Words: number;
      abstractSensory: string;
      appositiveTriad: string;
      doubleQualifier: string;
    };
    lexiconBan: string[];
    antiPatterns: string[];
  };
  contract: {
    mustNotResolve: string[];
    mayResolve: string[];
    endsWith: string;
  };
  finale: {
    target: number;
    written: number;
    remaining: number;
    reached: boolean;
    openLines: number;
    mode: string;
  };
  scenePlan: { goal: string; obstacle: string; turn: string; decision: string; cost: string } | null;
  blocks: WhyBlockRow[];
  lastRun: WhyRunRow[];
  revision: WhyRevisionRow | null;
  canonIssues: WhyQualityRow[];
  rejectedWorld: { name: string; reason: string; category: string }[];
  quality: {
    words: number;
    similesPer1000Words: number;
    smellMarkersPer1000Words: number;
    issues: WhyQualityRow[];
  };
}

function chapterOf(book: Book, chapterId: string | null): Chapter | null {
  if (!chapterId) return null;
  return book.chapters.find(chapter => chapter.id === chapterId) ?? null;
}

function styleManners(book: Book): string[] {
  return (book.styleConfig?.selectedAuthors || [])
    .map(item => item.authorName?.trim() || item.styleProfile?.name?.trim() || '')
    .filter(Boolean);
}

function stageRows(book: Book): WhyStageRow[] {
  return resolveEffectivePipeline(book)
    .stages.filter(stage => stage.enabled)
    .map(stage => ({
      id: stage.id,
      label: stage.label,
      agentId: stage.agentId,
      kind: stage.kind,
      declaredMode: stageMode(stage),
      actualChannel: resolveStageMode(stage),
      primary: describeStageRoute(stage.model),
      fallback: stage.fallbackModel ? describeStageRoute(stage.fallbackModel) : 'глобальный резерв',
      temperature: stage.temperature,
    }));
}

function runRows(chapter: Chapter | null): WhyRunRow[] {
  if (!chapter) return [];
  const run = chapter.run ?? chapter.pendingRun;
  return (run?.stages || []).map(stage => ({
    agentId: stage.agentId,
    agentName: stage.agentName || stage.agentId,
    kind: stage.kind,
    channel: stage.channel,
    model: stage.meta?.model || '—',
    provider: stage.meta?.provider || '—',
    promptVersion: stage.meta?.promptVersion ?? 0,
    finishedAt: stage.finishedAt,
  }));
}

function blockRows(book: Book, chapter: Chapter | null): WhyBlockRow[] {
  const chapterNumber = chapter?.number ?? 1;
  const contract = buildChapterContract(book, chapterNumber);
  return [
    {
      id: 'canon',
      label: 'Канон книги',
      active: buildCanonBlock(book).length > 0,
      note: 'Имена, обращения, возраст, класс, школа и запрещённая лексика.',
    },
    {
      id: 'quality',
      label: 'Профиль качества',
      active: true,
      note: 'Бюджет сравнений, сенсорики, абстракций и время повествования.',
    },
    {
      id: 'contract',
      label: 'Контракт главы',
      active: true,
      note: contract.mustNotResolve.length
        ? `Не закрывать: ${contract.mustNotResolve.join(', ')}.`
        : 'Запретов на закрытие линий в этой главе нет.',
    },
    {
      id: 'finale-road',
      label: 'Движение к финалу',
      active: buildFinaleRoadBlock(book, chapterNumber).length > 0,
      note: 'Сколько глав осталось и что менять нельзя.',
    },
    {
      id: 'finale-plan',
      label: 'План завершения',
      active: buildFinalePlanBlock(book, chapterNumber).length > 0,
      note: 'Назначенные закрытия сюжетных линий.',
    },
    {
      id: 'style-memory',
      label: 'Стилевая память',
      active: buildStyleMemoryBlock(book, chapterNumber).length > 0,
      note: 'Зачины, финалы и сенсорные якоря прошлых глав.',
    },
    {
      id: 'genre-craft',
      label: 'Жанровый контракт',
      active: buildGenreCraftBlock(book.genre).length > 0,
      note: 'Обещание жанра, beat’ы и типичные провалы.',
    },
    {
      id: 'scene-plan',
      label: 'Карточка сцены',
      active: !!chapter?.scenePlan,
      note: 'Цель, препятствие, поворот, решение и цена.',
    },
    {
      id: 'continuation',
      label: 'Направление продолжения',
      active: !!book.continuationDirection?.trim(),
      note: 'Свободное указание автора для планировщика и писателя.',
    },
  ];
}

/** Движение к финалу и незакрытые линии — на каждый вызов считаем заново. */
function finaleSummary(book: Book) {
  const distance = assessFinaleDistance(book);
  return {
    ...distance,
    openLines: (book.entities?.plotLines || []).filter(
      line => !isPlotLineClosedStatus(line.status)
    ).length,
    mode: book.finaleConfig?.mode || 'не задан',
  };
}

function scenePlanRow(
  chapter: Chapter | null
): WhyThisTextModel['scenePlan'] {
  const plan = chapter?.scenePlan;
  if (!plan) return null;
  return {
    goal: plan.goal || '—',
    obstacle: plan.obstacle || '—',
    turn: plan.turn || '—',
    decision: plan.decision || '—',
    cost: plan.cost || '—',
  };
}

export function buildWhyThisTextModel(book: Book, chapterId: string | null): WhyThisTextModel {  const chapter = chapterOf(book, chapterId);
  const profile = resolveQualityProfile(book);
  const text = chapter?.content || '';
  const report = buildProseQualityReport(text, {
    terms: (book.terms || []).map(term => term.term),
    ...toProseQualityOptions(profile),
  });
  const contract = buildChapterContract(book, chapter?.number ?? 1);
  const run = chapter?.run ?? chapter?.pendingRun;

  return {
    chapter: chapter
      ? {
          id: chapter.id,
          number: chapter.number,
          title: chapter.title || `Глава ${chapter.number}`,
          words: countWords(text),
          hasText: text.trim().length > 0,
          target: run?.wordRange ? { min: run.wordRange.min, max: run.wordRange.max } : null,
        }
      : null,
    stages: stageRows(book),
    style: {
      genres: book.styleConfig?.selectedGenres?.length
        ? book.styleConfig.selectedGenres
        : book.genre
            .split(/[,/]/)
            .map(item => item.trim())
            .filter(Boolean),
      manners: styleManners(book),
      variance: book.styleConfig?.styleVariance || 'balanced',
      tone: book.styleConfig?.customToneInstructions || 'не задан',
      tense: profile.tense,
      pov: profile.pov,
      fingerprint: {
        written: run?.styleFingerprint || '',
        current: buildStyleFingerprint(book),
        same: !run?.styleFingerprint || run.styleFingerprint === buildStyleFingerprint(book),
      },
      budgets: {
        similesPer1000Words: profile.similesPer1000Words,
        similePerParagraph: profile.similePerParagraph,
        smellMarkersPer1000Words: profile.smellMarkersPer1000Words,
        abstractSensory: profile.abstractSensory,
        appositiveTriad: profile.appositiveTriad,
        doubleQualifier: profile.doubleQualifier,
      },
      lexiconBan: profile.lexiconBan,
      antiPatterns: profile.antiPatterns,
    },
    contract: {
      mustNotResolve: contract.mustNotResolve,
      mayResolve: contract.mayResolve,
      endsWith: contract.endsWith,
    },
    finale: finaleSummary(book),
    scenePlan: scenePlanRow(chapter),
    blocks: blockRows(book, chapter),
    lastRun: runRows(chapter),
    revision: run?.revision
      ? {
          before: run.revision.before,
          after: run.revision.after,
          verdict: run.revision.verdict,
          choice: run.revision.choice,
          patches: run.revision.patches,
        }
      : null,
    canonIssues: chapter
      ? checkCanon(text, book).map(issue => ({
          severity: issue.severity,
          kind: issue.code,
          message: issue.message,
          quote: issue.quote,
        }))
      : [],
    rejectedWorld: (chapter?.worldRejected || []).map(record => ({
      name: record.name,
      reason: record.reason,
      category: record.category,
    })),
    quality: {
      words: report.metrics.words,
      similesPer1000Words: report.metrics.similesPer1000Words,
      smellMarkersPer1000Words: report.metrics.smellMarkersPer1000Words,
      issues: report.issues.slice(0, 8).map(issue => ({
        severity: issue.severity,
        kind: issue.kind,
        message: issue.message,
        quote: issue.quote,
      })),
    },
  };
}

function severityWord(value: string): string {
  if (value === 'ban') return 'запрещено';
  if (value === 'allow') return 'разрешено';
  return 'предупреждение';
}

/**
 * Текстовый снимок панели — для письма в поддержку или вставки в чат.
 *
 * Тот же модель-объект, что видит автор: без повторного чтения книги, чтобы
 * скопированный текст не расходился с экраном.
 */
export function buildWhyThisTextSummary(model: WhyThisTextModel): string {
  const lines: string[] = ['Почему текст такой'];
  if (model.chapter) {
    const target = model.chapter.target
      ? `, цель ${model.chapter.target.min}–${model.chapter.target.max} сл.`
      : '';
    lines.push(
      `Глава ${model.chapter.number}. ${model.chapter.title}: ${model.chapter.words} сл.${target}`
    );
  } else {
    lines.push('Глава не открыта.');
  }

  lines.push('', 'Профиль качества');
  lines.push(`Жанры: ${model.style.genres.join(', ') || '—'}`);
  lines.push(
    `Время: ${model.style.tense}, точка зрения: ${model.style.pov}, манера: ${STYLE_VARIANCE_LABELS[model.style.variance as keyof typeof STYLE_VARIANCE_LABELS] || model.style.variance}`
  );
  lines.push(
    `Сравнений: ${model.style.budgets.similesPer1000Words} на 1 000 слов, ${model.style.budgets.similePerParagraph} на абзац`
  );
  lines.push(`Запах: ${model.style.budgets.smellMarkersPer1000Words} на 1 000 слов`);
  lines.push(
    `Абстракция в сенсорике: ${severityWord(model.style.budgets.abstractSensory)}; триада: ${severityWord(model.style.budgets.appositiveTriad)}; усилитель: ${severityWord(model.style.budgets.doubleQualifier)}`
  );
  if (model.style.lexiconBan.length) {
    lines.push(`Запрещённая лексика: ${model.style.lexiconBan.join(', ')}`);
  }

  lines.push('', 'Контракт главы');
  lines.push(
    `Не закрывать: ${model.contract.mustNotResolve.join(', ') || 'нет запретов'}`
  );
  lines.push(`Можно закрыть: ${model.contract.mayResolve.join(', ') || '—'}`);
  lines.push(`Финал главы: ${model.contract.endsWith}`);

  lines.push('', 'Финал книги');
  lines.push(
    model.finale.reached
      ? `Написано ${model.finale.written} из ${model.finale.target} глав — финал достигнут`
      : `До финала ${model.finale.remaining} гл. (${model.finale.written}/${model.finale.target})`
  );
  lines.push(`Открытых линий: ${model.finale.openLines}, режим: ${model.finale.mode}`);

  lines.push('', 'Блоки промпта');
  for (const block of model.blocks) {
    lines.push(`${block.active ? '✓' : '—'} ${block.label}: ${block.note}`);
  }

  lines.push('', 'Модели этапов');
  if (model.stages.length === 0) lines.push('Этапы не включены.');
  for (const stage of model.stages) {
    lines.push(
      `${stage.label}: ${stage.primary} → ${stage.actualChannel} (заявлено: ${stage.declaredMode}), резерв: ${stage.fallback}`
    );
  }

  lines.push('', 'Последний прогон');
  if (model.lastRun.length === 0) lines.push('Провенанса нет.');
  for (const run of model.lastRun) {
    lines.push(
      `${run.agentName} (${run.kind}, ${run.channel}): ${run.provider}/${run.model}, промпт v${run.promptVersion}`
    );
  }
  if (model.revision) {
    const delta =
      model.revision.before !== undefined && model.revision.after !== undefined
        ? `${model.revision.before} → ${model.revision.after}`
        : 'без оценки';
    lines.push(`Ревизия: ${delta}, вердикт ${model.revision.verdict}`);
  }
  if (!model.style.fingerprint.same) {
    lines.push('Стиль изменился после прогона: текст писался в других условиях.');
  }

  lines.push('', 'Проверки текста');
  lines.push(
    `Сравнений на 1 000 слов: ${model.quality.similesPer1000Words}, запаха: ${model.quality.smellMarkersPer1000Words}`
  );
  if (model.canonIssues.length === 0) lines.push('Канон: нарушений нет.');
  for (const issue of model.canonIssues) {
    lines.push(`Канон ${issue.severity}: ${issue.message}`);
  }
  if (model.rejectedWorld.length === 0) lines.push('Мир: непринятых записей нет.');
  for (const record of model.rejectedWorld) {
    lines.push(`Мир не применено: ${record.name} — ${record.reason}`);
  }
  if (model.quality.issues.length === 0) lines.push('Прозы: замечаний нет.');
  for (const issue of model.quality.issues) {
    lines.push(`Проза ${issue.severity}: ${issue.message}`);
  }

  return lines.join('\n');
}
