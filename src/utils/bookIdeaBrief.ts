/**
 * Замысел внутри идеи книги.
 *
 * «Придумать с ИИ» приносит идею и замысел одним ответом, но разбор замысла —
 * не второй: `raw` собирается метками `BRIEF_SECTIONS`, поэтому карточка брифа в
 * книге разбирает его тем же `parseCreativeBrief`, что и ответ чата.
 *
 * Модуль чистый (без React и сторов) и вынесен из `bookIdea.ts` по шву: здесь
 * только бриф — разделы, текст и строка покрытия.
 */
import {
  BRIEF_SECTIONS,
  countRecognizedComponents,
  type BriefSectionKey,
  type CreativeBrief,
} from '../types/creativeBrief';
import { asArray as toList, asRecord, asString } from './jsonValue';
import type { BookIdeaValue } from './bookIdea';

/** Строка без переносов и лишних пробелов, обрезанная до предела. */
function plainText(value: unknown, limit: number): string {
  return asString(value).replace(/\s+/g, ' ').trim().slice(0, limit);
}

/** Список из ответа модели: пустой — `undefined`, чтобы не плодить пустые разделы. */
function normalizeBriefList(value: unknown, limit = 300): string[] | undefined {
  const items = toList(value)
    .map(item => plainText(item, limit))
    .filter(Boolean);
  return items.length > 0 ? Array.from(new Set(items)) : undefined;
}

/**
 * Текст замысла из разобранных разделов — ровно в том виде, который понимает
 * `parseCreativeBrief` (метки `## …` из `BRIEF_SECTIONS`).
 *
 * Зачем: замысел приезжает из идеи уже разобранным, но карточка брифа в книге
 * показывает разбор по сырому ответу. Собрав `raw` теми же метками, мы получаем
 * один разбор на два канала — «Придумать с ИИ» и «Замысел из чата» — без второй
 * ветки разбора в интерфейсе.
 */
function buildBriefRawFromBrief(brief: CreativeBrief | null | undefined): string {
  if (!brief) return '';
  const lines: string[] = [];
  for (const section of BRIEF_SECTIONS) {
    const key: BriefSectionKey = section.key;
    if (section.kind === 'text') {
      const text = asString(brief[key]).trim();
      if (!text) continue;
      lines.push(section.marker, text, '');
      continue;
    }
    const items = (brief[key] as string[] | undefined) ?? [];
    const clean = items.map(item => item.trim()).filter(Boolean);
    if (clean.length === 0) continue;
    lines.push(section.marker, ...clean, '');
  }
  return lines.join('\n').trim();
}

/**
 * Замысел из ответа модели: только непустые разделы, `raw` собран метками.
 * `null` — замысла нет (старые ответы чата), группа «Замысел» просто не
 * появляется в превью.
 */
export function normalizeIdeaBrief(raw: unknown): CreativeBrief | null {
  const record = asRecord(raw);
  if (!record) return null;
  const brief: CreativeBrief = {
    conflict: plainText(record.conflict, 1200) || undefined,
    mechanism: plainText(record.mechanism, 1200) || undefined,
    rules: plainText(record.rules, 1200) || undefined,
    cost: plainText(record.cost, 1200) || undefined,
    game: plainText(record.game, 1200) || undefined,
    arc: plainText(record.arc, 1200) || undefined,
    finale: plainText(record.finale, 1200) || undefined,
    turningPoints: normalizeBriefList(record.turningPoints),
    hooks: normalizeBriefList(record.hooks),
    characters: normalizeBriefList(record.characters),
    locations: normalizeBriefList(record.locations),
  };
  if (countRecognizedComponents(brief) === 0) return null;
  return { ...brief, raw: buildBriefRawFromBrief(brief), parsedAt: Date.now() };
}


/**
 * Поля идеи, которых может не быть в ответе, — для строки состояния под полем
 * ответа чата: «Распознано 5 из 8 · не хватает: объём главы».
 *
 * Считаем только то, что модель вправе не принести (тип и возраст всегда имеют
 * значение мастера), иначе «8 из 8» показывало бы полноту пустого ответа.
 */
const IDEA_FIELD_CHECKS: Array<{ label: string; has: (value: BookIdeaValue) => boolean }> = [
  { label: 'название', has: value => Boolean(value.title) },
  { label: 'логлайн', has: value => Boolean(value.logline) },
  { label: 'синопсис', has: value => Boolean(value.synopsis) },
  { label: 'жанры', has: value => value.genres.length > 0 },
  { label: 'тон', has: value => Boolean(value.tone) },
  { label: 'предупреждения', has: value => value.contentWarnings.length > 0 },
  { label: 'стиль', has: value => Boolean(value.style) },
  { label: 'замысел', has: value => Boolean(value.brief && countRecognizedComponents(value.brief) > 0) },
];

/** Сколько полей идеи распознано и чего не хватает — одна строка на все каналы. */
export function describeIdeaCoverage(value: BookIdeaValue): {
  recognized: number;
  total: number;
  missing: string[];
} {
  const missing = IDEA_FIELD_CHECKS.filter(check => !check.has(value)).map(check => check.label);
  return {
    recognized: IDEA_FIELD_CHECKS.length - missing.length,
    total: IDEA_FIELD_CHECKS.length,
    missing,
  };
}
