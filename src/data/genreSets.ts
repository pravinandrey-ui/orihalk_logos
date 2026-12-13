/**
 * Жанр → набор промптов.
 *
 * Единственный реестр соответствий: здесь решается, какой жанровый набор
 * получит книга, созданная в мастере с этим жанром. Промпты живут в
 * `agents/prompts/sets/genres/`, каноны жанров — в `data/genreReference.ts`;
 * этот файл связывает их и больше ничего не знает.
 *
 * Порядок объявлений — порядок приоритета. «Научная фантастика» подходит и
 * твёрдой НФ, и хроноопере, поэтому `hardSciFi` объявлен раньше `spaceOpera`:
 * книга с жанром «Научная фантастика» получает его, а хронооперу автор выбирает
 * вручную. Правило покрыто тестом `data/__tests__/genreSets.test.ts`.
 */
import type { GenerationStepId } from '../types/book';
import {
  GENRE_SET_IDS,
  type GenrePromptSetId,
  type PromptSetId,
} from '../agents/prompts/sets/types';
import { canonicalizeGenres } from './genreAliases';
import { STEP_LABELS } from './generationSteps';

/**
 * Жанры, при которых набор предлагается как умолчание.
 *
 * Каждый канон живёт ровно в одном наборе: иначе «Космоопера» доставалась бы то
 * космоопере, то твёрдой НФ в зависимости от порядка перебора.
 */
export const GENRE_SET_GENRES: Record<GenrePromptSetId, string[]> = {
  darkFantasy: ['Тёмное фэнтези', 'Гримдарк'],
  epicFantasy: ['Эпическое фэнтези', 'Фэнтези', 'Рыцарское фэнтези'],
  urbanFantasy: ['Городское фэнтези', 'Уютное фэнтези', 'Бытовое фэнтези'],
  hardSciFi: ['Научная фантастика', 'Эко-фантастика', 'Климатическая фантастика'],
  spaceOpera: ['Космоопера', 'Хроноопера'],
  cyberpunk: ['Киберпанк', 'Стимпанк'],
  hopepunk: ['Утопия', 'Хоуппанк', 'Солярпанк'],
  postApocalypse: ['Постапокалипсис', 'Антиутопия'],
  litRPG: ['ЛитRPG', 'Бояр-аниме'],
  military: ['Военный роман', 'Боевая фантастика'],
  detective: [
    'Детектив',
    'Полицейский процедурал',
    'Иронический детектив',
    'Уютный детектив',
    'Криминальный роман',
    'Крутой детектив',
    'Исторический детектив',
    'Детективное фэнтези',
  ],
  thriller: [
    'Триллер',
    'Психологический триллер',
    'Мистический триллер',
    'Шпионский роман',
    'Политический триллер',
    'Нуар',
  ],
  horror: ['Хоррор', 'Мистика', 'Фемгор', 'Новое странное'],
  romance: [
    'Любовный роман',
    'Современный любовный роман',
    'Исторический любовный роман',
    'Ромэнтези',
    'Тёмная романтика',
    'Романтическое фэнтези',
    'Эротическое фэнтези',
    'Ковбойская романтика',
  ],
  historical: [
    'Историческое фэнтези',
    'Славянское фэнтези',
    'Исторический роман',
    'Альтернативная история',
  ],
  easternFantasy: ['Сянься'],
  ya: ['Янг-эдалт'],
  children: ['Детская литература'],
};

/** Жанровые наборы, при которых жанр книги считается «определившим набор». */
const GENRE_CANONS = new Set<string>(
  canonicalizeGenres(Object.values(GENRE_SET_GENRES).flat(), { silent: true })
);

/**
 * Набор, рекомендуемый для выбранных жанров, или `undefined`.
 *
 * Перебор идёт в порядке приоритета (`GENRE_SET_IDS`), поэтому результат не
 * зависит от порядка чипов в интерфейсе. Пустой список даёт `undefined`: мастер
 * остаётся на базовом наборе и ничего в книгу не пишет.
 */
export function promptSetForGenres(genres: readonly string[] | null | undefined): GenrePromptSetId | undefined {
  const selected = canonicalizeGenres(genres ?? [], { silent: true });
  if (selected.length === 0) return undefined;
  for (const setId of GENRE_SET_IDS) {
    const setGenres = canonicalizeGenres(GENRE_SET_GENRES[setId], { silent: true });
    if (setGenres.some(genre => selected.includes(genre))) return setId;
  }
  return undefined;
}

/** `true`, если жанр покрыт хотя бы одним жанровым набором. */
export function genreCoveredBySet(genre: string): boolean {
  const canon = canonicalizeGenres([genre], { silent: true })[0];
  return canon ? GENRE_CANONS.has(canon) : false;
}

/** Полный контур: план → текст → критика → ревизия → мир. */
const CONTOUR_FULL: GenerationStepId[] = ['plan', 'text', 'critique', 'revision', 'world'];

/**
 * Короткий контур без «Критики»: в жанрах, где главный дефект текста — голос и
 * атмосфера, а не нестыковка фактов, ревизия и так правит слог, а отдельный
 * критик — осознанное дополнение автора, а не умолчание набора.
 */
const CONTOUR_LEAN: GenerationStepId[] = ['plan', 'text', 'revision', 'world'];

/**
 * Контур прогона по наборам — **поле профиля набора**, а не общий список.
 *
 * Раньше подсказка «Контур набора «…»» строилась из одного глобального массива:
 * имя набора подставлялось, а сам контур был одинаковым у всех, то есть подпись
 * обещала различие, которого в данных не было. Теперь каждый набор держит свой
 * контур — это и есть его рекомендация.
 *
 * Правило различия одно и объяснимо: «Критика» входит в контур жанров, где
 * основной дефект — дырка в логике и каноне (детектив, триллер, НФ, киберпанк,
 * постапокалипсис, ЛитРПГ), и не входит туда, где дефект — голос (фэнтези,
 * хоррор, романтика, историческое, сянься, YA). «Мир» есть везде: без него
 * Библия перестаёт пополняться.
 *
 * `Record<PromptSetId, …>` — страж: новый набор без контура не соберётся.
 */
export const GENRE_SET_STAGE_CONTOUR: Record<PromptSetId, GenerationStepId[]> = {
  base: CONTOUR_FULL,
  collection: CONTOUR_FULL,
  darkFantasy: CONTOUR_LEAN,
  epicFantasy: CONTOUR_LEAN,
  urbanFantasy: CONTOUR_LEAN,
  hardSciFi: CONTOUR_FULL,
  spaceOpera: CONTOUR_FULL,
  cyberpunk: CONTOUR_FULL,
  postApocalypse: CONTOUR_FULL,
  litRPG: CONTOUR_FULL,
  detective: CONTOUR_FULL,
  thriller: CONTOUR_FULL,
  horror: CONTOUR_LEAN,
  romance: CONTOUR_LEAN,
  historical: CONTOUR_LEAN,
  easternFantasy: CONTOUR_LEAN,
  ya: CONTOUR_LEAN,
  children: CONTOUR_LEAN,
  military: CONTOUR_FULL,
  hopepunk: CONTOUR_FULL,
};

/** Контур конкретного набора: этапы, которые он рекомендует включить. */
export function contourForPromptSet(promptSetId: PromptSetId): GenerationStepId[] {
  return GENRE_SET_STAGE_CONTOUR[promptSetId] ?? GENRE_SET_STAGE_CONTOUR.base;
}

/**
 * Рекомендуемый контур набора — **те же** этапы, которые добавляет кнопка.
 *
 * Это подсказка: автоматически пайплайн не меняется, потому что молчаливое
 * включение этапов через API — скрытый рост расходов. Этапы и канал выбирает
 * автор.
 */
export function genreSetStageHint(promptSetId: PromptSetId = 'base'): string {
  return contourForPromptSet(promptSetId)
    .map(step => STEP_LABELS[step])
    .join(' → ');
}
