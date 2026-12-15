import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROSE_THRESHOLDS,
  buildBookProseQualityReport,
  buildProseQualityBlock,
  buildProseQualityReport,
  compareProseQuality,
  detectTenseShift,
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
    const report = buildBookProseQualityReport([]);
    expect(report.issues).toEqual([]);
    expect(report.chapters).toEqual([]);
    expect(report.metrics.words).toBe(0);
    expect(report.metrics.repeatedNgrams).toEqual([]);
    expect(report.metrics.documentMarkers).toBe(0);
    expect(report.metrics.shortReplyRuns).toBe(0);
  });
});

describe('buildProseQualityReport: новые детекторы P0-4', () => {
  const BAD_SENSORY_PHRASE =
    'Кухня на Полевой, 44, пахла остывшим чаем и тем специфическим, ни с чем не спутаемым запахом усталости — смесью линолеума, чужой пыли и надежды, что завтра будет лучше.';
  const GOOD_SENSORY_PHRASE =
    'Кухня пахла остывшим чаем и мокрой тряпкой. На столе лежала стопка тетрадей, у чашки был отбит край.';

  it('перегруженная фраза даёт abstract-sensory + appositive-triad + double-qualifier', () => {
    const report = buildProseQualityReport(BAD_SENSORY_PHRASE);
    const kinds = report.issues.map(issue => issue.kind);

    expect(kinds).toContain('abstract-sensory');
    expect(kinds).toContain('appositive-triad');
    expect(kinds).toContain('double-qualifier');

    const sensory = report.issues.find(issue => issue.kind === 'abstract-sensory');
    expect(sensory?.severity).toBe('P1');
    expect(sensory?.quote).toContain('запахом усталости');
    expect(sensory?.quote?.startsWith('Кухня на Полевой')).toBe(true);

    const triad = report.issues.find(issue => issue.kind === 'appositive-triad');
    expect(triad?.quote).toContain('смесью линолеума, чужой пыли и надежды');

    const qualifier = report.issues.find(issue => issue.kind === 'double-qualifier');
    expect(qualifier?.quote).toContain('ни с чем не спутаемым');
    expect(qualifier?.severity).toBe('P2');
  });

  it('жанр может выключить триаду и поднять усилитель', () => {
    const report = buildProseQualityReport(BAD_SENSORY_PHRASE, {
      appositiveTriadSeverity: 'off',
      doubleQualifierSeverity: 'P0',
    });
    const kinds = report.issues.map(issue => issue.kind);
    expect(kinds).not.toContain('appositive-triad');
    expect(report.issues.find(issue => issue.kind === 'double-qualifier')?.severity).toBe('P0');
  });

  it('исправленная фраза не даёт новых замечаний', () => {
    const report = buildProseQualityReport(GOOD_SENSORY_PHRASE);
    const kinds = report.issues.map(issue => issue.kind);

    expect(kinds).not.toContain('abstract-sensory');
    expect(kinds).not.toContain('appositive-triad');
    expect(kinds).not.toContain('double-qualifier');
    expect(kinds).not.toContain('paragraph-simile-overload');
    expect(kinds).not.toContain('latex-math');
    expect(kinds).not.toContain('tense-shift');
  });

  it('options поднимают abstract-sensory до P0 или выключают его', () => {
    const strict = buildProseQualityReport(BAD_SENSORY_PHRASE, {
      abstractSensorySeverity: 'P0',
    });
    const off = buildProseQualityReport(BAD_SENSORY_PHRASE, {
      abstractSensorySeverity: 'off',
    });

    expect(strict.issues.find(issue => issue.kind === 'abstract-sensory')?.severity).toBe('P0');
    expect(off.issues.map(issue => issue.kind)).not.toContain('abstract-sensory');
    // Остальные детекторы при `off` продолжают работать.
    expect(off.issues.map(issue => issue.kind)).toContain('appositive-triad');
  });

  it('два сравнения в абзаце дают paragraph-simile-overload', () => {
    const overloaded = buildProseQualityReport('Он вошёл, как тень, и сел, как гость, у окна.');
    const single = buildProseQualityReport('Он вошёл, как тень, и сел у окна.');

    expect(overloaded.issues.map(issue => issue.kind)).toContain('paragraph-simile-overload');
    expect(single.issues.map(issue => issue.kind)).not.toContain('paragraph-simile-overload');
  });

  it('формула $P(A \\cup B)$ даёт latex-math с серьёзностью P0', () => {
    const text = String.raw`Подстановка $P(A \cup B)$ дала ответ.`;
    const issue = buildProseQualityReport(text).issues.find(item => item.kind === 'latex-math');

    expect(issue).toBeDefined();
    expect(issue?.severity).toBe('P0');
    expect(issue?.quote).toContain('P(A');
  });

  it('обычный текст в прошедшем времени не даёт tense-shift', () => {
    const past =
      'Она вошла в комнату и села у окна. Он поднял глаза и посмотрел на неё. Она положила папку на стол и вышла.';

    expect(detectTenseShift(past)).toBeNull();
    expect(buildProseQualityReport(past).issues.map(issue => issue.kind)).not.toContain(
      'tense-shift'
    );
  });

  it('сильное смешение времён даёт tense-shift с цитатой настоящего времени', () => {
    const mixed =
      'Она вошла в комнату. Он сел у окна. Она смотрит на дверь. Он пишет письмо.';
    const info = detectTenseShift(mixed);

    expect(info).not.toBeNull();
    expect(info?.dominant).toBe('past');
    expect(info?.quote).toBe('Она смотрит на дверь.');

    const issue = buildProseQualityReport(mixed).issues.find(item => item.kind === 'tense-shift');
    expect(issue?.severity).toBe('P1');
    expect(issue?.quote).toContain('смотрит');
  });

  it('блок промпта показывает новые группы', () => {
    const block = buildProseQualityBlock(BAD_SENSORY_PHRASE);

    expect(block).toContain('Сенсорная абстракция:');
    expect(block).toContain('Аппозиции-триады:');
    expect(block).toContain('Двойные усилители:');
  });
});

describe('buildProseQualityReport: канцелярщина и рубленый диалог', () => {
  it('ловит плотность подписей/протоколов', () => {
    const text =
      '— Подпишите. — Нет. — Подпишите. — Нет. '.repeat(8) +
      'подпись протокол папка бланк архив реестр допуск журнал опись фонд квитанция '.repeat(4);
    const report = buildProseQualityReport(text);
    expect(report.issues.some(issue => issue.kind === 'document-density')).toBe(true);
  });

  it('ловит рубленый диалог из коротких реплик', () => {
    const text = '— Идём.\n— Нет.\n— Идём.\n— Нет.\n— Идём.\n';
    const report = buildProseQualityReport(text);
    expect(report.issues.some(issue => issue.kind === 'short-reply-run')).toBe(true);
    expect(report.metrics.shortReplyRuns).toBeGreaterThan(0);
  });

  it('отличает пустую строку между репликами от перебивки действием', () => {
    const dialogue = '— Куда?\n\n— Домой.\n\n— Когда?';
    expect(buildProseQualityReport(dialogue).metrics.shortReplyRuns).toBe(1);
    const scene = dialogue.replace('— Когда?', 'Она застегнула пальто.\n\n— Когда?');
    expect(buildProseQualityReport(scene).metrics.shortReplyRuns).toBe(0);
  });
});

describe('buildProseQualityReport: ритм, шаблоны и пересказ', () => {
  it('ловит однообразный синтаксис по одинаковой длине предложений', () => {
    const monotone =
      'Он вошёл в тёмный дом. Она вышла в старый сад. Они сели за стол. Потом встали с мест. Потом снова сели. И снова встали.';
    const varied =
      'Он вошёл. В тёмном доме пахло сыростью и старой бумагой, а на столе лежало письмо без обратного адреса. Она вышла в сад — медленно, будто боялась собственных шагов.';
    const issue = buildProseQualityReport(monotone).issues.find(
      item => item.kind === 'monotone-syntax'
    );
    expect(issue?.severity).toBe('P2');
    expect(buildProseQualityReport(varied).issues.map(item => item.kind)).not.toContain(
      'monotone-syntax'
    );
  });

  it('ловит механическое противопоставление «не просто X, а Y»', () => {
    const report = buildProseQualityReport(
      'Это не просто страх, а привычка, которая держит героя крепче долга.'
    );
    const issue = report.issues.find(item => item.kind === 'mechanical-contrast');
    expect(issue?.severity).toBe('P2');
    expect(issue?.quote).toContain('не просто страх');
  });

  it('ловит пересказ вместо сцены по tell-маркерам без прямой речи', () => {
    const retelling =
      'Герой понял, что письмо подделали. В итоге он рассказал обо всём наставнику. После этого они решили ехать в архив. Вскоре выяснилось, что след простыл, а затем он осознал, что доверять нельзя никому. Так события развивались дальше.';
    const issue = buildProseQualityReport(retelling).issues.find(
      item => item.kind === 'retelling'
    );
    expect(issue?.severity).toBe('P1');
    expect(issue?.quote).toBeTruthy();
    const scene =
      '— Ты подделал письмо? — спросил он.\n— Нет, — ответила она и отвернулась.';
    expect(buildProseQualityReport(scene).issues.map(item => item.kind)).not.toContain('retelling');
  });

  it('блок промпта показывает новые группы симптомов', () => {
    const block = buildProseQualityBlock(
      'Это не просто страх, а привычка. ' +
        'Герой понял, что письмо подделали. В итоге он рассказал обо всём. После этого они решили ехать. Вскоре выяснилось, что след простыл, а затем он осознал, что доверять нельзя никому.'
    );
    expect(block).toContain('Противопоставления:');
    expect(block).toContain('Пересказ:');
  });
});
