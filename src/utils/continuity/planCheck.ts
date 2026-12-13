/**
 * Проверка доступности сцены до прозы: предметы, названные в `scenePlan.needs`,
 * должны быть у POV-героя, а не у кого-то другого.
 *
 * Это детерминированная часть Q2: «кто держит» известно из Библии. Знания и
 * причинность сюда не входят — их проверяет модель. Функция ничего не блокирует
 * и не пишет в книгу: она возвращает подсказки для диагностики/плана.
 */
import type { Book } from '../../types/book';
import type { Chapter } from '../../types/chapter';
import type { ScenePlan } from '../../types/scenePlan';

export interface SceneAvailabilityIssue {
  kind: 'item-not-held' | 'item-owner-missing';
  message: string;
  itemName: string;
}

function normalize(value: string): string {
  return value.toLocaleLowerCase('ru-RU').replace(/\s+/g, ' ').trim();
}

/** Ищет имя сущности в тексте; регистр не важен, падежные окончания терпимы. */
function mentions(text: string, name: string): boolean {
  const haystack = normalize(text).match(/[\p{L}\p{N}]+/gu) ?? [];
  const words = normalize(name).match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0) return false;
  return words.every(word => {
    // Для коротких слов («Дон», «Я») требуем точного совпадения: стем из двух
    // букв дал бы ложные срабатывания на каждом предлоге.
    const stem = word.length >= 5 ? word.slice(0, word.length - 1) : word;
    return haystack.some(token => {
      if (token === word) return true;
      if (stem.length < 4 || !token.startsWith(stem)) return false;
      // Допускаем падежное окончание (1–2 буквы), но не другое слово:
      // «письмо» → «письму», а «письменный стол» — не письмо.
      const suffix = token.length - stem.length;
      return suffix <= 2;
    });
  });
}

/**
 * Предметы из `needs`, которые есть в Библии, но числятся не за POV-героем.
 *
 * Если POV не назван или не найден в Библии, проверка молчит: без героя
 * «у кого предмет» не с чем сравнивать.
 */
export function checkSceneAvailability(
  book: Book,
  chapter: Pick<Chapter, 'scenePlan'>
): SceneAvailabilityIssue[] {
  const plan: ScenePlan | undefined = chapter.scenePlan;
  if (!plan?.needs?.trim()) return [];

  const characters = book.entities.characters;
  const povName = normalize(plan.pov ?? '');
  const pov =
    characters.find(character => normalize(character.name) === povName) ??
    characters.find(character => mentions(plan.pov ?? '', character.name));
  if (!pov) return [];

  const issues: SceneAvailabilityIssue[] = [];
  for (const item of book.entities.items) {
    if (!mentions(plan.needs, item.name)) continue;
    const owner = item.ownerId
      ? characters.find(character => character.id === item.ownerId)
      : undefined;
    if (item.ownerId && !owner) {
      issues.push({
        kind: 'item-owner-missing',
        itemName: item.name,
        message: `Предмет «${item.name}» нужен в сцене, но его владелец не найден в Библии.`,
      });
      continue;
    }
    const heldByPov = (pov.inventory ?? []).some(
      entry => entry === item.id || normalize(entry) === normalize(item.name)
    );
    if (owner && owner.id !== pov.id && !heldByPov) {
      issues.push({
        kind: 'item-not-held',
        itemName: item.name,
        message: `Предмет «${item.name}» нужен герою «${pov.name}», но записан на «${owner.name}».`,
      });
    }
  }
  return issues;
}
