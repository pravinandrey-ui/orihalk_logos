/**
 * Отчёт о качестве прозы: типы.
 *
 * Слой чистый: на вход текст, на выход — метрики и замечания. Ни UI, ни
 * сторы, ни модель здесь не нужны. Это фундамент для Q0/Q3: сначала
 * измеримые симптомы, потом промпты и интерфейс.
 */

export type ProseIssueKind =
  | 'abstract-opening'
  | 'sensory-overload'
  | 'smell-template'
  | 'simile-density'
  | 'repeated-ngram'
  | 'unexplained-term'
  | 'cliche-ending'
  /** Сенсорный маркер рядом с абстрактным существительным. */
  | 'abstract-sensory'
  /** «— смесью A, B и C», где хотя бы один элемент абстрактный. */
  | 'appositive-triad'
  /** «тот самый», «ни с чем не спутаемый», «особенный», «уникальный». */
  | 'double-qualifier'
  /** Больше similePerParagraph сравнений в одном абзаце. */
  | 'paragraph-simile-overload'
  /** `$...$`, `\cup`, `\frac`, `P(A` и подобная формульная нотация. */
  | 'latex-math'
  /** Смесь прошедшего и настоящего времени выше порога. */
  | 'tense-shift'
  /** Плотность канцелярской лексики: подписи, протоколы, папки, журналы. */
  | 'document-density'
  /** Три и более коротких реплик подряд — рубленый диалог. */
  | 'short-reply-run'
  /** Однообразный синтаксис: предложения одной длины и ритма. */
  | 'monotone-syntax'
  /** Механические противопоставления «не просто X, а Y». */
  | 'mechanical-contrast'
  /** Пересказ событий вместо сцены: обобщения и tell-маркеры без действия. */
  | 'retelling';

export type ProseSeverity = 'P0' | 'P1' | 'P2';

/** Якорь на место в тексте: цитата и смещения для будущих комментариев. */
export interface ProseLocation {
  quote: string;
  start: number;
  end: number;
}

export interface ProseIssue {
  kind: ProseIssueKind;
  severity: ProseSeverity;
  message: string;
  /** Цитата, к которой относится замечание. */
  quote?: string;
  /** Смещение начала цитаты в исходном тексте. */
  start?: number;
  /** Смещение конца цитаты в исходном тексте. */
  end?: number;
  /** Сколько раз встретилось (для шаблонов, сравнений, n-грамм). */
  count?: number;
  /** Глава книги — заполняется только в отчёте по книге. */
  chapterId?: string;
  chapterTitle?: string;
}

export interface RepeatedNgram {
  text: string;
  count: number;
}

export interface ProseMetrics {
  words: number;
  sentences: number;
  /** «пахло/запах/аромат/воняло/благоухало» и производные. */
  smellMarkers: number;
  /** Конструкции «пахло … и …» — шаблон, а не просто сенсорика. */
  smellTemplates: number;
  /** Маркеры сравнений: как, словно, будто, точно, похож… */
  similes: number;
  /** Сравнений на 1 000 слов — плотность, а не абсолют. */
  similesPer1000Words: number;
  /** Сенсорных маркеров запаха на 1 000 слов. */
  smellMarkersPer1000Words: number;
  /** Повторяющиеся n-граммы внутри главы. */
  repeatedNgrams: RepeatedNgram[];
  /** Вхождений канцелярской лексики (подписи, протоколы, папки…). */
  documentMarkers: number;
  /** Канцелярских слов на 1 000 слов. */
  documentMarkersPer1000Words: number;
  /** Серий коротких реплик (три и более подряд). */
  shortReplyRuns: number;
}

export interface ProseQualityReport {
  metrics: ProseMetrics;
  issues: ProseIssue[];
}

export interface ProseQualityThresholds {
  /** Порог сенсорных маркеров запаха на 1 000 слов. */
  smellMarkersPer1000Words: number;
  /** Сколько «пахло … и …» считать перегрузом, а не случайностью. */
  smellTemplates: number;
  /** Порог плотности сравнений на 1 000 слов. */
  similesPer1000Words: number;
  /** Минимальное число повторов n-граммы, чтобы о ней сообщать. */
  repeatedNgramMinCount: number;
  /** Длина n-граммы для поиска повторов. */
  repeatedNgramSize: number;
  /** Окно после термина, в котором ищем объяснение. */
  unexplainedTermWindow: number;
  /** Окно в токенах между сенсорным маркером и абстрактным существительным. */
  abstractSensoryWindow?: number;
  /** Сколько сравнений в одном абзаце считать перегрузом. */
  similePerParagraph?: number;
  /** Доля времени меньшинства, при которой сообщаем о смешении времён. */
  tenseShiftRatio?: number;
  /** Порог канцелярских слов на 1 000 слов. */
  documentMarkersPer1000Words?: number;
  /** Сколько коротких реплик подряд считать рубленым диалогом. */
  shortReplyRunThreshold?: number;
}

export interface ProseQualityOptions {
  thresholds?: Partial<ProseQualityThresholds>;
  /**
   * Термины, которые обязаны быть объяснены рядом с первым употреблением.
   * Список приходит из книги/жанра; Q3 добавит сбор терминов, Q0 проверяет
   * механизм на конкретном «продление на неопределённый срок».
   */
  terms?: string[];
  /**
   * Серьёзность `abstract-sensory`. По умолчанию P1; жанр/профиль может
   * поднять до P0 или полностью выключить проверку (`off`).
   */
  abstractSensorySeverity?: 'P0' | 'P1' | 'off';
  /** Серьёзность аппозиции-триады; `off` — жанр разрешает приём. */
  appositiveTriadSeverity?: 'P0' | 'P1' | 'off';
  /** Серьёзность двойного усилителя; `off` — жанр разрешает приём. */
  doubleQualifierSeverity?: 'P0' | 'P1' | 'P2' | 'off';
}

export interface ProseChapterInput {
  id: string;
  title?: string;
  text: string;
}

export interface ProseChapterReport {
  id: string;
  title?: string;
  report: ProseQualityReport;
}

export interface BookProseQualityReport {
  metrics: ProseMetrics;
  issues: ProseIssue[];
  chapters: ProseChapterReport[];
}
