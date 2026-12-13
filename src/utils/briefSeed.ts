import { CreativeBrief, SENTENCE_START_WORDS } from '../types/creativeBrief';

/**
 * Детерминированная «структура из брифа»: болванки глав, сюжетные линии/арки,
 * стартовые персонажи и локации. Из одного разобранного брифа всегда получается
 * один и тот же сид — это база, которую при желании уточняет LLM («Сеятель»).
 */
export interface BriefSeed {
  chapters: { title: string; plan: string }[];
  plotLines: { name: string; description: string }[];
  characters: { name: string; description: string }[];
  locations: { name: string; description: string }[];
}

/** Нейтральная болванка — добирается до целевого числа глав. */
const NEUTRAL_PLAN = 'Болванка главы: план будет уточнён по ходу генерации.';
/** Ограничение длины заголовка главы по словам. */
const TITLE_WORD_LIMIT = 8;

interface SeedChapterPlan {
  plan: string;
  isFinale: boolean;
  neutral: boolean;
}

/** Короткий заголовок главы: первая фраза события, до 6–8 слов. */
function shortTitle(text: string, fallback: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return fallback;

  const firstSentence = normalized.split(/[.!?…]/)[0] || normalized;
  const cleaned = firstSentence.replace(/^\s*(?:[-–—*•]|\d{1,2}[.)])\s*/, '').trim();
  const words = cleaned.split(' ').filter(Boolean);
  const limited = words.slice(0, TITLE_WORD_LIMIT).join(' ');
  return (limited || cleaned || normalized).trim() || fallback;
}

/**
 * Похоже ли имя на имя, а не на обрывок предложения.
 *
 * Имя — 1–4 слова с заглавной, без знаков предложения и без местоимений/союзов
 * в начале. Декоративная точка («Порт Кальвейн.») снимается вызывающим кодом
 * до проверки, чтобы не терять нормальные названия из брифа.
 */
export function isPlausibleEntityName(name: string): boolean {
  const text = name.replace(/\s+/g, ' ').trim().replace(/[.!?…]+$/, '').trim();
  if (!text) return false;

  const words = text.split(' ');
  if (words.length > 4) return false;
  if (!/^\p{Lu}/u.test(text)) return false;
  if (SENTENCE_START_WORDS.has(words[0].toLowerCase())) return false;
  if (/[.!?…]/.test(text)) return false;
  return true;
}

/**
 * Делит элемент списка на «имя» и «описание» по разделителям `—`, `–`, `:` и `(`.
 * «Иван — протагонист» → `{ name: 'Иван', description: 'протагонист' }`. Если
 * разделителя нет, описание пустое. Строка, которая похожа на продолжение
 * предложения, именем не становится: она возвращается как описание без имени
 * и приклеивается к предыдущей сущности в `buildBriefSeed`.
 */
export function splitNameAndDescription(item: string): { name: string; description: string } {
  const text = (item || '').replace(/\s+/g, ' ').trim();
  if (!text) return { name: '', description: '' };

  const match = text.match(/^(.+?)\s*(?:—|–|:|\(|\s-\s)\s*(.+)$/);
  let name = text;
  let description = '';
  if (match) {
    const candidateName = match[1].trim();
    const candidateDescription = match[2].replace(/\)\s*$/, '').trim();
    if (candidateName && candidateDescription) {
      name = candidateName;
      description = candidateDescription;
    }
  }

  // Точка в конце названия — типографский мусор, а не часть имени.
  name = name.replace(/\s*[.!?…]+$/, '').trim();
  if (!isPlausibleEntityName(name)) {
    return { name: '', description: text };
  }
  return { name, description };
}

/** Ключ имени для дедупа: регистр, `ё/е` и знаки не различают дубли. */
function entityNameKey(name: string): string {
  return name
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[.,;:!?…«»"'`]/g, '')
    .trim();
}

/** Склеивает описания, не теряя текст. */
function joinDescriptions(...parts: string[]): string {
  return parts.map(part => (part || '').trim()).filter(Boolean).join(' ').trim();
}

/**
 * Нормализация списка именованных сущностей: обрывки без имени приклеиваются
 * к предыдущему описанию, дубли по имени схлопываются, пустые имена не
 * создают сущность. Порядок и `Book.creativeBrief` не меняются.
 */
export function dedupeEntities(
  items: Array<{ name: string; description: string }>
): Array<{ name: string; description: string }> {
  const result: Array<{ name: string; description: string }> = [];
  for (const item of items) {
    const rawName = (item.name || '').trim();
    const description = (item.description || '').trim();
    const name = rawName.replace(/\s*[.!?…]+$/, '').trim();

    if (!name || !isPlausibleEntityName(name)) {
      // Нет имени — это хвост предыдущего описания. Если предыдущего нет,
      // обрывок выбрасывается: новой сущности из него не будет.
      const orphan = joinDescriptions(name || rawName, description);
      if (orphan && result.length > 0) {
        const prev = result[result.length - 1];
        prev.description = joinDescriptions(prev.description, orphan);
      }
      continue;
    }

    const key = entityNameKey(name);
    const existing = result.find(entity => entityNameKey(entity.name) === key);
    if (existing) {
      existing.description = joinDescriptions(existing.description, description);
      continue;
    }
    result.push({ name, description });
  }
  return result;
}

/** Гигиена сида: убирает имена-предложения и дубли в персонажах и локациях. */
export function normalizeBriefSeed(seed: BriefSeed): BriefSeed {
  return {
    ...seed,
    characters: dedupeEntities(seed.characters),
    locations: dedupeEntities(seed.locations),
  };
}

/** Доводит список глав до точного числа, оставляя финал последним. */
function fitChapterCount(plans: SeedChapterPlan[], target?: number): SeedChapterPlan[] {
  if (!target || target <= 0 || plans.length === 0) return plans;
  if (plans.length === target) return plans;

  // Финал — последний элемент с флагом isFinale (если он вообще есть).
  let finaleItem: SeedChapterPlan | null = null;
  for (const plan of plans) {
    if (plan.isFinale) finaleItem = plan;
  }
  const nonFinale = finaleItem ? plans.filter(p => p !== finaleItem) : plans.slice();

  if (plans.length > target) {
    if (finaleItem) {
      const head = nonFinale.slice(0, Math.max(0, target - 1));
      return [...head, finaleItem];
    }
    return plans.slice(0, target);
  }

  const padCount = target - plans.length;
  const padding: SeedChapterPlan[] = Array.from({ length: padCount }, () => ({
    plan: NEUTRAL_PLAN,
    isFinale: false,
    neutral: true,
  }));
  return finaleItem ? [...nonFinale, ...padding, finaleItem] : [...nonFinale, ...padding];
}

/**
 * Строит детерминированный сид структуры из разобранного брифа.
 *
 * - Главы: сцены-крючки → открывающие главы, поворотные события → главы, финал →
 *   последняя глава. Если событий нет — одна глава из конфликта/арки. При заданном
 *   `targetChapterCount` список добирается/обрезается до точного числа (финал — последний).
 * - Сюжетные линии: «Главный конфликт» / «Арка героя» / «Финал и развязка».
 * - Персонажи и локации: из секций брифа; «Имя — описание» делится на имя и роль,
 *   а первому персонажу без своей роли в описание идёт арка.
 */
/**
 * Сохраняет сюжетные линии детерминированного сида в уточнённом/чат-сиде.
 *
 * «Сеятель» и чат могут вернуть более сильную структуру, но не обязаны
 * повторять строки «Правила мира» и «Игра». Без этого новые поля брифа
 * терялись бы ровно в том пути, который автор считает основным.
 */
export function mergeBriefSeedPlotLines(
  seed: BriefSeed,
  fallback: BriefSeed | null | undefined
): BriefSeed {
  if (!fallback) return seed;
  const names = new Set(seed.plotLines.map(line => line.name));
  const extra = fallback.plotLines.filter(line => !names.has(line.name));
  return extra.length > 0 ? { ...seed, plotLines: [...seed.plotLines, ...extra] } : seed;
}

export function buildBriefSeed(
  brief: CreativeBrief | null | undefined,
  targetChapterCount?: number
): BriefSeed {
  const seed: BriefSeed = { chapters: [], plotLines: [], characters: [], locations: [] };
  if (!brief) return seed;

  // --- Главы ---
  const plans: SeedChapterPlan[] = [];
  const pushEvent = (text: string | undefined) => {
    const plan = (text || '').trim();
    if (plan) plans.push({ plan, isFinale: false, neutral: false });
  };

  for (const hook of brief.hooks || []) pushEvent(hook);
  for (const turn of brief.turningPoints || []) pushEvent(turn);
  if (brief.finale?.trim()) plans.push({ plan: brief.finale.trim(), isFinale: true, neutral: false });

  if (plans.length === 0) {
    const premise = [
      brief.conflict,
      brief.mechanism,
      brief.cost,
      brief.game,
      brief.arc,
    ]
      .map(item => item?.trim())
      .filter(Boolean)
      .join('\n\n');
    if (premise) {
      plans.push({ plan: premise, isFinale: false, neutral: false });
    }
  }

  seed.chapters = fitChapterCount(plans, targetChapterCount).map((item, idx) => ({
    title: item.neutral ? `Глава ${idx + 1}` : shortTitle(item.plan, `Глава ${idx + 1}`),
    plan: item.plan,
  }));

  // --- Сюжетные линии / арки ---
  const addPlotLine = (name: string, description?: string) => {
    const text = (description || '').trim();
    if (text) seed.plotLines.push({ name, description: text });
  };
  addPlotLine('Главный конфликт', brief.conflict);
  addPlotLine('Правила мира', brief.rules);
  addPlotLine('Игра', brief.game);
  addPlotLine('Арка героя', brief.arc);
  addPlotLine('Финал и развязка', brief.finale);

  // --- Персонажи / локации ---
  // Элементы вида «Иван — протагонист» раскладываются на имя и роль; первому
  // персонажу в описание идёт арка, если своей роли в брифе не было. Перед этим
  // нормализуем список: обрывки приклеиваются к предыдущему описанию, дубли
  // схлопываются, сущности с пустым именем не создаются.
  seed.characters = (brief.characters || []).map(item => splitNameAndDescription(item));
  seed.locations = (brief.locations || []).map(item => splitNameAndDescription(item));

  const normalized = normalizeBriefSeed(seed);
  const arcText = brief.arc?.trim();
  seed.characters = normalized.characters.map((item, idx) => ({
    name: item.name,
    description: item.description || (idx === 0 && arcText ? arcText : ''),
  }));
  seed.locations = normalized.locations;

  return seed;
}
