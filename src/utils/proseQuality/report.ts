import {
  buildNgramCounts,
  countSimiles,
  countSmellMarkers,
  countSmellTemplates,
  countWords,
  detectTenseShift,
  findAbstractOpening,
  findAbstractSensory,
  findAppositiveTriads,
  findClicheEnding,
  countDocumentMarkers,
  findDoubleQualifiers,
  findFirstSmellTemplate,
  findShortReplyRuns,
  findLatexMath,
  findMechanicalContrasts,
  findMonotoneSyntax,
  findRepeatedNgrams,
  findRetelling,
  findSimileOverloadedParagraphs,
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
  documentMarkersPer1000Words: 20,
  shortReplyRunThreshold: 5,
  unexplainedTermWindow: 220,
  abstractSensoryWindow: 8,
  similePerParagraph: 1,
  tenseShiftRatio: 0.25,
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
  const documentMarkers = countDocumentMarkers(text);
  const shortReplyRuns = findShortReplyRuns(
    text,
    thresholds.shortReplyRunThreshold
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
    documentMarkers,
    documentMarkersPer1000Words: perThousand(documentMarkers, words),
    shortReplyRuns: shortReplyRuns.length,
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

  if (metrics.documentMarkersPer1000Words >= (thresholds.documentMarkersPer1000Words ?? 20)) {
    issues.push({
      kind: 'document-density',
      severity: 'P1',
      message: `Канцелярских слов ${documentMarkers} на ${words} слов (${metrics.documentMarkersPer1000Words} на 1 000). Сцена держится на документах и подписях, а не на конфликте.`,
      count: documentMarkers,
    });
  }

  if (shortReplyRuns.length > 0) {
    issues.push({
      kind: 'short-reply-run',
      severity: 'P1',
      message: `Рубленый диалог: ${shortReplyRuns.length} серий из коротких реплик подряд. Один развёрнутый ответ с паузой сильнее трёх коротких.`,
      quote: shortReplyRuns[0].quote,
      start: shortReplyRuns[0].start,
      end: shortReplyRuns[0].end,
      count: shortReplyRuns.length,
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

  // Новые детекторы P0-4. Жанр управляет только серьёзностью и порогами —
  // сами признаки остаются общими для всех профилей.
  const abstractSensorySeverity = options.abstractSensorySeverity ?? 'P1';
  if (abstractSensorySeverity !== 'off') {
    for (const location of findAbstractSensory(text, thresholds.abstractSensoryWindow)) {
      issues.push({
        kind: 'abstract-sensory',
        severity: abstractSensorySeverity,
        message:
          'Сенсорный образ описан абстрактным понятием. Запах/вкус/звук должен вести к физической детали, а не к «усталости» или «надежде».',
        quote: location.quote,
        start: location.start,
        end: location.end,
      });
    }
  }

  const appositiveSeverity = options.appositiveTriadSeverity ?? 'P1';
  if (appositiveSeverity !== 'off') {
    for (const location of findAppositiveTriads(text)) {
      issues.push({
        kind: 'appositive-triad',
        severity: appositiveSeverity,
        message:
          'Аппозиция «— смесь/сочетание … A, B и C» перегружена и содержит абстракцию. Разбейте её на конкретные наблюдаемые детали.',
        quote: location.quote,
        start: location.start,
        end: location.end,
      });
    }
  }

  const doubleQualifierSeverity = options.doubleQualifierSeverity ?? 'P2';
  if (doubleQualifierSeverity !== 'off') {
    for (const location of findDoubleQualifiers(text)) {
      issues.push({
        kind: 'double-qualifier',
        severity: doubleQualifierSeverity,
        message:
          'Двойной усилитель («тот самый», «ни с чем не спутаемый», «особенный», «уникальный») не заменяет точную деталь. Оставьте одно определение или покажите признак.',
        quote: location.quote,
        start: location.start,
        end: location.end,
      });
    }
  }

  for (const location of findSimileOverloadedParagraphs(text, thresholds.similePerParagraph)) {
    issues.push({
      kind: 'paragraph-simile-overload',
      severity: 'P1',
      message: `В абзаце больше ${thresholds.similePerParagraph} сравнения. Сравнения в одном абзаце спорят друг с другом — оставьте одно самое точное.`,
      quote: location.quote,
      start: location.start,
      end: location.end,
    });
  }

  for (const location of findLatexMath(text)) {
    issues.push({
      kind: 'latex-math',
      severity: 'P0',
      message:
        'В прозе формульная нотация ($...$, \\cup, \\frac, P(A …)). Перепишите словами или вынесите в приложение.',
      quote: location.quote,
      start: location.start,
      end: location.end,
    });
  }

  const tenseShift = detectTenseShift(text, thresholds.tenseShiftRatio);
  if (tenseShift) {
    const share = Math.round(tenseShift.ratio * 100);
    issues.push({
      kind: 'tense-shift',
      severity: 'P1',
      message: `Доминирующее время — ${tenseShift.dominant === 'past' ? 'прошедшее' : 'настоящее'}, но форм другого времени ${share}%. Проверьте, не сбилось ли время повествования.`,
      quote: tenseShift.quote,
      start: tenseShift.start,
      end: tenseShift.end,
    });
  }

  const monotone = findMonotoneSyntax(text);
  if (monotone) {
    issues.push({
      kind: 'monotone-syntax',
      severity: 'P2',
      message:
        'Однообразный синтаксис: предложения почти одной длины. Разбейте ритм — длинная фраза, короткая, пауза.',
      quote: monotone.quote,
      start: monotone.start,
      end: monotone.end,
    });
  }

  const contrasts = findMechanicalContrasts(text);
  if (contrasts.length > 0) {
    issues.push({
      kind: 'mechanical-contrast',
      severity: 'P2',
      message:
        'Механическое противопоставление «не X, а Y» звучит как шаблон. Покажите разницу действием или деталью.',
      quote: contrasts[0].quote,
      start: contrasts[0].start,
      end: contrasts[0].end,
      count: contrasts.length,
    });
  }

  const retelling = findRetelling(text);
  if (retelling) {
    issues.push({
      kind: 'retelling',
      severity: 'P1',
      message:
        'Пересказ вместо сцены: глава сообщает итоги и выводы, но не показывает действие и речь. Разверните ключевой момент в сцену.',
      quote: retelling.quote,
      start: retelling.start,
      end: retelling.end,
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
    documentMarkers: 0,
    documentMarkersPer1000Words: 0,
    shortReplyRuns: 0,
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
      documentMarkers: sum.documentMarkers + chapter.report.metrics.documentMarkers,
      shortReplyRuns: sum.shortReplyRuns + chapter.report.metrics.shortReplyRuns,
    }),
    {
      words: 0,
      sentences: 0,
      smellMarkers: 0,
      smellTemplates: 0,
      similes: 0,
      documentMarkers: 0,
      shortReplyRuns: 0,
    }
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
    documentMarkersPer1000Words: perThousand(totals.documentMarkers, totals.words),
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
