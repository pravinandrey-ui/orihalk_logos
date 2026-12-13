/**
 * Образец голоса книги: фрагмент авторского текста, а не описание манеры.
 *
 * Почему фрагмент: «пиши напряжённо, но лирично» — инструкция, которую модель
 * выполняет по-своему. 300–500 знаков живой прозы задают ритм, лексику и
 * длину предложения напрямую. Поле опциональное: старые книги живут без него.
 */
export const VOICE_SAMPLE_MIN = 300;
export const VOICE_SAMPLE_MAX = 1200;

/** Нормализация образца: сохраняет абзацы, убирает хвосты и превышение лимита. */
export function normalizeVoiceSample(raw: string | null | undefined): string | undefined {
  const text = (raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return undefined;
  return text.slice(0, VOICE_SAMPLE_MAX).trim();
}

/** Блок промпта; пустой/короткий образец блока не создаёт. */
export function buildVoiceSampleBlock(sample: string | null | undefined): string {
  const text = normalizeVoiceSample(sample);
  if (!text) return '';
  return [
    '[ОБРАЗЕЦ ГОЛОСА]',
    text,
    'Это фрагмент авторского текста. Держи его ритм, длину предложения и лексику; не пересказывай образец и не копируй его события.',
  ].join('\n');
}

/** Измеримые признаки голоса: ритм, длина фраз, доля диалога, разнообразие лексики. */
export interface VoiceMetrics {
  /** Средняя длина предложения в словах. */
  avgSentenceLength: number;
  /** Разброс длины предложений: ровный ритм → низкий. */
  sentenceVariation: number;
  /** Доля слов в репликах диалога (0..1). */
  dialogueRatio: number;
  /** Type-token ratio по первым 100 словам (0..1), чтобы длина не искажала. */
  lexicalDiversity: number;
  words: number;
  sentences: number;
}

export interface VoiceDrift {
  kind: 'sentence-length' | 'rhythm' | 'dialogue' | 'lexical';
  message: string;
  sampleValue: number;
  textValue: number;
}

export interface VoiceDriftReport {
  metrics: VoiceMetrics;
  drift: VoiceDrift[];
}

const WORD_RE = /[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu;
const SENTENCE_SPLIT_RE = /[.!?…]+(?=\s|$)/u;

function wordsOf(text: string): string[] {
  return text.match(WORD_RE) ?? [];
}

/** Реплика — абзац/строка, начинающаяся с тире или кавычки, либо текст в кавычках. */
function dialogueWords(text: string): number {
  let total = 0;
  for (const line of text.split(/\n+/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^[—–-]\s/.test(trimmed) || /^[«"“]/.test(trimmed)) {
      total += wordsOf(trimmed).length;
    }
  }
  return total;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Метрики текста; на очень коротком фрагменте возвращает нули, а не шум. */
export function voiceMetrics(text: string): VoiceMetrics {
  const words = wordsOf(text);
  const sentences = text
    .split(SENTENCE_SPLIT_RE)
    .map(part => part.trim())
    .filter(part => wordsOf(part).length > 0);
  if (words.length < 20 || sentences.length === 0) {
    return {
      avgSentenceLength: 0,
      sentenceVariation: 0,
      dialogueRatio: 0,
      lexicalDiversity: 0,
      words: words.length,
      sentences: sentences.length,
    };
  }
  const lengths = sentences.map(sentence => wordsOf(sentence).length);
  const avg = lengths.reduce((sum, value) => sum + value, 0) / lengths.length;
  const variance =
    lengths.reduce((sum, value) => sum + (value - avg) ** 2, 0) / lengths.length;
  const sampleWords = words.slice(0, 100).map(word => word.toLocaleLowerCase('ru-RU'));
  const unique = new Set(sampleWords).size;
  return {
    avgSentenceLength: round(avg),
    sentenceVariation: round(Math.sqrt(variance)),
    dialogueRatio: round(dialogueWords(text) / words.length),
    lexicalDiversity: round(unique / sampleWords.length),
    words: words.length,
    sentences: sentences.length,
  };
}

/**
 * Сравнение главы с образцом. Пороги мягкие: это подсказка «голос ушёл», а не
 * приговор. На коротком тексте (< 120 слов) или без образца отчёт пуст.
 */
export function detectVoiceDrift(
  sample: string | null | undefined,
  text: string
): VoiceDriftReport {
  const metrics = voiceMetrics(text);
  const sampleMetrics = voiceMetrics(sample ?? '');
  const drift: VoiceDrift[] = [];
  if (sampleMetrics.words < 20 || metrics.words < 120) {
    return { metrics, drift };
  }
  const ratioDiff = Math.abs(metrics.dialogueRatio - sampleMetrics.dialogueRatio);
  if (ratioDiff >= 0.25) {
    drift.push({
      kind: 'dialogue',
      message: `Доля диалога ${Math.round(metrics.dialogueRatio * 100)}% против ${Math.round(
        sampleMetrics.dialogueRatio * 100
      )}% в образце.`,
      sampleValue: sampleMetrics.dialogueRatio,
      textValue: metrics.dialogueRatio,
    });
  }
  const lengthBase = Math.max(sampleMetrics.avgSentenceLength, 1);
  const lengthDiff = Math.abs(metrics.avgSentenceLength - sampleMetrics.avgSentenceLength);
  if (lengthDiff / lengthBase >= 0.4) {
    drift.push({
      kind: 'sentence-length',
      message: `Средняя фраза ${metrics.avgSentenceLength} слов против ${sampleMetrics.avgSentenceLength} в образце.`,
      sampleValue: sampleMetrics.avgSentenceLength,
      textValue: metrics.avgSentenceLength,
    });
  }
  const sampleCv = sampleMetrics.sentenceVariation / Math.max(sampleMetrics.avgSentenceLength, 1);
  const textCv = metrics.sentenceVariation / Math.max(metrics.avgSentenceLength, 1);
  if (Math.abs(textCv - sampleCv) >= 0.25) {
    drift.push({
      kind: 'rhythm',
      message: `Ритм ${Math.round(textCv * 100)}% против ${Math.round(sampleCv * 100)}% в образце: фразы слишком ровные или рваные.`,
      sampleValue: round(sampleCv),
      textValue: round(textCv),
    });
  }
  // TTR зависит от длины: сравниваем только когда у обоих фрагментов хватает
  // слов, иначе короткий образец почти всегда «отличается».
  if (sampleMetrics.words >= 100 && metrics.words >= 200) {
    if (Math.abs(metrics.lexicalDiversity - sampleMetrics.lexicalDiversity) >= 0.15) {
      drift.push({
        kind: 'lexical',
        message: `Лексическое разнообразие ${metrics.lexicalDiversity} против ${sampleMetrics.lexicalDiversity} в образце.`,
        sampleValue: sampleMetrics.lexicalDiversity,
        textValue: metrics.lexicalDiversity,
      });
    }
  }
  return { metrics, drift };
}
