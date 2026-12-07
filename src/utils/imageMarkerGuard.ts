/**
 * Страж иллюстраций и сносок главы.
 *
 * Картинка живёт в тексте маркером `![[img:<assetId>|Подпись]]`
 * (`utils/editorMarkup.ts`), а байты — отдельной записью. Значит модель,
 * переписывающая текст, может молча вычистить маркер: текст останется «чистым»,
 * а иллюстрация исчезнет — и автор увидит это только в экспорте.
 *
 * Поэтому каждый путь, который записывает текст этапа в главу, сверяет число
 * маркеров до и после. Расхождение — не «модель так решила», а дефект: запись в
 * журнал ошибок (`reportError`) и честная подпись в тосте со ссылкой на
 * «Историю версий», где текст ещё цел.
 *
 * Правило в промптах («маркеры сохраняются на месте») остаётся первым рубежом,
 * это — второй: промпт просят, код проверяет.
 */
import { countImageMarkers } from './editorMarkup';
import { countFootnotes } from './footnotes';
import { reportError } from './errorReporter';
import { showInfo } from './toast';

/**
 * Сколько вставок потеряно: `0` — ничего не пропало.
 *
 * Считаем именно потерю, а не любое расхождение: лишний маркер модель выдумать
 * не может (у неё нет id вложения), а вот снять существующий — запросто.
 */
export function lostImageMarkers(
  before: string | null | undefined,
  after: string | null | undefined
): number {
  return Math.max(0, countImageMarkers(before) - countImageMarkers(after));
}

/**
 * Что потерялось: числа по видам маркеров.
 *
 * Сноски считаются по **определениям** (`[^N]: текст`): именно они уходят в
 * выгрузку, поэтому «сносок было 4, стало 2» — факт потери, а не догадка о
 * разметке.
 */
interface LostChapterMarkup {
  images: number;
  footnotes: number;
}

/** Сколько вставок и сносок потеряно при правке текста этапом. */
export function lostChapterMarkup(
  before: string | null | undefined,
  after: string | null | undefined
): LostChapterMarkup {
  return {
    images: lostImageMarkers(before, after),
    footnotes: Math.max(0, countFootnotes(before) - countFootnotes(after)),
  };
}

function describeLostMarkup(
  before: string | null | undefined,
  after: string | null | undefined
): string[] {
  const beforeFootnotes = countFootnotes(before);
  const lost = lostChapterMarkup(before, after);
  const parts: string[] = [];
  if (lost.images > 0) parts.push(`потерял иллюстрации главы: ${lost.images}`);
  if (lost.footnotes > 0) {
    parts.push(
      `потерял сноски главы: было ${beforeFootnotes}, стало ${beforeFootnotes - lost.footnotes}`
    );
  }
  return parts;
}

/**
 * Страж **до** записи: если этап потерял маркеры, текст не применяется вообще.
 *
 * Для непрерывной ревизии это важнее предупреждения после факта: запись уже
 * случилась бы, и автор увидел бы потерю только в экспорте. Ручные правки этот
 * страж не проходят — автор вправе осознанно удалить картинку.
 *
 * @returns `true`, если запись нужно отклонить.
 */
export function guardChapterMarkupBeforeWrite(
  before: string | null | undefined,
  after: string | null | undefined,
  stageLabel: string
): boolean {
  const parts = describeLostMarkup(before, after);
  if (parts.length === 0) return false;
  reportError(new Error(`«${stageLabel}» ${parts.join(', ')}`), 'chapter-markup', {
    silent: true,
  });
  showInfo(`«${stageLabel}» ${parts.join('; ')}. Правка не применена — текст главы не изменён.`);
  return true;
}

/**
 * Страж всего, что живёт в тексте, но не является прозой: иллюстраций и сносок.
 *
 * Сноска теряется так же тихо, как картинка: модель правит абзац и вместе с ним
 * уносит `[^2]`, а автор замечает это в читалке. Поэтому у этапов, правящих
 * текст, один страж на оба вида, с разными формулировками в предупреждении:
 * ссылка на «Историю версий» одна, а причина потери у иллюстрации и сноски
 * разная.
 *
 * @returns `true`, если что-то пропало.
 */
export function guardChapterMarkup(
  before: string | null | undefined,
  after: string | null | undefined,
  stageLabel: string
): boolean {
  const parts = describeLostMarkup(before, after);
  if (parts.length === 0) return false;

  reportError(new Error(`«${stageLabel}» ${parts.join(', ')}`), 'chapter-markup', {
    silent: true,
  });
  showInfo(
    `«${stageLabel}» ${parts.join('; ')}. Вернуть прежний текст можно в «Истории версий».`
  );
  return true;
}
