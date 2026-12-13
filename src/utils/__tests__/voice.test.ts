import { describe, expect, it } from 'vitest';
import {
  VOICE_SAMPLE_MAX,
  VOICE_SAMPLE_MIN,
  buildVoiceSampleBlock,
  detectVoiceDrift,
  normalizeVoiceSample,
  voiceMetrics,
} from '../voice';

describe('образец голоса', () => {
  it('нормализует переводы строк и обрезает пустое', () => {
    expect(normalizeVoiceSample('  Первая строка.\r\n\r\n\r\nВторая.  ')).toBe(
      'Первая строка.\n\nВторая.'
    );
    expect(normalizeVoiceSample('   ')).toBeUndefined();
    expect(normalizeVoiceSample(null)).toBeUndefined();
  });

  it('держит предел длины', () => {
    const long = 'а'.repeat(VOICE_SAMPLE_MAX + 50);
    expect(normalizeVoiceSample(long)).toHaveLength(VOICE_SAMPLE_MAX);
  });

  it('строит блок только при наличии образца', () => {
    expect(buildVoiceSampleBlock('')).toBe('');
    expect(buildVoiceSampleBlock('Короткий образец.')).toContain('[ОБРАЗЕЦ ГОЛОСА]');
    expect(buildVoiceSampleBlock('Короткий образец.')).toContain('не пересказывай образец');
  });

  it('минимальная рекомендация меньше максимума', () => {
    expect(VOICE_SAMPLE_MIN).toBeLessThan(VOICE_SAMPLE_MAX);
  });

  it('считает метрики и молчит на коротком тексте', () => {
    const metrics = voiceMetrics(
      'Он вошёл. Свет дрожал на воде, и ветер трогал стекло. Потом всё стихло, и он услышал шаги. Он стоял у окна и смотрел, как гаснет день.'
    );
    expect(metrics.words).toBeGreaterThan(10);
    expect(metrics.avgSentenceLength).toBeGreaterThan(0);
    expect(voiceMetrics('Коротко.').avgSentenceLength).toBe(0);
  });

  it('ловит дрейф длины фраз и доли диалога', () => {
    const sample =
      'Он вошёл в комнату и остановился. Свет дрожал на воде, а ветер трогал стекло. Потом всё стихло, и он услышал шаги.';
    const longMonologue =
      'Он вошёл в комнату и сразу же принялся вспоминать всё, что случилось за последние годы, потому что память цеплялась за мелочи и не отпускала его, и он стоял, смотрел на воду за окном и думал о том, как странно устроена жизнь, как много в ней случайных встреч и как мало времени остаётся на главное. ' +
      'Он думал о брате, о море, о матери, о городе, в котором вырос, и о том, что никогда не вернётся туда, где был счастлив. '.repeat(4);
    const report = detectVoiceDrift(sample, longMonologue);
    expect(report.drift.some(item => item.kind === 'sentence-length')).toBe(true);
  });

  it('без образца или на короткой главе дрейфа нет', () => {
    expect(detectVoiceDrift('', 'Текст.'.repeat(200)).drift).toEqual([]);
    expect(detectVoiceDrift('Образец. '.repeat(20), 'Короткая глава.').drift).toEqual([]);
  });
});
