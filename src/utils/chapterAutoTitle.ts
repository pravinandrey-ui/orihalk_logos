import { normalizeChapterTitle } from './chapterTitle';
import { stripEditorMarkup } from './editorMarkup';

/**
 * Название незапланированной главы.
 *
 * Глава, которой не было в плане (её создали «на ходу» или дописали), получала
 * заглушку «Глава 4» и оставалась с ней навсегда. Теперь название приходит из
 * трёх источников по приоритету, и **все** они детерминированы в коде:
 *
 * 1. `[НАЗВАНИЕ]` из мета-блока Writer — модель называет главу сама;
 * 2. `НАЗВАНИЕ: …` в плане главы (его пишет Архитектор);
 * 3. первая фраза готового текста, обрезанная по границе слова.
 *
 * Нормализация — только `normalizeChapterTitle` (7 слов, без кавычек и точки):
 * второй нормализатор названий в приложении запрещён.
 */

/** Заглушка вида «Глава 4» — её и заменяем осмысленным названием. */
const PLACEHOLDER_TITLE_RE = /^(?:глава|chapter)\s*\d+$/i;

const PLACEHOLDER_TITLES = new Set(['без названия', 'новая глава', 'название', 'untitled']);

/**
 * Название — заглушка: «Глава N», пусто, «Без названия».
 *
 * Только такое название разрешено перезаписать автоматически: живое авторское
 * имя не трогаем никогда.
 */
export function isDefaultChapterTitle(title: string | null | undefined, number?: number): boolean {
  const trimmed = String(title ?? '').trim();
  if (!trimmed) return true;
  if (PLACEHOLDER_TITLE_RE.test(trimmed)) return true;
  if (PLACEHOLDER_TITLES.has(trimmed.toLowerCase())) return true;
  // «Глава 4» могла быть нормализована с хвостом — сверяемся и с номером.
  if (typeof number === 'number' && PLACEHOLDER_TITLE_RE.test(trimmed.replace(/\s+/g, ' '))) {
    return true;
  }
  return false;
}

/** Заголовок из плана: строка `НАЗВАНИЕ: Тихий маяк` (в т. ч. в скобках). */
const PLAN_TITLE_RE = /^[ \t]*\[?[ \t]*НАЗВАНИЕ[ \t]*\]?[ \t]*[:：][ \t]*(.+)$/im;

/** Название, объявленное в плане главы (Архитектор пишет его первой строкой). */
export function planTitle(plan: string | null | undefined): string {
  const match = PLAN_TITLE_RE.exec(String(plan ?? ''));
  if (!match) return '';
  return normalizeChapterTitle(match[1]);
}

/** Сколько символов первой фразы ещё читается как название. */
const PROSE_TITLE_LIMIT = 60;

/**
 * Первая фраза текста как название: без разметки, без завершающей точки,
 * обрезанная по границе слова до ~60 символов.
 */
export function proseTitle(prose: string | null | undefined): string {
  const clean = stripEditorMarkup(prose).replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  // Первое предложение: до точки/!/?/многоточия, но не длиннее лимита втрое —
  // иначе одна «фраза-монстр» съест весь абзац.
  const sentence = clean.match(/^.{1,180}?(?:[.!?…](?=\s|$)|$)/)?.[0] ?? clean;
  const withoutEnd = sentence.replace(/[\s.!?…]+$/, '').trim();
  if (!withoutEnd) return '';

  let candidate = withoutEnd;
  if (candidate.length > PROSE_TITLE_LIMIT) {
    const cut = candidate.slice(0, PROSE_TITLE_LIMIT);
    const lastSpace = cut.lastIndexOf(' ');
    candidate = lastSpace > 0 ? cut.slice(0, lastSpace) : cut;
  }

  return normalizeChapterTitle(candidate);
}

interface PickChapterTitleArgs {
  /** `[НАЗВАНИЕ]` из мета-блока модели. */
  suggested?: string | null;
  /** План главы — может начинаться с `НАЗВАНИЕ: …`. */
  plan?: string | null;
  /** Готовый текст главы. */
  prose?: string | null;
  /** Номер главы — для проверки заглушки «Глава N». */
  number?: number;
}

/**
 * Осмысленное название главы по приоритету источников.
 *
 * Возвращает `''`, если взять нечего: вызывающий код в этом случае оставляет
 * текущее название как есть (а не подставляет «Глава N» повторно).
 */
export function pickChapterTitle({
  suggested,
  plan,
  prose,
  number,
}: PickChapterTitleArgs): string {
  const fromModel = normalizeChapterTitle(suggested);
  if (fromModel && !isDefaultChapterTitle(fromModel, number)) return fromModel;

  const fromPlan = planTitle(plan);
  if (fromPlan && !isDefaultChapterTitle(fromPlan, number)) return fromPlan;

  return proseTitle(prose);
}
