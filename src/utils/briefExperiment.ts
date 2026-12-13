/**
 * Q14d: метрики эксперимента «текущий бриф vs H».
 *
 * Считает только то, что видно в книге без модели: поля красной зоны, карточки
 * сцен с решением и ценой, свежие замечания критика. Слепой выбор автора и время
 * до структуры сюда не входят — это протокол (`docs/research/q14d-...`).
 */
import type { Book } from '../types/book';
import { HIGH_LEVERAGE_BRIEF_KEYS, type CreativeBrief } from '../types/creativeBrief';
import { isScenePlanReady } from './scenePlan';
import { tryParseCritique } from './revisionBrief';
import { countWrittenChapters } from './chapterVolume';

export interface BriefExperimentMetrics {
  title: string;
  genre: string;
  chapters: number;
  writtenChapters: number;
  /** Красная зона брифа: механизм/правила/цена/игра. */
  redZone: { mechanism: boolean; rules: boolean; cost: boolean; game: boolean };
  redZoneFilled: number;
  /** Карточки сцен и те, что проходят P0-гейт (цель/препятствие/поворот/решение/цена). */
  sceneCards: number;
  sceneCardsReady: number;
  /** Свежие замечания критика: пропущенные обязательства плана и жанровые нарушения. */
  planCompliance: number;
  genreFailures: number;
}

function has(value: string | undefined): boolean {
  return (value ?? '').trim().length > 0;
}

export function measureBriefExperiment(book: Book): BriefExperimentMetrics {
  const brief: CreativeBrief | undefined = book.creativeBrief;
  const redZone = {
    mechanism: has(brief?.mechanism),
    rules: has(brief?.rules),
    cost: has(brief?.cost),
    game: has(brief?.game),
  };
  const redZoneFilled = HIGH_LEVERAGE_BRIEF_KEYS.filter(key => redZone[key as keyof typeof redZone]).length;

  let sceneCards = 0;
  let sceneCardsReady = 0;
  let planCompliance = 0;
  let genreFailures = 0;

  for (const chapter of book.chapters) {
    if (chapter.scenePlan) {
      sceneCards += 1;
      if (isScenePlanReady(chapter.scenePlan)) sceneCardsReady += 1;
    }
    const critique = tryParseCritique(chapter.analysisPayload?.critic ?? '');
    const payload = chapter.analysisPayload;
    const fresh =
      !payload ||
      chapter.contentUpdatedAt === undefined ||
      (payload.criticTextUpdatedAt ?? payload.textUpdatedAt ?? payload.updatedAt) >=
        chapter.contentUpdatedAt;
    if (fresh && critique) {
      planCompliance += Array.isArray(critique.planCompliance)
        ? critique.planCompliance.length
        : 0;
      const findings = Array.isArray(critique.genreFindings) ? critique.genreFindings : [];
      genreFailures += findings.filter(
        finding => finding.verdict === 'fail' || finding.verdict === 'risk'
      ).length;
    }
  }

  return {
    title: book.title,
    genre: book.genre,
    chapters: book.chapters.length,
    writtenChapters: countWrittenChapters(book),
    redZone,
    redZoneFilled,
    sceneCards,
    sceneCardsReady,
    planCompliance,
    genreFailures,
  };
}
