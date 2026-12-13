import {
  buildNgramCounts,
  countSimiles,
  countSmellMarkers,
  countSmellTemplates,
  countWords,
  findAbstractOpening,
  findClicheEnding,
  findFirstSmellTemplate,
  findRepeatedNgrams,
  findUnexplainedTerms,
  splitSentences,
} from './patterns';
import type {
  BookProseQualityReport,
  ProseChapterInput,
  ProseIssue,
  ProseQualityOptions,
  ProseQualityReport,
  ProseQualityThresholds,
  RepeatedNgram,
} from './types';

/**
 * Пороги по умолчанию — стартовая точка, а не литературный закон.
 *
 * Они подобраны так, чтобы глава 1 «Повтора» давала замечания, а нормальный
 * авторский текст — нет. Q3 будет настраивать их жанром и интенсивностью.
 */
export const DEFAULT_PROSE_THRESHOLDS: ProseQualityThresholds = {
  smellMarkersPer1000Words: 5,
  smellTemplates: 2,
  similesPer1000Words: 9,
  repeatedNgramMinCount: 3,
  repeatedNgramSize: 4,
  unexplainedTermWindow: 220,
};

function resolveThresholds(options: ProseQualityOptions): ProseQualityThresholds {
  return { ...DEFAULT_PROSE_THRESHOLDS, ...options.thresholds };
}

function perThousand(count: number, words: number): number {
  if (words <= 0) return 0;
  return Math.round((count / words) * 1000 * 10) / 10;
}

function topNgrams(ngrams: RepeatedNgram[], limit = 5): RepeatedNgram[] {
  return ngrams.slice(0, limit);
}

function describeNgrams(ngrams: RepeatedNgram[]): string {
  const top = topNgrams(ngrams, 3)
    .map(item => `«${item.text}» ×${item.count}`)
    .join(', ');
  return top || '—';
}

/**
 * Отчёт по одной главе.
 *
 * Порядок замечаний фиксирован: сначала то, что видит читатель в первой фразе,
 * затем сенсорика, затем повторы и финал. Так отчёт читается как правка, а не
 * как список случайных метрик.
 */
export function buildProseQualityReport(
  text: string,
  options: ProseQualityOptions = {}
): ProseQualityReport {
  const thresholds = resolveThresholds(options);
  const words = countWords(text);
  const sentences = splitSentences(text).length;
  const smellMarkers = countSmellMarkers(text);
  const smellTemplates = countSmellTemplates(text);
  const similes = countSimiles(text);
  const repeatedNgrams = findRepeatedNgrams(
    text,
    thresholds.repeatedNgramSize,
    thresholds.repeatedNgramMinCount
  );

  const metrics = {
    words,
    sentences,
    smellMarkers,
    smellTemplates,
    similes,
    similesPer1000Words: perThousand(similes, words),
    smellMarkersPer1000Words: perThousand(smellMarkers, words),
    repeatedNgrams,
  };

  const issues: ProseIssue[] = [];
  const opening = findAbstractOpening(text);
  if (opening) {
    issues.push({
      kind: 'abstract-opening',
      severity: 'P0',
      message:
        'Глава начинается с абстрактного понятия, а не с героя, действия или места. Читатель ещё не знает, за кем следить.',
      quote: opening.quote,
      start: opening.start,
      end: opening.end,
    });
  }

  const firstSmell = findFirstSmellTemplate(text);
  const sensoryOverload =
    metrics.smellMarkersPer1000Words >= thresholds.smellMarkersPer1000Words ||
    smellTemplates >= thresholds.smellTemplates;
  if (sensoryOverload) {
    issues.push({
      kind: 'sensory-overload',
      severity: 'P1',
      message: `Сенсорных маркеров запаха ${smellMarkers} на ${words} слов; это выше бюджета. Один-два образа на сцену сильнее, чем серия.`,
      quote: firstSmell?.quote,
      start: firstSmell?.start,
      end: firstSmell?.end,
      count: smellMarkers,
    });
  }

  if (smellTemplates >= thresholds.smellTemplates) {
    issues.push({
      kind: 'smell-template',
      severity: 'P1',
      message: `Конструкция «пахло … и …» повторяется ${smellTemplates} раз. Это шаблон, а не наблюдение.`,
      quote: firstSmell?.quote,
      start: firstSmell?.start,
      end: firstSmell?.end,
      count: smellTemplates,
    });
  }

  if (metrics.similesPer1000Words >= thresholds.similesPer1000Words) {
    issues.push({
      kind: 'simile-density',
      severity: 'P1',
      message: `Сравнений ${similes} на ${words} слов (${metrics.similesPer1000Words} на 1 000). Плотность выше бюджета: сравнения перестают быть заметными.`,
      count: similes,
    });
  }

  if (repeatedNgrams.length > 0) {
    issues.push({
      kind: 'repeated-ngram',
      severity: 'P2',
      message: `Повторяющиеся n-граммы: ${describeNgrams(repeatedNgrams)}. Проверьте, это рефрен или привычка.`,
      count: repeatedNgrams.length,
    });
  }

  for (const term of findUnexplainedTerms(
    text,
    options.terms ?? [],
    thresholds.unexplainedTermWindow
  )) {
    issues.push({
      kind: 'unexplained-term',
      severity: 'P1',
      message: `Термин «${term.term}» употреблён без опоры: читатель не понимает, что это значит в мире.`,
      quote: term.quote,
      start: term.start,
      end: term.end,
    });
  }

  const ending = findClicheEnding(text);
  if (ending) {
    issues.push({
      kind: 'cliche-ending',
      severity: 'P1',
      message:
        'Финал главы держится на декоративном сравнении с телом/природой/предметом. Последняя строка должна менять сцену или выбор, а не украшать её.',
      quote: ending.quote,
      start: ending.start,
      end: ending.end,
    });
  }

  return { metrics, issues };
}

function emptyMetrics(): ProseQualityReport['metrics'] {
  return {
    words: 0,
    sentences: 0,
    smellMarkers: 0,
    smellTemplates: 0,
    similes: 0,
    similesPer1000Words: 0,
    smellMarkersPer1000Words: 0,
    repeatedNgrams: [],
  };
}

/**
 * Отчёт по книге: сумма глав плюс повторы, которые видно только на расстоянии.
 *
 * Повторы считаются по каждой главе отдельно и складываются: n-грамма не
 * должна «склеиваться» через границу глав. Замечания глав получают `chapterId`,
 * чтобы UI мог открыть нужную главу.
 */
export function buildBookProseQualityReport(
  chapters: ProseChapterInput[],
  options: ProseQualityOptions = {}
): BookProseQualityReport {
  if (chapters.length === 0) {
    return { metrics: emptyMetrics(), issues: [], chapters: [] };
  }

  const thresholds = resolveThresholds(options);
  const chapterReports = chapters.map(chapter => ({
    id: chapter.id,
    title: chapter.title,
    report: buildProseQualityReport(chapter.text, options),
  }));

  const totals = chapterReports.reduce(
    (sum, chapter) => ({
      words: sum.words + chapter.report.metrics.words,
      sentences: sum.sentences + chapter.report.metrics.sentences,
      smellMarkers: sum.smellMarkers + chapter.report.metrics.smellMarkers,
      smellTemplates: sum.smellTemplates + chapter.report.metrics.smellTemplates,
      similes: sum.similes + chapter.report.metrics.similes,
    }),
    { words: 0, sentences: 0, smellMarkers: 0, smellTemplates: 0, similes: 0 }
  );

  const combinedNgrams = new Map<string, number>();
  for (const chapter of chapters) {
    for (const [gram, count] of buildNgramCounts(chapter.text, thresholds.repeatedNgramSize)) {
      combinedNgrams.set(gram, (combinedNgrams.get(gram) ?? 0) + count);
    }
  }

  const repeatedNgrams = [...combinedNgrams.entries()]
    .filter(([, count]) => count >= Math.max(thresholds.repeatedNgramMinCount, 3))
    .map(([textValue, count]) => ({ text: textValue, count }))
    .sort((left, right) => right.count - left.count || left.text.localeCompare(right.text));

  const metrics = {
    ...totals,
    similesPer1000Words: perThousand(totals.similes, totals.words),
    smellMarkersPer1000Words: perThousand(totals.smellMarkers, totals.words),
    repeatedNgrams,
  };

  const issues: ProseIssue[] = [];
  for (const chapter of chapterReports) {
    for (const issue of chapter.report.issues) {
      issues.push({ ...issue, chapterId: chapter.id, chapterTitle: chapter.title });
    }
  }

  if (repeatedNgrams.length > 0) {
    issues.push({
      kind: 'repeated-ngram',
      severity: 'P2',
      message: `Повторяющиеся n-граммы по книге: ${describeNgrams(repeatedNgrams)}. Проверьте, это канон, рефрен или привычка.`,
      count: repeatedNgrams.length,
    });
  }

  return { metrics, issues, chapters: chapterReports };
}
