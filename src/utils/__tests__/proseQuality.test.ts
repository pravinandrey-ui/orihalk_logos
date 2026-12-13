import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROSE_THRESHOLDS,
  buildBookProseQualityReport,
  buildProseQualityBlock,
  buildProseQualityReport,
  compareProseQuality,
  proseThresholdsForLevel,
} from '../proseQuality';
import { NOVEL_CH1_EXCERPT } from './fixtures/novelCh1';

/**
 * Q0: репро-набор главы 1 «Повтора».
 *
 * Тест фиксирует шесть симптомов, которые автор назвал вручную. Если отчёт
 * перестал их видеть — это регрессия качества, даже если все остальные тесты
 * зелёные.
 */
describe('buildProseQualityReport: глава 1 «Повтора»', () => {
  const report = buildProseQualityReport(NOVEL_CH1_EXCERPT, {
    terms: ['продление на неопределённый срок'],
  });
  const kinds = report.issues.map(issue => issue.kind);

  it('видит абстрактное открытие', () => {
    expect(kinds).toContain('abstract-opening');
    expect(report.issues.find(issue => issue.kind === 'abstract-opening')?.quote).toContain(
      'Предварительное согласие'
    );
  });

  it('видит сенсорный перегруз и шаблон «пахло … и …»', () => {
    expect(report.metrics.smellMarkers).toBeGreaterThanOrEqual(5);
    expect(report.metrics.smellTemplates).toBeGreaterThanOrEqual(3);
    expect(kinds).toContain('sensory-overload');
    expect(kinds).toContain('smell-template');
  });

  it('видит плотность сравнений выше бюджета', () => {
    expect(report.metrics.similesPer1000Words).toBeGreaterThan(
      DEFAULT_PROSE_THRESHOLDS.similesPer1000Words
    );
    expect(kinds).toContain('simile-density');
  });

  it('видит термин без опоры', () => {
    const term = report.issues.find(issue => issue.kind === 'unexplained-term');
    expect(term?.quote).toBe('продление на неопределённый срок');
  });

  it('видит финал-клише', () => {
    const ending = report.issues.find(issue => issue.kind === 'cliche-ending');
    expect(ending?.quote).toContain('как старый шрам под зажившей кожей');
  });

  it('не мутирует исходный текст', () => {
    const source = NOVEL_CH1_EXCERPT;
    buildProseQualityReport(source, { terms: ['продление на неопределённый срок'] });
    expect(source).toBe(NOVEL_CH1_EXCERPT);
  });
});

describe('интенсивность проверки прозы', () => {
  it('строгий уровень ниже сбалансированного, выключенный — выше', () => {
    const strict = proseThresholdsForLevel('strict');
    const balanced = proseThresholdsForLevel('balanced');
    const off = proseThresholdsForLevel('off');
    expect(strict.similesPer1000Words).toBeLessThan(balanced.similesPer1000Words);
    expect(off.similesPer1000Words).toBeGreaterThan(balanced.similesPer1000Words);
    expect(strict.smellTemplates).toBeLessThan(balanced.smellTemplates);
    expect(off.smellTemplates).toBeGreaterThan(balanced.smellTemplates);
  });
});

describe('compareProseQuality: гейт симптомов', () => {
  it('видит ухудшение: ревизия добавила финал-клише', () => {
    const clean = 'Она вошла в комнату. Он поднял глаза.';
    const worse = `${clean} Тишина повисла, как старый шрам под зажившей кожей.`;
    const delta = compareProseQuality(clean, worse);
    expect(delta.afterIssues).toBeGreaterThan(delta.beforeIssues);
    expect(delta.worse).toBe(true);
    expect(delta.improved).toBe(false);
  });

  it('тот же текст не считается ни лучше, ни хуже', () => {
    const delta = compareProseQuality(NOVEL_CH1_EXCERPT, NOVEL_CH1_EXCERPT);
    expect(delta.worse).toBe(false);
    expect(delta.improved).toBe(false);
    expect(delta.afterIssues).toBe(delta.beforeIssues);
  });
});

describe('buildProseQualityBlock: блок промпта', () => {
  it('собирает симптомы по группам и цитатам', () => {
    const block = buildProseQualityBlock(NOVEL_CH1_EXCERPT, {
      terms: ['продление на неопределённый срок'],
      audience: 'critic',
    });
    expect(block).toContain('[КАЧЕСТВО ПРОЗЫ');
    expect(block).toContain('Открытие:');
    expect(block).toContain('Сенсорный перегруз:');
    expect(block).toContain('Финал:');
    expect(block).toContain('продление на неопределённый срок');
  });

  it('для ревизора запрещает новые сравнения, для критика — просит подтвердить', () => {
    const critic = buildProseQualityBlock(NOVEL_CH1_EXCERPT, { audience: 'critic' });
    const reviser = buildProseQualityBlock(NOVEL_CH1_EXCERPT, { audience: 'reviser' });
    expect(critic).toContain('подтверди');
    expect(reviser).toContain('Не добавляй новых сравнений');
  });

  it('чистый текст блока не создаёт', () => {
    expect(buildProseQualityBlock('Она вошла. Он поднял глаза.')).toBe('');
    expect(buildProseQualityBlock('   ')).toBe('');
  });
});

describe('buildProseQualityReport: границы', () => {
  it('пустой текст — пустые метрики и замечания', () => {
    const report = buildProseQualityReport('');

    expect(report.metrics.words).toBe(0);
    expect(report.metrics.similesPer1000Words).toBe(0);
    expect(report.issues).toEqual([]);
  });

  it('обычный авторский текст не получает сенсорных замечаний', () => {
    const report = buildProseQualityReport(
      'Вера вошла в комнату и села у окна. Слава спал. Она положила папку на стол и долго смотрела на дверь.'
    );

    expect(report.issues.map(issue => issue.kind)).not.toContain('sensory-overload');
    expect(report.issues.map(issue => issue.kind)).not.toContain('smell-template');
  });

  it('порог можно поднять и тем самым выключить замечание', () => {
    const report = buildProseQualityReport(NOVEL_CH1_EXCERPT, {
      thresholds: {
        smellMarkersPer1000Words: 100,
        smellTemplates: 100,
        similesPer1000Words: 100,
      },
    });

    expect(report.issues.map(issue => issue.kind)).not.toContain('sensory-overload');
    expect(report.issues.map(issue => issue.kind)).not.toContain('smell-template');
    expect(report.issues.map(issue => issue.kind)).not.toContain('simile-density');
  });
});

describe('buildBookProseQualityReport', () => {
  it('складывает метрики глав и находит повтор, который виден только по книге', () => {
    const repeated = 'Вера медленно открыла тяжёлую дверь. ';
    const report = buildBookProseQualityReport([
      { id: 'ch-1', title: 'Первая', text: repeated.repeat(2) },
      { id: 'ch-2', title: 'Вторая', text: repeated.repeat(1) },
    ]);

    expect(report.metrics.words).toBeGreaterThan(0);
    expect(report.metrics.repeatedNgrams.some(item => item.count >= 3)).toBe(true);
    expect(report.issues.some(issue => issue.kind === 'repeated-ngram')).toBe(true);
  });

  it('переносит замечания главы с её id', () => {
    const report = buildBookProseQualityReport([
      { id: 'ch-1', title: 'Ночь', text: NOVEL_CH1_EXCERPT },
    ]);
    const opening = report.issues.find(issue => issue.kind === 'abstract-opening');

    expect(opening?.chapterId).toBe('ch-1');
    expect(opening?.chapterTitle).toBe('Ночь');
  });

  it('пустая книга — пустой отчёт', () => {
    expect(buildBookProseQualityReport([])).toEqual({
      metrics: {
        words: 0,
        sentences: 0,
        smellMarkers: 0,
        smellTemplates: 0,
        similes: 0,
        similesPer1000Words: 0,
        smellMarkersPer1000Words: 0,
        repeatedNgrams: [],
      },
      issues: [],
      chapters: [],
    });
  });
});
