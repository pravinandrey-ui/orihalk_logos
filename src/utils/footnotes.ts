/**
 * Сноски главы: разметка, перенумерация и подготовка к выгрузке.
 *
 * Решение по разметке — текстовое и «писательское», как вся авторская разметка
 * проекта:
 *
 * | Смысл            | Синтаксис                        |
 * |------------------|----------------------------------|
 * | Метка в тексте   | `слово[^1]`                      |
 * | Текст сноски     | отдельная строка `[^1]: пояснение` |
 *
 * Почему метка символом, а не полем главы: сноска привязана к **месту** в
 * тексте, а поле потеряло бы место при любой правке абзаца. Почему определения
 * отдельными строками в конце главы: так работает Markdown, и так автор видит
 * весь набор сносок сразу под текстом.
 *
 * Нумерация — по главе, а не по книге: сноска номер 1 в каждой главе своя, это
 * привычно читателю и не требует пересчёта всей книги при вставке.
 * `renumberFootnotes` — единственный способ пересобрать номера: после удаления
 * средней сноски в тексте не должно остаться дыры «1, 3, 4».
 */

export interface Footnote {
  /** Номер в тексте главы (по главе, не по книге). */
  number: number;
  /** Текст сноски без маркера и префикса. */
  text: string;
}

interface ParsedFootnotes {
  /** Тело главы: строки без определений сносок. */
  body: string;
  /** Сноски в порядке следования определений. */
  footnotes: Footnote[];
  /** Номера меток в порядке появления в теле (с повторами). */
  references: number[];
}

/** Строка-определение: `[^1]: текст` (пробел после двоеточия необязателен). */
const FOOTNOTE_DEF = /^\s*\[\^(\d+)\]:[ \t]?(.*)$/;

/** Метка в тексте: `[^1]`. Глобальный — ищем все. */
const FOOTNOTE_REF = /\[\^(\d+)\]/g;

/** Номер метки или `null`, если строка — не сноска. */
export function parseFootnoteLine(line: string): number | null {
  const match = FOOTNOTE_DEF.exec(line);
  return match ? Number(match[1]) : null;
}

/** Строка-определение сноски: `[^N]: текст`. */
export function formatFootnoteLine(number: number, text: string): string {
  const clean = (text ?? '').replace(/[\r\n]+/g, ' ').trim();
  return clean ? `[^${number}]: ${clean}` : `[^${number}]:`;
}

/**
 * Разбор главы: тело, сноски и метки.
 *
 * Определения вырезаются из тела: экспорт и подсветка не должны видеть их как
 * прозу. Порядок меток сохраняется полностью — повторы тоже: «сноска 2 дважды»
 * законно, а порядок первого упоминания задаёт нумерацию.
 */
export function parseFootnotes(text: string | null | undefined): ParsedFootnotes {
  const footnotes: Footnote[] = [];
  const references: number[] = [];
  const bodyLines: string[] = [];
  if (!text) return { body: '', footnotes, references };

  for (const line of text.split('\n')) {
    const def = FOOTNOTE_DEF.exec(line);
    if (def) {
      footnotes.push({ number: Number(def[1]), text: def[2].trim() });
      continue;
    }
    bodyLines.push(line);
    for (const match of line.matchAll(FOOTNOTE_REF)) references.push(Number(match[1]));
  }

  return { body: bodyLines.join('\n'), footnotes, references };
}

/** Есть ли в главе сноски вообще (быстрая проверка для панелей и выгрузок). */
export function hasFootnotes(text: string | null | undefined): boolean {
  if (!text) return false;
  return FOOTNOTE_DEF.test(text) || /\[\^\d+\]/.test(text);
}

/** Ссылки на сноски в теле части, без строк-определений. */
function footnoteReferencesIn(text: string): number[] {
  const refs: number[] = [];
  for (const line of text.split('\n')) {
    if (FOOTNOTE_DEF.test(line)) continue;
    for (const match of line.matchAll(FOOTNOTE_REF)) refs.push(Number(match[1]));
  }
  return refs;
}

function stripFootnoteLines(raw: string): { body: string; defs: number[] } {
  const bodyLines: string[] = [];
  const defs: number[] = [];
  for (const line of raw.split('\n')) {
    const number = parseFootnoteLine(line);
    if (number === null) bodyLines.push(line);
    else defs.push(number);
  }
  return { body: bodyLines.join('\n'), defs };
}

/**
 * Разделить главу на две части, не разрывая связь «ссылка → определение».
 *
 * Определения сносок стоят в конце главы, поэтому при простом разрезе все они
 * уезжают во вторую часть, а ссылки остаются в первой. Здесь определения
 * распределяются по частям: нужные первой и второй копируются при общей
 * ссылке, осиротевшие остаются на своей стороне, после чего каждая часть
 * перенумеровывается по своим ссылкам.
 *
 * Без сносок возвращаются исходные срезы байт в байт.
 */
export function splitFootnotesAt(
  content: string,
  splitAt: number
): { first: string; second: string } {
  const at = Math.max(0, Math.min(splitAt, content.length));
  const firstRaw = content.slice(0, at);
  const secondRaw = content.slice(at);
  const parsed = parseFootnotes(content);
  if (parsed.footnotes.length === 0) return { first: firstRaw, second: secondRaw };

  const definitions = new Map<number, string>();
  for (const note of parsed.footnotes) {
    if (!definitions.has(note.number)) definitions.set(note.number, note.text);
  }

  const firstInfo = stripFootnoteLines(firstRaw);
  const secondInfo = stripFootnoteLines(secondRaw);
  const firstRefs = footnoteReferencesIn(firstInfo.body);
  const secondRefs = footnoteReferencesIn(secondInfo.body);
  const allReferenced = new Set([...firstRefs, ...secondRefs]);

  const build = (info: { body: string; defs: number[] }, refs: number[]): string => {
    const numbers: number[] = [];
    const seen = new Set<number>();
    for (const number of refs) {
      if (!definitions.has(number) || seen.has(number)) continue;
      seen.add(number);
      numbers.push(number);
    }
    // Сиротские определения (без ссылок ни в одной части) не теряем и оставляем
    // на той стороне, где они были.
    for (const number of info.defs) {
      if (seen.has(number) || !definitions.has(number) || allReferenced.has(number)) continue;
      seen.add(number);
      numbers.push(number);
    }
    const body = info.body.replace(/\n+$/, '');
    const lines = numbers.map(number =>
      formatFootnoteLine(number, definitions.get(number) ?? '')
    );
    const combined =
      body && lines.length > 0
        ? `${body}\n\n${lines.join('\n')}`
        : body || lines.join('\n');
    return renumberFootnotes(combined);
  };

  return {
    first: build(firstInfo, firstRefs),
    second: build(secondInfo, secondRefs),
  };
}

/**
 * Сколько сносок в главе. Считаются **определения**: именно они попадают в
 * выгрузку, поэтому «сносок было 4, стало 2» — это факт потери, а не догадка.
 *
 * Страж потерь стоит рядом с `countImageMarkers`: этап, правящий текст, может
 * промахнуться якорем и вместе с абзацем унести сноску.
 */
export function countFootnotes(text: string | null | undefined): number {
  if (!text) return 0;
  let count = 0;
  for (const line of text.split('\n')) if (FOOTNOTE_DEF.test(line)) count += 1;
  return count;
}

/**
 * Перенумерация по порядку первого упоминания.
 *
 * Сноска, на которую не сослались, остаётся в конце: молча удалять текст автора
 * нельзя, а номер ей всё равно нужен. Возвращается тот же текст, если менять
 * нечего — вызывающий не пишет книгу зря.
 */
export function renumberFootnotes(text: string | null | undefined): string {
  if (!text) return '';
  const parsed = parseFootnotes(text);
  if (parsed.footnotes.length === 0) return text;

  // Множество вместо `order.includes`: на главе с сотнями сносок линейный
  // поиск в каждом шаге давал квадратичный проход.
  const order: number[] = [];
  const seen = new Set<number>();
  for (const number of parsed.references) {
    if (seen.has(number)) continue;
    seen.add(number);
    order.push(number);
  }
  for (const footnote of parsed.footnotes) {
    if (seen.has(footnote.number)) continue;
    seen.add(footnote.number);
    order.push(footnote.number);
  }

  const mapping = new Map<number, number>();
  order.forEach((old, index) => mapping.set(old, index + 1));

  const map = (value: string) =>
    value.replace(FOOTNOTE_REF, (_all, digits: string) => {
      const next = mapping.get(Number(digits));
      return next === undefined ? _all : `[^${next}]`;
    });

  const lines: string[] = [];
  for (const line of text.split('\n')) {
    const def = FOOTNOTE_DEF.exec(line);
    if (def) {
      const next = mapping.get(Number(def[1]));
      if (next === undefined) {
        lines.push(line);
        continue;
      }
      lines.push(formatFootnoteLine(next, def[2]));
      continue;
    }
    lines.push(map(line));
  }

  const result = lines.join('\n');
  return result === text ? text : result;
}

/**
 * Заменить текст одной сноски по её номеру, не трогая остальную главу.
 * Возвращает исходный текст, если такой сноски в главе нет.
 */
export function updateFootnoteText(
  text: string | null | undefined,
  number: number,
  nextText: string
): string {
  if (!text) return '';
  let found = false;
  const lines = text.split('\n').map(line => {
    const current = parseFootnoteLine(line);
    if (current !== number) return line;
    found = true;
    return formatFootnoteLine(number, nextText);
  });
  return found ? lines.join('\n') : text;
}

/** Удалить сноску целиком: метки в тексте и строку-определение. */
export function removeFootnote(text: string | null | undefined, number: number): string {
  if (!text) return '';
  const marker = new RegExp(`\\[\\^${number}\\]`, 'g');
  return text
    .split('\n')
    .filter(line => parseFootnoteLine(line) !== number)
    .map(line => line.replace(marker, ''))
    .join('\n');
}

/**
 * Снять метки и префиксы определений — для счётчиков объёма и автоназвания.
 *
 * Текст сносок остаётся: это проза, её слова считаются наравне с телом главы.
 * Убираются только служебные символы.
 */
export function stripFootnoteRefs(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .split('\n')
    .map(line => {
      const def = FOOTNOTE_DEF.exec(line);
      if (def) return def[2];
      return line.replace(FOOTNOTE_REF, '');
    })
    .join('\n');
}

/**
 * Убрать сноски целиком: метки из тела и строки-определения.
 *
 * Нужно выгрузке без сносок (печать/PDF по выбору автора) и там, где сноски
 * не поддерживаются форматом: текст остаётся связной прозой без `[^1]` и без
 * пояснений внизу.
 */
export function removeFootnotes(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .split('\n')
    .filter(line => !FOOTNOTE_DEF.test(line))
    .map(line => line.replace(FOOTNOTE_REF, ''))
    .join('\n')
    .replace(/\n+$/, '');
}

/**
 * Номер для следующей сноски: на единицу больше максимального в тексте.
 *
 * Дырки после удаления лечит `renumberFootnotes`, а не эта функция. Экспорт
 * нужен там, где номер показывают **до** вставки (предпросмотр метки в диалоге
 * расшифровки термина): считать его второй раз формулой на месте — второй
 * источник истины, и предпросмотр расходился с реальной вставкой.
 */
export function nextFootnoteNumber(text: string | null | undefined): number {
  if (!text) return 1;
  const numbers = [...text.matchAll(FOOTNOTE_REF)].map(match => Number(match[1]));
  return (numbers.length ? Math.max(...numbers) : 0) + 1;
}

/**
 * Вставка новой сноски по действию автора.
 *
 * Два случая, оба описаны в панели кнопкой «Сноска»:
 *  - каретка без выделения — в тексте появляется `[^N]`, а в конце главы
 *    строка `[^N]: `, курсор встаёт на текст сноски;
 *  - есть выделение — фрагмент **уезжает** в сноску, в тексте остаётся метка.
 *
 * Номер берётся на единицу больше максимального: дырки после удаления лечит
 * `renumberFootnotes`, а не эта функция.
 */
export function insertFootnote(
  text: string,
  start: number,
  end: number
): { value: string; selectionStart: number; selectionEnd: number } {
  const safeStart = Math.max(0, Math.min(start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(end, text.length));
  const selected = text.slice(safeStart, safeEnd);

  const number = nextFootnoteNumber(text);
  const marker = `[^${number}]`;

  const before = text.slice(0, safeStart);
  const after = text.slice(safeEnd);
  const withMarker = `${before}${marker}${after}`;

  // Определение — в конце главы, отдельной строкой; перед ним ровно один
  // пустой переход, чтобы сноска не приклеивалась к последнему абзацу.
  const trimmedEnd = withMarker.replace(/\s+$/, '');
  const separator = trimmedEnd === '' ? '' : '\n\n';
  const definition = formatFootnoteLine(number, selected);
  const value = `${trimmedEnd}${separator}${definition}`;

  // Курсор — на текст сноски: автор сразу печатает пояснение.
  const caret = trimmedEnd.length + separator.length + definition.length;
  return { value, selectionStart: caret, selectionEnd: caret };
}

/**
 * Сноска-расшифровка термина: `[^N]` ставится вплотную к первому употреблению,
 * а определение — строкой в конце главы.
 *
 * Отдельная функция, а не `insertFootnote`: здесь известен точный диапазон
 * найденного слова, и выделение не нужно — метка встаёт за словом.
 */
export function attachFootnoteAt(
  text: string,
  index: number,
  termLength: number,
  definition: string
): { value: string; selectionStart: number; selectionEnd: number } {
  const number = nextFootnoteNumber(text);
  const at = Math.max(0, Math.min(index + termLength, text.length));
  const marker = `[^${number}]`;

  const withMarker = `${text.slice(0, at)}${marker}${text.slice(at)}`;
  const trimmedEnd = withMarker.replace(/\s+$/, '');
  const separator = trimmedEnd === '' ? '' : '\n\n';
  const line = formatFootnoteLine(number, definition);
  const value = `${trimmedEnd}${separator}${line}`;

  // Выделяем текст определения: автор видит, что именно легло в сноску.
  return {
    value,
    selectionStart: value.length - line.length + `[^${number}]: `.length,
    selectionEnd: value.length,
  };
}

