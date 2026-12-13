/**
 * Реестр заголовков рукописи: одна строка → «это заголовок? какой именно?».
 *
 * Правило, из-за которого этот файл появился: за заголовок нельзя принимать
 * любую короткую отдельную строку. «Никто не ответил», «Понедельник» — это
 * текст, а не глава. Поэтому здесь два вида:
 *
 *  - `explicit` — строка сама заявляет себя заголовком: `# Глава`, «Глава 3»,
 *    «Часть первая», «КНИГА II», «Пролог», «Chapter 4», «XII» строкой,
 *    дата дневника («12 марта»);
 *  - `short` — «голая» короткая строка без ключевого слова. Принимается только
 *    серией (не меньше трёх таких строк во всём тексте, см. `markup.ts`):
 *    одиночная короткая строка заголовком не становится.
 *
 * Синонимы и номера — именно реестр, а не набор регэкспов по месту: добавить
 * «Интермедию» или словесный номер должно быть строкой данных.
 */
import type { SourceFormat } from '../../types/bookImport';

type HeadingKind = 'explicit' | 'short';

interface HeadingMatch {
  title: string;
  kind: HeadingKind;
}

interface HeadingOptions {
  format: SourceFormat;
}

/** Строка-разделитель (`***`, `---`, `* * *`): разрыв сцены, не глава. */
const SEPARATOR_RE = /^\s*(?:[*_-]\s*){3,}$/;

export const MAX_TITLE_CHARS = 120;
const MAX_HEADING_LINE_CHARS = 80;
const MAX_HEADING_WORDS = 9;
/** Хвост заголовка («Глава 3. Имя») — не длиннее строки заголовка. */
const MAX_HEADING_TAIL_CHARS = 110;

/** Словесные номера: «Часть первая», «Book Two», «Part One». */
const WORD_NUMBERS = [
  'перв(?:ый|ая|ое|ой|ого)',
  'втор(?:ой|ая|ое|ого)',
  'трет(?:ий|ья|ье|ьего)',
  'четв[её]рт(?:ый|ая|ое|ого)',
  'пят(?:ый|ая|ое|ого)',
  'шест(?:ой|ая|ое|ого)',
  'седьм(?:ой|ая|ое|ого)',
  'восьм(?:ой|ая|ое|ого)',
  'девят(?:ый|ая|ое|ого)',
  'десят(?:ый|ая|ое|ого)',
  'одиннадцат\\w+',
  'двенадцат\\w+',
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve',
].join('|');

const WORD_NUMBER_RE = new RegExp(`^(?:${WORD_NUMBERS})$`, 'i');

/** Ключевые слова с номером: «Глава 3», «Том II», «Часть первая». */
const NUMBERED_WORDS = [
  'глав[аыуе]',
  'главка',
  'часть|части',
  'книга|книги',
  'том|тома',
  'раздел|раздела',
  'отдел|отдела',
  'эпизод|эпизода',
  'интерлюдия|интермедия',
  'chapter',
  'part',
  'book',
  'section',
  'episode',
  'interlude',
].join('|');

/** Ключевые слова без номера: «Пролог», «От автора», «Интерлюдия». */
const BARE_WORDS = [
  'пролог',
  'эпилог',
  'интерлюдия',
  'интермедия',
  'финал',
  'вступление',
  'заключение',
  'послесловие',
  'предисловие',
  'приложение',
  'примечания',
  'комментарии',
  'от автора',
  'prologue',
  'epilogue',
  'interlude',
  'afterword',
  'foreword',
  'appendix',
].join('|');

const NUMBERED_KEYWORD_RE = new RegExp(`^(?:${NUMBERED_WORDS})`, 'i');

/**
 * Заголовок без номера. После ключевого слова обязан идти конец строки или
 * разделитель — именно это отсекает «Вступление в силу закона»: там после
 * «Вступление» стоит слово, а не точка.
 */
const BARE_RE = new RegExp(`^(?:${BARE_WORDS})\\s*(?:[.):\\-–—]\\s*(.{0,${MAX_HEADING_TAIL_CHARS}}))?$`, 'i');

/** Римское число целиком: `XII`, `IV`, `MMXXIV` (строго заглавные). */
const ROMAN_RE = /^(?=[IVXLCDM])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/;

/** Строка из одного номера: «12.», «XII». */
const BARE_NUMBER_RE = /^(?:\d{1,3}\.|[IVXLCDM]{1,8}\.?)$/;

/**
 * Месяцы для «дневниковой» разметки: день + месяц («12 марта») или
 * месяц + день («March 12»).
 *
 * Дневник и хроника режутся датами без слова «глава», поэтому дата — запись
 * реестра, а не текст: иначе такая рукопись оставалась одной главой (или
 * нарезалась по объёму), хотя структура в ней есть и видна автору.
 */
const MONTHS_RU =
  'январ[ья]|феврал[ья]|март[а]?|апрел[ья]|ма[йя]|июн[ья]|июл[ья]|август[а]?|сентябр[ья]|октябр[ья]|ноябр[ья]|декабр[ья]';
const MONTHS_EN =
  'january|february|march|april|may|june|july|august|september|october|november|december';

/** Дата целиком строкой: «12 марта», «12 марта 2024», «March 12», «12.03.2024». */
const DATE_HEADING_RE = new RegExp(
  `^(?:\\d{1,2}\\s+(?:${MONTHS_RU})(?:\\s+\\d{4})?` +
    `|(?:${MONTHS_EN})\\s+\\d{1,2}(?:,?\\s+\\d{4})?` +
    `|\\d{1,2}\\.\\d{1,2}\\.\\d{2,4})$`,
  'i'
);

/** `# Глава 3` — markdown-заголовок. */
const MARKDOWN_RE = /^#{1,6}\s+(.+?)\s*#*$/;

/**
 * Заголовок, обёрнутый «линейкой»: `--- Глава 1 ---`, `=== Рассказ 1 ===`.
 * Так размечены главы и рассказы в собственной TXT-выгрузке, и без снятия
 * обёртки обратный импорт видел бы текст одной главой.
 */
const RULE_WRAPPER_RE = /^[-=*_]{3,}\s+(.+?)\s+[-=*_]{3,}$/;

/** Первый токен строки (номер), необязательный разделитель, хвост. */
const NUMBER_TOKEN_RE = /^([^\s.):\-–—]+)\s*([.):\-–—])?\s*(.*)$/;

function normalizeLine(line: string): string {
  return (line || '').replace(/\s+/g, ' ').trim();
}

/** Снимает `#`-разметку markdown-заголовка (в названии главы она не нужна). */
export function stripMarkdownHashes(line: string): string {
  return line.replace(/^[ \t]{0,3}#{1,6}[ \t]+/, '').trim();
}

/**
 * Обёртки названия: `**…**`, `__…__`, `*…*` (markdown-акценты вокруг заголовка).
 * Строка считается обёрнутой, только если маркер стоит и в начале, и в конце:
 * `**Глава пятая: Отрасли**` — да, `Он **ушёл** домой` — нет.
 */
const TITLE_WRAPPERS = [/^\*\*(.+)\*\*$/, /^__(.+)__$/, /^\*(.+)\*$/];

/**
 * Снимает обёртку `**…**`, `__…__`, `*…*`, если она покрывает строку целиком.
 *
 * Зачем: в TXT и Markdown авторы пишут названия глав жирным, и «**Глава пятая:
 * Отрасли**» переставала быть заголовком — реестр видел звёздочки вместо слова,
 * а книга оставалась одной огромной главой. Обёртку снимаем **до** всех
 * проверок, поэтому остальные правила видят чистый текст.
 */
export function stripTitleWrapper(line: string): string {
  const text = normalizeLine(line);
  for (const pattern of TITLE_WRAPPERS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const inner = normalizeLine(match[1]);
    // Обёртка вокруг одних маркеров (`***`) — не название, оставляем как есть:
    // разделители разбирает `SEPARATOR_RE` раньше.
    if (inner && !/^[*_]+$/.test(inner)) return inner;
  }
  return text;
}

/** Номер главы: арабский, римский (заглавные) или словесный. */
function isChapterNumber(token: string): boolean {
  if (/^\d{1,4}$/.test(token)) return true;
  if (ROMAN_RE.test(token)) return true;
  return WORD_NUMBER_RE.test(token);
}

/** «Глава 3. Имя», «Том II», «Часть первая», «Book Two». */
function isNumberedHeading(text: string): boolean {
  const keyword = NUMBERED_KEYWORD_RE.exec(text);
  if (!keyword) return false;
  const rest = text.slice(keyword[0].length);
  // После ключевого слова обязан быть пробел: «Глава3» — не заголовок.
  if (!/^\s/.test(rest)) return false;
  const token = NUMBER_TOKEN_RE.exec(rest.trim());
  if (!token) return false;
  if (!isChapterNumber(token[1])) return false;
  return (token[3] ?? '').length <= MAX_HEADING_TAIL_CHARS;
}

/**
 * Короткая «голая» строка — кандидат в заголовок без ключевого слова.
 * Возвращает текст строки или `null`. Решение «принимать или нет» принимает
 * `acceptShortHeadings`: одиночная такая строка заголовком не становится.
 */
export function shortHeadingLine(line: string, options: HeadingOptions): string | null {
  // Короткие строки — приём TXT и Markdown: в HTML/FB2/EPUB заголовки размечены.
  if (options.format !== 'txt' && options.format !== 'markdown') return null;
  const text = normalizeLine(line);
  if (!text || text.length > MAX_HEADING_LINE_CHARS) return null;
  if (SEPARATOR_RE.test(text)) return null;
  if (/[.!?…,;:]$/.test(text)) return null;
  if (/^[«"'—–-]/.test(text)) return null;
  // Голая цифра — номер страницы, а не глава; «12.» разбирает реестр номеров.
  if (/^\d+$/.test(text)) return null;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > MAX_HEADING_WORDS) return null;

  // ALL CAPS — сильный признак заголовка в TXT (в markdown это акцент).
  const letters = text.replace(/[^A-Za-zА-Яа-яЁё]/g, '');
  const isAllCaps = letters.length >= 3 && letters === letters.toUpperCase();
  if (isAllCaps) return options.format === 'markdown' ? null : text;
  if (!/^[A-ZА-ЯЁ0-9]/.test(text)) return null;
  return text;
}

/**
 * Классификация строки: явный заголовок, кандидат «короткой строки» или `null`.
 *
 * Названием становится сама строка без `#`-разметки: авторская запись
 * («ГЛАВА 3 — Имя») сохраняется как есть, а не пересобирается из частей.
 */
export function classifyHeadingLine(line: string, options: HeadingOptions): HeadingMatch | null {
  const raw = normalizeLine(line);
  if (!raw) return null;
  // Разделитель (`* * *`) проверяем до снятия обёртки: иначе он выглядел бы как
  // курсив вокруг пробела.
  if (SEPARATOR_RE.test(raw)) return null;

  // `--- Глава 1 ---` / `=== Рассказ 1 ===`: линейка — оформление, название
  // внутри. Пустая линейка уже отсечена `SEPARATOR_RE`.
  const rule = RULE_WRAPPER_RE.exec(raw);
  if (rule) {
    const title = normalizeLine(rule[1]);
    if (!title || title.length > MAX_HEADING_LINE_CHARS || /[.!?,;]$/.test(title)) return null;
    return { title, kind: 'explicit' };
  }

  const text = stripTitleWrapper(raw);
  if (!text) return null;
  // Строка была обёрнута целиком: это сильный признак названия. Ограничения —
  // длина строки заголовка и отсутствие знака конца фразы, иначе «**Он ушёл.**»
  // стал бы главой.
  const wrapped = text !== raw;
  if (wrapped) {
    if (text.length > MAX_HEADING_LINE_CHARS) return null;
    if (/[.!?,;]$/.test(text)) return null;
    return { title: text, kind: 'explicit' };
  }

  const markdown = text.match(MARKDOWN_RE);
  if (markdown) {
    const title = normalizeLine(markdown[1]);
    return title ? { title, kind: 'explicit' } : null;
  }
  if (text.length > MAX_HEADING_TAIL_CHARS + MAX_HEADING_LINE_CHARS) return null;
  if (
    BARE_NUMBER_RE.test(text) ||
    BARE_RE.test(text) ||
    isNumberedHeading(text) ||
    DATE_HEADING_RE.test(text)
  ) {
    return { title: stripMarkdownHashes(text), kind: 'explicit' };
  }

  const short = shortHeadingLine(text, options);
  return short ? { title: short, kind: 'short' } : null;
}
