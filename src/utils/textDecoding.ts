/**
 * Декодирование текстовых файлов книги: BOM, XML-декларация, meta charset.
 *
 * FB2 и TXT из русифицированных библиотек часто лежат в `windows-1251`, а
 * `FileReader.readAsText()` молча читает их как UTF-8 — получаются кракозябры.
 * Поэтому файл читается как `ArrayBuffer`, а кодировка определяется здесь:
 * BOM → XML-декларация → meta charset → «UTF-8, иначе cp1251».
 *
 * Модуль ничего не знает про DOM и форматы книги: только байты → строка.
 */

/** Порядок проверки деклараций: первые ~2 КБ достаточно для пролога. */
const SNIFF_BYTES = 2048;

/** Убирает BOM из начала строки (иначе `<FictionBook` не распознаётся). */
function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Приводит подпись кодировки к виду, который понимает `TextDecoder`. */
export function normalizeEncodingLabel(label: string): string {
  const value = label.trim().toLowerCase();
  if (!value) return '';
  if (value === 'utf8' || value === 'utf-8' || value === 'unicode-1-1-utf-8') return 'utf-8';
  if (value === 'cp1251' || value === 'windows1251' || value === 'win-1251') return 'windows-1251';
  if (value === 'cp-1251' || value === 'x-cp1251') return 'windows-1251';
  if (value === 'utf16' || value === 'utf-16') return 'utf-16le';
  return value;
}

/** Кодировка из пролога: XML-декларация или `<meta charset>` HTML-документа. */
export function encodingFromProlog(head: string): string {
  const xml = head.match(/<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)["']/i);
  if (xml) return normalizeEncodingLabel(xml[1]);
  const meta = head.match(/<meta[^>]+charset\s*=\s*["']?\s*([\w.:-]+)/i);
  if (meta) return normalizeEncodingLabel(meta[1]);
  return '';
}

/**
 * Кодировки, которые пользователь может выбрать вручную. «Авто» — не кодировка,
 * а отсутствие выбора: тогда работает `detectEncoding`.
 */
export const ENCODING_CHOICES: Array<{ id: string; label: string }> = [
  { id: 'auto', label: 'Авто' },
  { id: 'utf-8', label: 'UTF-8' },
  { id: 'windows-1251', label: 'Windows-1251' },
  { id: 'koi8-r', label: 'KOI8-R' },
  { id: 'ibm866', label: 'CP866' },
  { id: 'macintosh', label: 'MacCyrillic' },
];

/**
 * Сколько в строке управляющих символов, которых в книге быть не должно.
 *
 * Считаем циклом по кодам, а не регэкспом `[\u0000-\u001f]`: класс с
 * управляющими символами — это законное употребление, но правило
 * `no-control-regex` (eslint:recommended) ловит именно запись такого класса и
 * требует `eslint-disable`. Один проход по коду символа читается так же прямо и
 * не нуждается в исключении из общего правила.
 *
 * `\t`, `\n`, `\r` — не «мусор»: они нормальны в тексте книги.
 */
function countControlChars(sample: string): number {
  let count = 0;
  for (let index = 0; index < sample.length; index += 1) {
    const code = sample.charCodeAt(index);
    const isControl = (code >= 0x00 && code <= 0x08) || code === 0x0b || (code >= 0x0e && code <= 0x1f);
    if (isControl) count += 1;
  }
  return count;
}

/**
 * Подозрительное автоопределение: в тексте видны следы чужой кодировки.
 *
 * KOI8-R и CP866, прочитанные как 1251 (и наоборот), дают не «кракозябры из
 * вопросиков», а правдоподобную кириллицу — такую книгу нельзя распознать
 * наверняка. Поэтому проверяем то, что видно: символы замены, маркеры
 * «UTF-8, прочитанный как 1251» (`Ð/Ñ/Ã`) и управляющие символы.
 */
export function isSuspectEncoding(text: string): boolean {
  const sample = (text || '').slice(0, 20_000);
  if (!sample) return false;
  const replacement = (sample.match(/\uFFFD/g) ?? []).length;
  if (replacement >= 8 && replacement > sample.length * 0.002) return true;

  const mojibake = (sample.match(/[ÐÑÃÂ]/g) ?? []).length;
  const cyrillic = (sample.match(/[А-Яа-яЁё]/g) ?? []).length;
  if (mojibake >= 10 && mojibake > cyrillic) return true;

  const control = countControlChars(sample);
  return control >= 8 && control > sample.length * 0.002;
}


/** Кодировка по BOM (UTF-8/UTF-16) или пустая строка. */
function encodingFromBom(bytes: Uint8Array): { encoding: string; offset: number } {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { encoding: 'utf-8', offset: 3 };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { encoding: 'utf-16le', offset: 2 };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { encoding: 'utf-16be', offset: 2 };
  }
  return { encoding: '', offset: 0 };
}

/** Безопасное декодирование: неподдерживаемая кодировка → `null`, а не исключение. */
function tryDecode(bytes: Uint8Array, encoding: string, fatal = false): string | null {
  try {
    return new TextDecoder(encoding, { fatal }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Определяет кодировку файла. Порядок: BOM → пролог (XML/HTML) → UTF-8 →
 * windows-1251. Пустая строка в ответе означает «не определили», и тогда
 * `decodeBytes` идёт по цепочке фолбэков.
 */
export function detectEncoding(bytes: Uint8Array): string {
  const bom = encodingFromBom(bytes);
  if (bom.encoding) return bom.encoding;

  const head = tryDecode(bytes.subarray(0, SNIFF_BYTES), 'latin1') ?? '';
  const prolog = encodingFromProlog(head);
  if (prolog) return prolog;

  // Нет декларации: UTF-8 со строгой проверкой — самый надёжный тест.
  if (tryDecode(bytes, 'utf-8', true) !== null) return 'utf-8';
  return 'windows-1251';
}

/**
 * Декодирует байты в строку. Битый байт не бросает исключение: строгий проход
 * уже провалился, поэтому финальное чтение идёт с заменой символов.
 *
 * `encoding` — осознанный выбор пользователя (шаг «Файл»): он сильнее
 * автоопределения. `auto` и пустая строка означают «решай сам».
 */
export function decodeBytes(buffer: ArrayBuffer, encoding?: string): string {
  const raw = new Uint8Array(buffer);
  const bom = encodingFromBom(raw);
  const body = bom.offset > 0 ? raw.subarray(bom.offset) : raw;

  const chosen = normalizeEncodingLabel(encoding ?? '');
  const declared = chosen && chosen !== 'auto' ? chosen : detectEncoding(raw);
  const strict = tryDecode(body, declared, true);
  if (strict !== null) {
    const withoutBom = bom.encoding ? strict : stripBom(strict);
    // UTF-16BE кодировки в `TextDecoder` нет в старых браузерах: читаем через
    // ручное переупорядочивание байтов, чтобы не потерять текст целиком.
    return withoutBom;
  }

  if (declared === 'utf-16be') {
    const swapped = new Uint8Array(body.length - (body.length % 2));
    for (let i = 0; i + 1 < body.length; i += 2) {
      swapped[i] = body[i + 1];
      swapped[i + 1] = body[i];
    }
    const text = tryDecode(swapped, 'utf-16le');
    if (text !== null) return text;
  }

  // Финальный проход: без строгости, с символами замены вместо исключения.
  return tryDecode(body, declared) ?? tryDecode(body, 'windows-1251') ?? '';
}
