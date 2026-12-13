import { CreativeBrief } from '../types/creativeBrief';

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
 * Делит элемент списка на «имя» и «описание» по разделителям `—`, `–`, `:` и `(`.
 * «Иван — протагонист» → `{ name: 'Иван', description: 'протагонист' }`. Если
 * разделителя нет, описание пустое, а вся строка остаётся именем.
 */
export function splitNameAndDescription(item: string): { name: string; description: string } {
  const text = (item || '').replace(/\s+/g, ' ').trim();
  if (!text) return { name: '', description: '' };

  const match = text.match(/^(.+?)\s*(?:—|–|:|\(|\s-\s)\s*(.+)$/);
  if (!match) return { name: text, description: '' };

  const name = match[1].trim();
  const description = match[2].replace(/\)\s*$/, '').trim();
  if (!name || !description) return { name: text, description: '' };
  return { name, description };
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
  // персонажу в описание идёт арка, если своей роли в брифе не было.
  const arcText = brief.arc?.trim();
  seed.characters = (brief.characters || [])
    .map(item => splitNameAndDescription(item))
    .filter(item => !!item.name)
    .map((item, idx) => ({
      name: item.name,
      description: item.description || (idx === 0 && arcText ? arcText : ''),
    }));

  seed.locations = (brief.locations || [])
    .map(item => splitNameAndDescription(item))
    .filter(item => !!item.name);

  return seed;
}
