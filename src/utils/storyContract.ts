/**
 * Контракт истории: карта актов, обязательства линий и сцена-план.
 *
 * Модуль чистый и не знает о сторах/моделях. Он приводит необязательные поля
 * (`Book.acts`, `PlotLine.mustAdvance/mustReveal`, `ScenePlan.*`) к
 * предсказуемой форме и даёт детерминированные ответы, на которые опираются
 * план-гейт, парсер архитектора и редакторский пульт.
 */
import type { Book } from '../types/book';
import type { BookAct } from '../types/plotLine';
import type { PlotLine } from '../types/entities';
import type { ScenePlan, ScenePlanKey } from '../types/scenePlan';
import { asArray, asRecord, asString } from './jsonValue';

export interface ActValidationIssue {
  code: 'empty-title' | 'bad-number' | 'bad-range' | 'out-of-range' | 'overlap' | 'gap';
  severity: 'P1' | 'P2';
  message: string;
  actNumber?: number;
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');
}

function toPositiveInt(value: unknown): number | null {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return null;
  const rounded = Math.trunc(number);
  return rounded > 0 ? rounded : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Нормализует карту актов из ответа архитектора/импорта.
 *
 * Битые и пересекающиеся записи отбрасываются: лучше показать меньше актов,
 * чем сломать разбиение глав. Если данных нет — возвращается пустой массив,
 * вызывающий код сам решает, строить ли проекцию (`deriveDefaultActs`).
 */
export function normalizeBookActs(raw: unknown, chapterCount?: number): BookAct[] {
  const record = asRecord(raw);
  const list = Array.isArray(raw) ? raw : record ? asArray(record.acts) : [];
  const total = chapterCount && chapterCount > 0 ? Math.trunc(chapterCount) : 0;
  const parsed: BookAct[] = [];

  for (const [index, item] of list.entries()) {
    const entry = asRecord(item);
    if (!entry) continue;
    const number = toPositiveInt(entry.number) ?? index + 1;
    const fromRaw = toPositiveInt(entry.fromChapter ?? entry.from);
    const toRaw = toPositiveInt(entry.toChapter ?? entry.to);
    if (fromRaw === null || toRaw === null) continue;
    let fromChapter = fromRaw;
    let toChapter = toRaw;
    if (total > 0) {
      fromChapter = clamp(fromChapter, 1, total);
      toChapter = clamp(toChapter, 1, total);
    }
    if (fromChapter > toChapter) [fromChapter, toChapter] = [toChapter, fromChapter];
    const title = asString(entry.title).slice(0, 120) || `Акт ${number}`;
    const purpose = asString(entry.purpose ?? entry.function ?? entry.role).slice(0, 400);
    parsed.push({
      number,
      title,
      fromChapter,
      toChapter,
      ...(purpose ? { purpose } : {}),
    });
  }

  parsed.sort((left, right) => left.fromChapter - right.fromChapter || left.number - right.number);
  const result: BookAct[] = [];
  for (const act of parsed) {
    const last = result.at(-1);
    if (last && act.fromChapter <= last.toChapter) {
      // Пересечение актов делает карту неоднозначной: оставляем первый акт,
      // а не пытаемся угадать, кто из них главнее.
      continue;
    }
    result.push({ ...act, number: result.length + 1 });
    if (result.length >= 12) break;
  }
  return result;
}

/** Проверка карты актов: пробелы, пересечения, выход за пределы книги. */
export function validateBookActs(
  acts: readonly BookAct[],
  chapterCount?: number
): ActValidationIssue[] {
  const issues: ActValidationIssue[] = [];
  const total = chapterCount && chapterCount > 0 ? Math.trunc(chapterCount) : 0;
  if (acts.length === 0) return issues;
  let previousTo = 0;
  for (const [index, act] of acts.entries()) {
    if (!act.title?.trim()) {
      issues.push({
        code: 'empty-title',
        severity: 'P2',
        message: `Акт ${act.number}: не задано название.`,
        actNumber: act.number,
      });
    }
    if (!Number.isInteger(act.number) || act.number < 1) {
      issues.push({
        code: 'bad-number',
        severity: 'P2',
        message: `Акт ${index + 1}: номер должен быть положительным целым.`,
        actNumber: act.number,
      });
    }
    if (
      !Number.isInteger(act.fromChapter) ||
      !Number.isInteger(act.toChapter) ||
      act.fromChapter < 1 ||
      act.fromChapter > act.toChapter
    ) {
      issues.push({
        code: 'bad-range',
        severity: 'P1',
        message: `Акт «${act.title}»: неверный диапазон глав ${act.fromChapter}–${act.toChapter}.`,
        actNumber: act.number,
      });
      continue;
    }
    if (total > 0 && act.toChapter > total) {
      issues.push({
        code: 'out-of-range',
        severity: 'P1',
        message: `Акт «${act.title}» выходит за пределы книги: главы ${act.fromChapter}–${act.toChapter} при ${total} главах.`,
        actNumber: act.number,
      });
    }
    if (index > 0 && act.fromChapter <= previousTo) {
      issues.push({
        code: 'overlap',
        severity: 'P1',
        message: `Акт «${act.title}» пересекается с предыдущим (начинается с главы ${act.fromChapter}).`,
        actNumber: act.number,
      });
    } else if (index > 0 && act.fromChapter > previousTo + 1) {
      issues.push({
        code: 'gap',
        severity: 'P2',
        message: `Между актами не покрыты главы ${previousTo + 1}–${act.fromChapter - 1}.`,
        actNumber: act.number,
      });
    }
    previousTo = Math.max(previousTo, act.toChapter);
  }
  return issues;
}

/**
 * Трёхактная проекция для старых книг без карты актов.
 *
 * Границы — детерминированные доли книги, а не догадка о содержании: пусть
 * лучше автор увидит проекцию и поправит её, чем пустой экран. Для коротких
 * книг (1–2 главы) акт один.
 */
export function deriveDefaultActs(chapterCount: number): BookAct[] {
  const total = Math.max(0, Math.trunc(chapterCount) || 0);
  if (total === 0) return [];
  if (total < 3) {
    return [
      {
        number: 1,
        title: 'Действие',
        fromChapter: 1,
        toChapter: total,
        purpose: 'Завязка, конфликт и развязка в короткой форме.',
      },
    ];
  }
  const firstEnd = Math.max(1, Math.round(total * 0.25));
  const secondEnd = Math.max(firstEnd + 1, Math.round(total * 0.75));
  const thirdStart = Math.min(total, secondEnd + 1);
  const acts: BookAct[] = [
    {
      number: 1,
      title: 'Завязка',
      fromChapter: 1,
      toChapter: firstEnd,
      purpose: 'Знакомство с героем, мир и первое обещание читателю.',
    },
  ];
  if (secondEnd >= firstEnd + 1) {
    acts.push({
      number: 2,
      title: 'Развитие и поворот',
      fromChapter: firstEnd + 1,
      toChapter: secondEnd,
      purpose: 'Конфликт нарастает, ставки растут, середина переворачивает ожидание.',
    });
  }
  if (thirdStart <= total) {
    acts.push({
      number: 3,
      title: 'Кульминация и развязка',
      fromChapter: thirdStart,
      toChapter: total,
      purpose: 'Выбор героя, цена и закрытие обещаний.',
    });
  }
  return acts;
}

/** Карта актов книги: явная (валидная) или производная проекция. */
export function resolveBookActs(book: Pick<Book, 'acts' | 'canon' | 'chapters'>): BookAct[] {
  const total = book.chapters.length;
  const explicit = normalizeBookActs(book.acts?.length ? book.acts : book.canon?.acts, total);
  if (explicit.length > 0) return explicit;
  const maxChapter = book.chapters.reduce((max, chapter) => Math.max(max, chapter.number), 0);
  return deriveDefaultActs(Math.max(total, maxChapter));
}

/** Списки карточки сцены: строка через запятую/точку с запятой/перенос. */
export function splitSceneList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(/[,;\n]+/)
    .map(item => item.trim())
    .filter(Boolean);
}

/** Значения сцены одной строкой — для проверки упоминаний обязательств. */
export function scenePlanSearchText(plan: ScenePlan | null | undefined): string {
  if (!plan) return '';
  return Object.values(plan)
    .filter((value): value is string => typeof value === 'string')
    .join(' ');
}

export function normalizeObligations(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;\n]+/)
      : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of list) {
    const text = asString(item).replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!text) continue;
    const key = normalizeKey(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= 12) break;
  }
  return result;
}

export function lineObligations(line: Pick<PlotLine, 'mustAdvance' | 'mustReveal'>): string[] {
  return [
    ...normalizeObligations(line.mustAdvance).map(text => `продвинуть: ${text}`),
    ...normalizeObligations(line.mustReveal).map(text => `раскрыть: ${text}`),
  ];
}

function lineNames(line: Pick<PlotLine, 'name' | 'aliases'>): string[] {
  return [line.name, ...(line.aliases ?? [])]
    .map(name => normalizeKey(name))
    .filter(name => name.length > 0);
}

/** Упоминает ли текст линию по имени или псевдониму. */
export function textMentionsPlotLine(
  text: string,
  line: Pick<PlotLine, 'name' | 'aliases'>
): boolean {
  const haystack = normalizeKey(text);
  if (!haystack) return false;
  return lineNames(line).some(name => haystack.includes(name));
}

/** Какие линии из `field` карточки сцены названы в тексте. */
export function plotLinesForSceneField(
  lines: readonly PlotLine[],
  scenePlan: ScenePlan | null | undefined,
  field: ScenePlanKey = 'advances'
): PlotLine[] {
  const text = (scenePlan?.[field] as string | undefined) ?? '';
  if (!text.trim()) return [];
  return lines.filter(line => textMentionsPlotLine(text, line));
}

const OBLIGATION_STOP = new Set([
  'этот', 'эта', 'это', 'эти', 'который', 'которая', 'которое', 'которые',
  'должен', 'должна', 'должно', 'должны', 'чтобы', 'после', 'перед', 'через',
  'герой', 'героиня', 'читатель', 'линия', 'линии', 'сцена', 'глава',
]);

function obligationTokens(obligation: string): string[] {
  return (normalizeKey(obligation).match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter(token => token.length >= 4 && !OBLIGATION_STOP.has(token))
    .map(token => token.slice(0, 5));
}

/**
 * Выполнено ли обязательство в тексте плана/сцены: хотя бы один значимый
 * токен обязанности (по основе) встречается в тексте. Это мягкая эвристика для
 * предупреждения, а не смысловой суд: она не блокирует главу.
 */
export function obligationMentioned(obligation: string, text: string): boolean {
  const tokens = obligationTokens(obligation);
  if (tokens.length === 0) return true;
  const haystack = normalizeKey(text);
  return tokens.some(token => haystack.includes(token));
}
