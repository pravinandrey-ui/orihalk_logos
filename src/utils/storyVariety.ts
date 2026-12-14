/**
 * Разнообразие плана: детерминированные проверки, которые не дают одной идее
 * «обсасываться» и не позволяют герою бесконечно что-то подписывать.
 *
 * Слой читает планы глав/томов и возвращает предупреждения; он не зовёт модель.
 * Пороги — именованные константы: их можно подкрутить без правки логики.
 */
import type { SeriesPlan, SeriesChapterPlan } from './bookSeries';
import { BEATS } from '../types/story';

/** Столько одинаковых битов подряд — уже предупреждение. */
export const MAX_REPEATED_BEAT_RUN = 3;

/** Больше этого числа «документальных» сцен на том — предупреждение. */
export const MAX_DOCUMENT_SCENES_PER_VOLUME = 6;

/** Плотность ключевых слов на 1 000 слов плана; выше — однообразно. */
export const MAX_KEYWORD_DENSITY = 24;

/** Слова-маркеры «бюрократического» плана. */
export const BUREAUCRATIC_KEYWORDS = [
  'подпис',
  'протокол',
  'архив',
  'реестр',
  'журнал',
  'папк',
  'бланк',
  'допуск',
  'фонд',
  'опись',
  'квитанц',
];

/** Шаблон, который модель размножает: «пришёл — показали бумагу — подписал». */
const DOCUMENT_TEMPLATE =
  /(приход|приш|получ|требу|сверя|ищет|забирает)[^.]{0,80}(документ|журнал|папк|протокол|бланк|архив|реестр)/i;

function normalizedBeat(beat?: string): string {
  return (beat || '').trim().toLowerCase();
}

/** Уникальное действие сравнивается без регистра и лишних пробелов. */
function normalizedAction(action?: string): string {
  return (action || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export interface VarietyWarning {
  kind:
    | 'missing-beat'
    | 'unknown-beat'
    | 'repeated-beat'
    | 'keyword-density'
    | 'document-template'
    | 'missing-unique'
    | 'repeated-unique';
  message: string;
  volume?: number;
  chapter?: number;
}

/** Проверки одного тома. `volumeIndex` — 1-based для текста сообщения. */
export function chapterVarietyWarnings(
  chapters: SeriesChapterPlan[],
  volumeIndex: number
): VarietyWarning[] {
  const warnings: VarietyWarning[] = [];

  // Биты: без типа и без уникального действия модель вернётся к шаблону.
  let previousBeat = '';
  /** Длина текущей серии одинаковых валидных битов (включая текущую главу). */
  let run = 0;
  /** Первая глава с этим действием — «уникальное» не должно повторяться в томе. */
  const actionFirstChapter = new Map<string, number>();
  chapters.forEach((chapter, index) => {
    const beat = normalizedBeat(chapter.beat);
    const validBeat = (BEATS as string[]).includes(beat);
    if (!beat) {
      warnings.push({
        kind: 'missing-beat',
        message: `Том ${volumeIndex}, глава ${index + 1}: не задан тип сцены (beat).`,
        volume: volumeIndex,
        chapter: index + 1,
      });
      run = 0;
      previousBeat = '';
    } else if (!validBeat) {
      warnings.push({
        kind: 'unknown-beat',
        message: `Том ${volumeIndex}, глава ${index + 1}: неизвестный бит «${chapter.beat}».`,
        volume: volumeIndex,
        chapter: index + 1,
      });
      run = 0;
      previousBeat = '';
    }
    // Уникальное действие проверяем независимо от бита: иначе глава без бита
    // возвращалась раньше и «уникальность» не проверялась.
    const action = normalizedAction(chapter.uniqueAction);
    if (!action) {
      warnings.push({
        kind: 'missing-unique',
        message: `Том ${volumeIndex}, глава ${index + 1}: не задано уникальное действие.`,
        volume: volumeIndex,
        chapter: index + 1,
      });
    } else {
      const first = actionFirstChapter.get(action);
      if (first !== undefined) {
        warnings.push({
          kind: 'repeated-unique',
          message: `Том ${volumeIndex}, глава ${index + 1}: действие «${chapter.uniqueAction}» уже было в главе ${first}.`,
          volume: volumeIndex,
          chapter: index + 1,
        });
      } else {
        actionFirstChapter.set(action, index + 1);
      }
    }
    if (!validBeat) return;
    // Раньше предупреждение приходило только на четвёртый бит подряд: три
    // одинаковых бита — уже шаблон, и автор должен увидеть его сразу.
    // Одно предупреждение на серию, без дублей на четвёртой и дальше главах.
    run = beat === previousBeat ? run + 1 : 1;
    previousBeat = beat;
    if (run === MAX_REPEATED_BEAT_RUN) {
      warnings.push({
        kind: 'repeated-beat',
        message: `Том ${volumeIndex}: бит «${beat}» повторяется ${run} глав подряд.`,
        volume: volumeIndex,
        chapter: index + 1,
      });
    }
  });

  // Плотность бюрократической лексики по плану тома.
  const text = chapters.map(chapter => chapter.plan).join('\n').toLowerCase();
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words > 0) {
    const hits = BUREAUCRATIC_KEYWORDS.reduce((sum, word) => sum + (text.split(word).length - 1), 0);
    const density = (hits / words) * 1000;
    if (density > MAX_KEYWORD_DENSITY) {
      warnings.push({
        kind: 'keyword-density',
        message: `Том ${volumeIndex}: плотность канцелярских слов ${Math.round(
          density
        )} на 1 000 — план держится на документах, а не на конфликте.`,
        volume: volumeIndex,
      });
    }
  }

  // Шаблон «герой и документ» чаще, чем раз в несколько глав.
  const templateHits = chapters.filter(chapter => DOCUMENT_TEMPLATE.test(chapter.plan)).length;
  if (templateHits > MAX_DOCUMENT_SCENES_PER_VOLUME) {
    warnings.push({
      kind: 'document-template',
      message: `Том ${volumeIndex}: ${templateHits} глав построены на одном ходе «пришёл — документ — подпись».`,
      volume: volumeIndex,
    });
  }

  return warnings;
}

/** Предупреждения по всем томам плана серии. */
export function seriesPlanVarietyWarnings(plan: SeriesPlan): VarietyWarning[] {
  return plan.volumes.flatMap((volume, index) =>
    chapterVarietyWarnings(volume.chapters, index + 1)
  );
}
