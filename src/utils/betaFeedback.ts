/**
 * Служебный блок «Эмоциональная кривая главы» из ответа бета-читателя.
 *
 * Бета-читатель отдаёт один текстовый ответ в три блока: служебная кривая
 * (`Начало:` / `Середина:` / `Конец:`), «Что работает» и «Замечания». Кривая
 * нужна только для чтения в UI, похвала — тоже (она не дефект): в «паспорт
 * правок» для Reviser едут **только** замечания. Иначе ревизия правила то, что
 * читателю понравилось.
 */
interface EmotionalCurve {
  beginning: string;
  middle: string;
  end: string;
}

/** Заголовок блока кривой (в квадратных скобках или без). */
const CURVE_HEADER_RE = /^\[?\s*эмоциональная\s+кривая\s+главы\s*\]?\s*:?$/i;
/** Заголовок блока похвалы. */
const WORKS_HEADER_RE = /^\[?\s*что\s+работает\s*\]?\s*:?$/i;
/** Заголовок блока замечаний. */
const REMARKS_HEADER_RE = /^\[?\s*замечания\s*\]?\s*:?$/i;
/** Любой служебный заголовок блока: «[ЧТО-ТО]». */
const ANY_HEADER_RE = /^\[[^\]]+\]\s*:?$/;

/** Строка кривой: необязательный маркер списка/акцент, метка и текст после «:». */
function matchCurveLine(line: string): { key: keyof EmotionalCurve; value: string } | null {
  const cleaned = line
    .replace(/^\s*(?:[-*•—]|\d+[.)])\s*/, '')
    .replace(/\*{1,3}/g, '')
    .trim();

  const match = cleaned.match(/^(Начало|Середина|Конец)\s*:\s*(.*)$/i);
  if (!match) return null;

  const label = match[1].toLowerCase();
  const key: keyof EmotionalCurve =
    label === 'начало' ? 'beginning' : label === 'середина' ? 'middle' : 'end';
  return { key, value: match[2].trim() };
}

/** Разбирает кривую из ответа бета-читателя. `null` — если блока нет целиком. */
export function parseEmotionalCurve(text: string | null | undefined): EmotionalCurve | null {
  if (!text) return null;

  const found: Partial<EmotionalCurve> = {};
  for (const line of text.split('\n')) {
    const hit = matchCurveLine(line);
    if (hit && !found[hit.key]) found[hit.key] = hit.value;
  }

  if (found.beginning && found.middle && found.end) {
    return { beginning: found.beginning, middle: found.middle, end: found.end };
  }
  return null;
}

/**
 * Убирает блок эмоциональной кривой из текста ответа, оставляя отзыв как есть.
 * Если полного блока нет — текст возвращается без изменений.
 */
export function stripEmotionalCurve(text: string | null | undefined): string {
  if (!text) return '';
  if (!parseEmotionalCurve(text)) return text;

  const kept: string[] = [];
  for (const line of text.split('\n')) {
    const normalized = line.replace(/\*{1,3}/g, '').trim();
    if (CURVE_HEADER_RE.test(normalized)) continue;
    if (matchCurveLine(line)) continue;
    kept.push(line);
  }

  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Нормализация строки для сверки с заголовком блока. */
function normalizeHeaderLine(line: string): string {
  return line.replace(/\*{1,3}/g, '').trim();
}

/**
 * Строки блока под указанным заголовком (без самого заголовка).
 * `null` — блока с таким заголовком в ответе нет вовсе.
 *
 * Конец блока — следующий служебный заголовок `[ЧТО-ТО]` или конец текста.
 */
function sectionLines(text: string, header: RegExp): string[] | null {
  const lines = text.split('\n');
  const start = lines.findIndex(line => header.test(normalizeHeaderLine(line)));
  if (start < 0) return null;
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (ANY_HEADER_RE.test(normalizeHeaderLine(line))) break;
    body.push(line);
  }
  return body;
}

/**
 * Замечания бета-читателя — **только дефекты**.
 *
 * Источник правды: блок `[ЗАМЕЧАНИЯ]`. Похвала из `[ЧТО РАБОТАЕТ]` и кривая в
 * паспорт не попадают: ревизор правит дефекты, а «что работает» он обязан
 * сохранить (это сказано его промптом отдельно).
 *
 * Старый ответ без заголовков читается по-прежнему: нумерованные пункты после
 * кривой. Разделить похвалу и дефекты в плоском списке нечем, поэтому старый
 * формат остаётся как был — новый промпт просит заголовки именно за это.
 */
export function parseBetaRemarks(text: string | null | undefined): string[] {
  if (!text || !text.trim()) return [];

  const block = sectionLines(text, REMARKS_HEADER_RE);
  if (block) {
    const points = parsePoints(block.join('\n'));
    if (points.length > 0) return points;
    // Блок есть, но списком не оформлен — считаем каждую содержательную строку
    // замечанием. Пустой блок — «дефектов нет», а не «отзыв не разобрался».
    return block.map(line => line.trim()).filter(line => line.length > 3);
  }

  return parsePoints(stripEmotionalCurve(text));
}

/**
 * «Что работает» — блок похвалы для чтения в диалоге.
 *
 * Отдельная функция, а не часть `parseBetaRemarks`: это **не** пункты правки.
 * Показать их нужно (автор должен видеть, что держит главу), а в паспорт они не
 * едут — иначе ревизия начинает править то, что читателю понравилось.
 */
export function parseBetaStrengths(text: string | null | undefined): string[] {
  if (!text) return [];
  const block = sectionLines(text, WORKS_HEADER_RE);
  if (!block) return [];
  const points = parsePoints(block.join('\n'));
  return points.length > 0 ? points : block.map(line => line.trim()).filter(line => line.length > 3);
}

/** Нумерованные/маркированные пункты свободного текста. */
function parsePoints(text: string): string[] {
  const points: string[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(?:\(?\d+[.)]|[-*•—])\s+(.*)$/);
    if (match && match[1] && match[1].trim().length > 3) points.push(match[1].trim());
  }
  return points;
}
