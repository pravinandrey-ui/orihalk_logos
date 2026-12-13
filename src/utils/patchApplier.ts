/**
 * Точечные правки ревизора: разбор ответа модели и применение патчей к тексту.
 *
 * Зачем. Ревизор переписывал главу целиком даже ради одной фразы: дороже по
 * токенам и опаснее для целостности (модель «попутно улучшала» соседние абзацы).
 * Теперь он возвращает список замен `{ find, replace, reason }`, где `find` —
 * дословная цитата из исходника.
 *
 * Два правила, которые держат целостность текста:
 * 1. **Якорь уникален.** Цитата, встречающаяся дважды, не применяется: непонятно,
 *    какую из них править, а «первую попавшуюся» правка испортит текст молча.
 * 2. **Ничего не применяем частично.** Если хотя бы один якорь не найден или
 *    пересекается с другим, возвращается исходный текст целиком. Дальше решает
 *    `utils/revisionAccept.ts`: показать причины автору, а не переписывать главу.
 *
 * Модель копирует цитату «на глаз»: кавычки, тире, NBSP и двойные пробелы у неё
 * плывут. Поэтому сравнение идёт по нормализованному тексту (регистр, кавычки,
 * тире, пробелы), а границы находятся в исходнике через карту индексов.
 */
import { RevisionPatchesSchema } from '../agents/schemas';

/** Одна замена: цитата из исходника, её замена и причина (для журнала прогона). */
export interface RevisionPatch {
  find: string;
  replace: string;
  reason?: string;
  /**
   * Что патч обязан сохранить дословно (факт, имя, число, маркер). Это не
   * проверка апплаера, а контракт для ревизора и будущей проверки целостности:
   * если модель меняет факт, она обязана перечислить зависимые места.
   */
  preserve?: string[];
  /** Якоря других патчей, без которых этот патч не имеет смысла. */
  dependsOn?: string[];
  /** Границы правки: точка, абзац или вся глава. */
  scope?: 'sentence' | 'paragraph' | 'chapter';
}

/** Якорь, который не удалось применить, и причина отказа. */
export interface FailedPatch {
  find: string;
  reason: string;
}

interface PatchApplyResult {
  /** Итоговый текст: при отказе — исходный без единого изменения. */
  text: string;
  applied: RevisionPatch[];
  failed: FailedPatch[];
  /** `true` — применять нельзя целиком (хотя бы один якорь не сошёлся). */
  aborted: boolean;
}

/** Минимальная длина якоря: короткая цитата почти наверняка не уникальна. */
export const MIN_PATCH_ANCHOR = 12;

/** Верхняя граница якоря — защита от «патча на всю главу». */
const MAX_PATCH_ANCHOR = 4000;

/**
 * Верхняя граница вставляемого текста. Без неё «патч» с коротким якорем и
 * заменой на целую главу обходил бы гейт объёма: формально это точечная правка.
 */
const MAX_PATCH_REPLACE = 8000;

/** Предел числа патчей в одном ответе: больше похоже на переписывание целиком. */
export const MAX_PATCHES = 40;

/**
 * Нормализация одного символа: кавычки и тире сводятся к одному виду, NBSP и
 * прочие пробельные — к обычному пробелу. Регистр учитывается отдельно (ниже).
 */
function normalizeChar(char: string): string {
  switch (char) {
    case '«':
    case '»':
    case '„':
    case '“':
    case '”':
    case '‟':
    case '"':
      return '"';
    case '‘':
    case '’':
    case '‚':
    case '‛':
    case "'":
      return "'";
    case '–':
    case '—':
    case '―':
    case '−':
      return '-';
    case '\u00a0':
    case '\u2009':
    case '\u202f':
    case '\t':
    case '\n':
    case '\r':
      return ' ';
    default:
      return char;
  }
}

/**
 * Нормализованная строка и карта «индекс в нормализованной → индекс в исходной».
 * Пробелы схлопываются в один, ведущие и хвостовые срезаются: цитата из модели
 * почти всегда отличается от исходника именно ими.
 */
function normalizeWithMap(source: string): { text: string; map: number[] } {
  let text = '';
  const map: number[] = [];
  let pendingSpace = -1;

  for (let i = 0; i < source.length; i++) {
    const char = normalizeChar(source[i]);
    if (char === ' ') {
      // Пробел запоминаем, но пишем только когда следом идёт непробельный символ:
      // так же срезаются ведущие и хвостовые пробелы.
      if (text) pendingSpace = i;
      continue;
    }
    if (pendingSpace >= 0) {
      text += ' ';
      map.push(pendingSpace);
      pendingSpace = -1;
    }
    const lower = char.toLowerCase();
    text += lower.length === 1 ? lower : char;
    map.push(i);
  }

  return { text, map };
}

/** Все вхождения подстроки (без регулярных выражений — цитата может быть любой). */
function findAll(haystack: string, needle: string): number[] {
  const result: number[] = [];
  let index = haystack.indexOf(needle);
  while (index >= 0) {
    result.push(index);
    index = haystack.indexOf(needle, index + 1);
  }
  return result;
}

/** Разобранный ответ ревизии и факт усечения по `MAX_PATCHES`. */
interface ParsedRevisionPatches {
  patches: RevisionPatch[];
  /**
   * Модель прислала больше `MAX_PATCHES` правок: применены первые. Раньше это
   * молча отбрасывалось, и «40 применено из 60» выглядело как полная ревизия.
   */
  truncated: boolean;
}

/**
 * Разбор ответа модели: `{ "replacements": [{ "find", "replace", "reason" }] }`.
 *
 * Форму проверяет `RevisionPatchesSchema` (`agents/schemas.ts`) — одна схема на
 * промпт и на разбор. Возвращает `null`, если ответ не похож на контракт патчей:
 * тогда вызывающий код трактует его как полный текст (старые и свои промпты
 * ревизора).
 */
export function parseRevisionPatches(raw: string): ParsedRevisionPatches | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  if (!cleaned.startsWith('{')) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return null;
  }

  const result = RevisionPatchesSchema.safeParse(parsed);
  if (!result.success) return null;

  const patches: RevisionPatch[] = [];
  for (const item of result.data.replacements.slice(0, MAX_PATCHES)) {
    // Схема гарантирует строки; чистка — та же, что и раньше: якорь без пробелов
    // по краям и причина только когда она непустая.
    const anchor = item.find.trim();
    if (!anchor) continue;
    const reason = item.reason?.trim();
    const preserve = item.preserve?.map(value => value.trim()).filter(Boolean);
    const dependsOn = item.dependsOn?.map(value => value.trim()).filter(Boolean);
    patches.push({
      find: anchor,
      replace: item.replace,
      ...(reason ? { reason } : {}),
      ...(preserve && preserve.length > 0 ? { preserve } : {}),
      ...(dependsOn && dependsOn.length > 0 ? { dependsOn } : {}),
      ...(item.scope ? { scope: item.scope } : {}),
    });
  }

  // Пустой список замен — валидный ответ «править нечего»: это не ошибка контракта.
  return { patches, truncated: result.data.replacements.length > MAX_PATCHES };
}

/** Найденный якорь: патч и его границы в исходном тексте. */
interface LocatedPatch {
  patch: RevisionPatch;
  start: number;
  /** Граница «до» — не включается (полуинтервал). */
  end: number;
}

/** Якорь, который не удалось найти, и причина отказа. */
interface UnlocatedPatch {
  patch: RevisionPatch;
  reason: string;
}

interface PatchLocationResult {
  located: LocatedPatch[];
  failed: UnlocatedPatch[];
}

/**
 * Найти якоря патчей в тексте, ничего не меняя.
 *
 * Отдельная функция нужна двум читателям: применению (`applyRevisionPatches`) и
 * показу (`utils/revisionDiff` — диапазоны для подсветки). Второй реализации
 * поиска не появляется: правила «якорь уникален, не короче порога, не
 * пересекается» живут здесь одни.
 */
export function locateRevisionPatches(
  source: string,
  patches: RevisionPatch[]
): PatchLocationResult {
  if (patches.length === 0) return { located: [], failed: [] };

  const { text: normalized, map } = normalizeWithMap(source);
  const failed: UnlocatedPatch[] = [];
  const located: LocatedPatch[] = [];

  for (const patch of patches) {
    const { text: anchor } = normalizeWithMap(patch.find);
    if (!anchor) {
      failed.push({ patch, reason: 'пустой якорь' });
      continue;
    }
    if (patch.find.length > MAX_PATCH_ANCHOR) {
      failed.push({ patch, reason: `цитата длиннее ${MAX_PATCH_ANCHOR} символов` });
      continue;
    }
    if (patch.replace.length > MAX_PATCH_REPLACE) {
      failed.push({ patch, reason: `замена длиннее ${MAX_PATCH_REPLACE} символов` });
      continue;
    }

    // Короткий **однословный** якорь искать бессмысленно: слово почти наверняка
    // встретится в главе не раз, а точное место по нему не выбрать. Короткую
    // цитату из нескольких слов (`Он молчал.`) ищем: если она встречается
    // дважды, автору честнее сказать «встречается несколько раз», чем «короче
    // порога», — иначе он расширит не ту цитату.
    const tooShort = patch.find.length < MIN_PATCH_ANCHOR;
    if (tooShort && !/\s/.test(patch.find.trim())) {
      failed.push({ patch, reason: `цитата короче ${MIN_PATCH_ANCHOR} символов` });
      continue;
    }

    const hits = findAll(normalized, anchor);
    if (hits.length === 0) {
      failed.push({ patch, reason: 'цитата не найдена в тексте' });
      continue;
    }
    if (hits.length > 1) {
      failed.push({ patch, reason: 'цитата встречается в тексте несколько раз' });
      continue;
    }
    if (tooShort) {
      failed.push({ patch, reason: `цитата короче ${MIN_PATCH_ANCHOR} символов` });
      continue;
    }

    const start = map[hits[0]];
    const end = map[hits[0] + anchor.length - 1] + 1;
    const overlaps = located.some(item => start < item.end && end > item.start);
    if (overlaps) {
      failed.push({ patch, reason: 'пересекается с другой правкой' });
      continue;
    }
    located.push({ patch, start, end });
  }

  return { located, failed };
}

/**
 * Применение патчей к тексту.
 *
 * Патч применяется, только если его якорь найден ровно один раз и не пересекается
 * с уже принятыми. Иначе — отказ целиком (`aborted`): текст возвращается как был.
 */
export function applyRevisionPatches(source: string, patches: RevisionPatch[]): PatchApplyResult {
  const unchanged: PatchApplyResult = { text: source, applied: [], failed: [], aborted: false };
  if (patches.length === 0) return unchanged;

  const { located: accepted, failed: unlocated } = locateRevisionPatches(source, patches);
  const failed: FailedPatch[] = unlocated.map(item => ({ find: item.patch.find, reason: item.reason }));

  if (failed.length > 0) return { text: source, applied: [], failed, aborted: true };

  // С конца: вставки не сдвигают индексы ещё не применённых правок.
  let text = source;
  for (const item of [...accepted].sort((a, b) => b.start - a.start)) {
    text = text.slice(0, item.start) + item.patch.replace + text.slice(item.end);
  }

  return { text, applied: accepted.map(item => item.patch), failed: [], aborted: false };
}
