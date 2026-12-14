/**
 * Названия глав для структуры книги из мастера настройки.
 *
 * «Архитектор книги» — модель, а не калькулятор: на просьбу «ровно N глав» она
 * может вернуть восемь названий вместо двенадцати или тринадцать вместо
 * двенадцати. Раньше мастер показывал «сколько получилось», и книга появлялась с
 * чужим числом глав. Теперь список приводится к плановому числу: недостающие
 * главы получают номерное имя, лишние обрезаются.
 *
 * Модуль чистый (без React и сторов), поэтому проверяется unit-тестом.
 */

/** Пара «название + план» — то, что книга хранит в `Chapter`. */
export interface OutlineChapterTitle {
  title: string;
  plan: string;
  /** Контракт сцены из ответа архитектора: бит, действие, сдвиг. */
  scenePlan?: import('../types/scenePlan').ScenePlan;
}

interface FittedOutline {
  /** Ровно `count` глав: названия модели + номерные заглушки. */
  outline: OutlineChapterTitle[];
  /** Сколько названий дала модель (для подсказки «8 из 12»). */
  fromModel: number;
}

/** Номерная заглушка — то же имя, что у новой главы без названия. */
function numberedTitle(index: number): string {
  return `Глава ${index + 1}`;
}

/**
 * Приводит структуру к ровно `count` главам.
 *
 * Пустое название модели заменяется на «Глава N»: пустая строка в дереве глав
 * читалась бы как сбой, а не как отсутствие названия.
 */
export function fitOutlineToCount(
  outline: readonly OutlineChapterTitle[],
  count: number
): FittedOutline {
  const target = Math.max(1, Math.round(count) || 1);
  const source = outline.slice(0, target);
  const fromModel = source.filter(item => (item.title || '').trim().length > 0).length;

  const fitted: OutlineChapterTitle[] = [];
  for (let index = 0; index < target; index += 1) {
    const item = source[index];
    const title = (item?.title || '').trim();
    fitted.push({
      title: title || numberedTitle(index),
      plan: (item?.plan || '').trim(),
      ...(item?.scenePlan ? { scenePlan: item.scenePlan } : {}),
    });
  }

  return { outline: fitted, fromModel };
}

/**
 * Подсказка мастера, когда модель дала меньше названий, чем плановых глав.
 * `null` — объяснять нечего (названий хватило или больше).
 */
export function describeOutlineTitles(fitted: FittedOutline, count: number): string | null {
  if (fitted.fromModel >= fitted.outline.length) return null;
  return `Названий от модели: ${fitted.fromModel} из ${count} — остальные пронумерованы`;
}
