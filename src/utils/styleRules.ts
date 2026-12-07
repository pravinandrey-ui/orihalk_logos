/**
 * Правила стиля книги и гибкость манеры — один шов рендера в промпт.
 *
 * Правила (`styleRules`) и «избегать» (`styleAvoid`) — обобщённые формулировки
 * автора, а не цитаты: они уходят в стилевой блок всем, кто пишет и правит
 * текст (`buildBookStyleBlock`). Здесь же живёт дедуп и лимиты, поэтому ни
 * диалог правил, ни модалка стиля не могут записать в книгу два одинаковых
 * пункта или превысить потолок.
 *
 * Гибкость (`styleVariance`) — осознанная смена поведения: `undefined`
 * трактуется как `balanced`, потому что прежняя формулировка «операторы
 * выполняются буквально» и была причиной однообразия. Точка зрения и
 * тональность не варьируются ни в одном режиме.
 */
import {
  DEFAULT_STYLE_VARIANCE,
  STYLE_AVOID_MAX,
  STYLE_RULE_MAX,
  STYLE_RULES_MAX,
  STYLE_VARIANCE_HINTS,
  STYLE_VARIANCE_IDS,
  STYLE_VARIANCE_LABELS,
  type StyleVariance,
} from '../types/styleFeedback';

/** Пункт правила: пробелы схлопнуты, маркеры списка сняты, длина ограничена. */
export function normalizeStyleRule(text: string, max = STYLE_RULE_MAX): string {
  const flat = (text || '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—•*]+/, '')
    .replace(/^\d+[.)]\s*/, '')
    .trim();
  if (!flat) return '';
  if (flat.length <= max) return flat;
  const slice = flat.slice(0, max);
  const cut = slice.lastIndexOf(' ');
  return `${(cut > max * 0.5 ? slice.slice(0, cut) : slice).replace(/[,;:—–-]+$/, '').trimEnd()}…`;
}

/** Ключ дедупа: регистр, пунктуация и лишние пробелы не различают правила. */
export function styleRuleKey(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Нормализованный список без пустых пунктов и повторов (порядок сохраняется). */
export function normalizeStyleRules(rules: Array<string | null | undefined>, max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rules) {
    const rule = normalizeStyleRule(String(raw ?? ''));
    if (!rule) continue;
    const key = styleRuleKey(rule);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(rule);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Слияние нового пункта с существующими: дедуп по нормализованному ключу и
 * потолок списка. Новый пункт не встаёт на место старого — лишний отбрасывается,
 * поэтому «правила только растут по одному».
 */
export function mergeStyleRule(
  existing: Array<string | null | undefined>,
  incoming: string,
  max = STYLE_RULES_MAX
): string[] {
  return normalizeStyleRules([...(existing || []), incoming], max);
}

/** Слияние набора пунктов (диалог правил применяет их одной записью). */
export function mergeStyleRules(
  existing: Array<string | null | undefined>,
  incoming: Array<string | null | undefined>,
  max: number
): string[] {
  return normalizeStyleRules([...(existing || []), ...(incoming || [])], max);
}

/** Есть ли пункт в списке (регистр и пунктуация не важны). */
export function hasStyleRule(
  existing: Array<string | null | undefined>,
  candidate: string
): boolean {
  const key = styleRuleKey(candidate);
  if (!key) return false;
  return (existing || []).some(rule => styleRuleKey(rule || '') === key);
}

/** Стилевая часть книги, которую видит рендер правил. */
interface StyleRuleSources {
  styleRules?: string[];
  styleAvoid?: string[];
}

/**
 * Текстовые блоки правил для промпта: `''` — правил нет, и промпт не меняется
 * (пустых заголовков-сирот не остаётся).
 */
export function renderStyleRulesBlock(config?: StyleRuleSources | null): string {
  const rules = normalizeStyleRules(config?.styleRules || [], STYLE_RULES_MAX);
  const avoid = normalizeStyleRules(config?.styleAvoid || [], STYLE_AVOID_MAX);
  const blocks: string[] = [];
  if (rules.length > 0) {
    const list = rules.map((rule, index) => `${index + 1}. ${rule}`).join('\n');
    blocks.push(
      `[ПРАВИЛА СТИЛЯ КНИГИ]\n${list}\nЭти правила задал автор книги. Применяй их как ориентир манеры, а не как текст, который нужно пересказать.`
    );
  }
  if (avoid.length > 0) {
    const list = avoid.map(rule => `- ${rule}`).join('\n');
    blocks.push(
      `[ИЗБЕГАТЬ В ЭТОЙ КНИГЕ]\n${list}\nЭти приёмы и штампы в книге запрещены.`
    );
  }
  return blocks.join('\n\n');
}

/** Нормализация режима гибкости: неизвестное и `undefined` — `balanced`. */
export function normalizeStyleVariance(variance?: string | null): StyleVariance {
  return (STYLE_VARIANCE_IDS as string[]).includes(variance || '')
    ? (variance as StyleVariance)
    : DEFAULT_STYLE_VARIANCE;
}

/**
 * Строка «Гибкость манеры: …» стилевого блока. Общая часть про точку зрения и
 * тональность есть всегда: варьируются средства, а не рамка повествования.
 */
export function styleVarianceInstruction(variance?: string | null): string {
  const mode = normalizeStyleVariance(variance);
  return `Гибкость манеры: ${STYLE_VARIANCE_LABELS[mode]} — ${STYLE_VARIANCE_HINTS[mode]}. Точку зрения и тональность не меняй: они заданы профилем и от главы к главе не варьируются.`;
}
