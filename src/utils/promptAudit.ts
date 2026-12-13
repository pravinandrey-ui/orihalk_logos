/**
 * Аудит собранного промпта: чистая функция без React и без сторов (книга
 * приходит аргументом). Предупреждает о трёх типичных расхождениях:
 *
 *  1. `word-range-mismatch` — в промпте другой объём главы, чем в настройках книги.
 *     Цифры объёма обязаны приходить из `chapterVolume.ts` (или плейсхолдеров),
 *     иначе книга с объёмом 500–1500 слов получает промпт «2500–5000 слов»;
 *  2. `ui-noise` — в промпт попали подписи интерфейса («Написать текст»,
 *     «Внешний чат»): обычно это следствие вставки фрагмента UI в override;
 *  3. `duplicate-block` — служебный блок (`[ОБЪЁМ]`, `[РОЛЬ]`) встречается дважды.
 *
 * Аудит только предупреждает: копирование и «Применить» не блокируются.
 */
import type { Book } from '../types/book';
import {
  CHAPTER_VOLUME_PRESETS,
  formatChapterWordRange,
  resolveChapterWordRange,
} from './chapterVolume';

type PromptIssueCode = 'word-range-mismatch' | 'ui-noise' | 'duplicate-block';

/** Секция промпта, к которой относится замечание. */
type PromptSection = 'system' | 'user';

/**
 * Откуда взялся системный промпт: per-book override книги, дефолт агента или
 * свой агент. Влияет только на текст подсказки и кнопку перехода.
 */
export type PromptSystemSource = 'override' | 'agent-default' | 'custom-agent';

export interface PromptIssue {
  code: PromptIssueCode;
  section: PromptSection;
  /** Готовое человеческое замечание. */
  message: string;
  /** Короткий фрагмент, по которому нашлось замечание. */
  fragment?: string;
}

interface PromptAuditInput {
  system: string;
  user: string;
  book?: Book | null;
  systemSource?: PromptSystemSource;
}

/**
 * Объёмы уровня агента: это его собственная специфика (план главы 250–450 слов,
 * отзыв 40–80 слов на пункт), а не объём главы книги. Их не сравниваем с книгой.
 */
const AGENT_LEVEL_WORD_RANGES: ReadonlyArray<readonly [number, number]> = [
  [250, 450],
  [40, 80],
  [15, 30],
];

/** Минимальный «книжный» объём: короче — это объём уровня агента, не главы. */
const MIN_BOOK_WORD_THRESHOLD = 400;

/** Подписи интерфейса, которых не должно быть в промпте. */
const UI_NOISE_PHRASES: readonly string[] = [
  'Написать текст',
  'Написать заново',
  'Непрерывная генерация',
  'Внешний чат',
  'Промпт-мастерская',
  'Настройки API',
  'Открыть журнал',
  'Промпт этапа в чат',
];

/** Диапазоны вида «2500–5000 слов» / «500-1499 сл.». */
const WORD_RANGE_PATTERN = /(\d{2,5})\s*[–—-]\s*(\d{2,5})\s*сл(?:ов|\.)/gi;

/**
 * Служебные блоки промпта: `[РОЛЬ]`, `[ОБЪЁМ]`, `[МЕТАДАННЫЕ_ГЛАВЫ]`.
 *
 * Заголовок считается блоком, только если стоит **отдельной строкой**. Раньше
 * хватало любого вхождения, поэтому эхо модели или цитата внутри прозы («…
 * вот [ОБЪЁМ] такой…»), попавшая в собранный промпт, давала ложное
 * «встречается 2 раза». Настоящие два заголовка-секции остаются под стражей.
 */
const BLOCK_PATTERN = /^\[([А-ЯЁ][А-ЯЁ0-9 _-]{1,40})\]\s*$/gm;

function collectRanges(text: string): Array<{ min: number; max: number; fragment: string }> {
  const found: Array<{ min: number; max: number; fragment: string }> = [];
  const re = new RegExp(WORD_RANGE_PATTERN.source, WORD_RANGE_PATTERN.flags);
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const min = Number(match[1]);
    const max = Number(match[2]);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) continue;
    if (found.some(item => item.min === min && item.max === max)) continue;
    found.push({ min, max, fragment: match[0].trim() });
  }
  return found;
}

function isAgentLevelRange(min: number, max: number): boolean {
  return AGENT_LEVEL_WORD_RANGES.some(([a, b]) => (a === min && b === max) || (b === min && a === max));
}

function auditWordRanges(
  section: PromptSection,
  text: string,
  book: Book | null | undefined
): PromptIssue[] {
  if (!text) return [];
  const bookRange = resolveChapterWordRange(book);
  const bookLabel = formatChapterWordRange(bookRange);
  const issues: PromptIssue[] = [];

  for (const range of collectRanges(text)) {
    if (range.min === bookRange.min && range.max === bookRange.max) continue;
    if (isAgentLevelRange(range.min, range.max)) continue;
    if (range.max < MIN_BOOK_WORD_THRESHOLD) continue;

    // Подсказка тем точнее, чем ближе найденный диапазон к другому пресету.
    const preset = CHAPTER_VOLUME_PRESETS.find(p => p.min === range.min && p.max === range.max);
    const presetHint = preset ? ` («${preset.label}») — это объём другого уровня` : '';
    issues.push({
      code: 'word-range-mismatch',
      section,
      fragment: range.fragment,
      message: `В тексте указано ${range.min}–${range.max} слов${presetHint}, а в настройках книги — ${bookLabel}.`,
    });
  }

  return issues;
}

function auditUiNoise(section: PromptSection, text: string): PromptIssue[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const found = UI_NOISE_PHRASES.filter(phrase => lower.includes(phrase.toLowerCase()));
  if (found.length === 0) return [];
  return [
    {
      code: 'ui-noise',
      section,
      fragment: found.join(' · '),
      message: `Похоже на вставку фрагмента интерфейса: ${found
        .map(phrase => `«${phrase}»`)
        .join(', ')}.`,
    },
  ];
}

function countBlocks(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  if (!text) return counts;
  const re = new RegExp(BLOCK_PATTERN.source, BLOCK_PATTERN.flags);
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const label = match[1].trim();
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return counts;
}

function auditDuplicateBlocks(system: string, user: string): PromptIssue[] {
  const systemCounts = countBlocks(system);
  const userCounts = countBlocks(user);
  const labels = new Set([...systemCounts.keys(), ...userCounts.keys()]);
  const issues: PromptIssue[] = [];

  for (const label of labels) {
    const inSystem = systemCounts.get(label) ?? 0;
    const inUser = userCounts.get(label) ?? 0;
    const total = inSystem + inUser;
    if (inSystem === 0 && inUser === 0) continue;
    // Один блок в инструкции и один в задании — нормальная структура промпта.
    if (inSystem <= 1 && inUser <= 1) continue;
    issues.push({
      code: 'duplicate-block',
      section: inSystem >= inUser ? 'system' : 'user',
      fragment: `[${label}]`,
      message: `Дублирование блоков: [${label}] встречается ${total} раза. Оставьте один — второй перекрывает первый.`,
    });
  }

  return issues;
}

/** Полный аудит промпта: объём, UI-мусор и дубли служебных блоков. */
export function auditPrompts({ system, user, book }: PromptAuditInput): PromptIssue[] {
  const systemText = system || '';
  const userText = user || '';
  return [
    ...auditWordRanges('system', systemText, book),
    ...auditWordRanges('user', userText, book),
    ...auditUiNoise('system', systemText),
    ...auditUiNoise('user', userText),
    ...auditDuplicateBlocks(systemText, userText),
  ];
}

/**
 * Служебные блоки, найденные в задании (`user`) — для подписи «что внутри»
 * у секции «Задача и контекст» блока «По частям».
 */
export function detectPromptBlocks(text: string): string[] {
  if (!text) return [];
  const re = new RegExp(BLOCK_PATTERN.source, BLOCK_PATTERN.flags);
  const labels: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const label = match[1].trim();
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}
