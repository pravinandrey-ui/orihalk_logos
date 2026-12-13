/**
 * «Бриф» — проработанный во внешнем чате замысел книги, разобранный на
 * составляющие. Хранится в `Book.creativeBrief` (опционально).
 *
 * Бриф подаётся агентам **только при построении структуры** (`full`-скоуп:
 * «Архитектор книги» и «Сеятель из брифа»). В промпты отдельных глав он больше
 * не инжектится — «память» брифа для глав держится на синопсисе книги и на
 * планах, которые из брифа и создаются (`utils/briefSeed.ts`).
 *
 * Распознавание заголовков живёт отдельно — `types/creativeBriefSections.ts`;
 * здесь только содержимое: разбор пунктов, подписи разделов и контекст для
 * промптов.
 */
import { detectSectionKey, stripDecoration } from './creativeBriefSections';

export {
  BRIEF_SECTIONS,
  MARKER_TO_KEY,
  buildBriefSectionContract,
  detectBriefMarker,
} from './creativeBriefSections';
export type { BriefSection } from './creativeBriefSections';

export interface CreativeBrief {
  /** Главный конфликт и ставка героя. */
  conflict?: string;
  /** Механизм мира: что работает не как у нас. */
  mechanism?: string;
  /** Правила и запреты: что нельзя и что будет при нарушении. */
  rules?: string;
  /** Цена: кто платит и чем. */
  cost?: string;
  /** Игра: игроки, ходы, условие выигрыша. */
  game?: string;
  /** Внутренняя арка протагониста. */
  arc?: string;
  /** Целевой (наиболее сильный) финал. */
  finale?: string;
  /** Ключевые поворотные события, ведущие к финалу. */
  turningPoints?: string[];
  /** Сцены-крючки, открывающие первые главы. */
  hooks?: string[];
  /** Ключевые персонажи замысла (имена/роли). */
  characters?: string[];
  /** Места действия (локации, сеттинг). */
  locations?: string[];
  /** Полный сырой ответ внешнего чата — сохраняется в книге как есть. */
  raw?: string;
  /** Когда бриф был разобран (мс). */
  parsedAt?: number;
}

/** Область инъекции брифа в конкретного агента. Оставлен только `full`. */
type CreativeBriefScope = 'full';

/** Ключ компонента брифа. Единый для промпта, разбора, сида и UI. */
export type BriefSectionKey =
  | 'conflict'
  | 'mechanism'
  | 'rules'
  | 'cost'
  | 'game'
  | 'arc'
  | 'finale'
  | 'turningPoints'
  | 'hooks'
  | 'characters'
  | 'locations';

/**
 * Содержимое, написанное в самом заголовке после явного разделителя:
 * «Конфликт: месть за отца», «Арка героя — от циника». Заголовки-ярлыки
 * («Поворотные события», «Персонажи») содержимым не считаются — иначе обрывки
 * слов попадали бы в раздел вместо текста.
 */
function headingRemainder(line: string): string {
  const body = stripDecoration(line);
  const match = body.match(/[:—–=]\s*(.+)$/) || body.match(/\s-\s(.+)$/);
  if (!match) return '';
  return match[1].replace(/[*_`]/g, '').trim();
}

/**
 * Местоимения, союзы и предлоги, с которых начинается продолжение описания,
 * а не имя новой сущности. Общие для разбора брифа и гигиены сида.
 */
export const SENTENCE_START_WORDS = new Set([
  'он', 'она', 'они', 'его', 'её', 'ее', 'их', 'это', 'этот', 'эта', 'эти',
  'себя', 'себе', 'через', 'поэтому', 'потому', 'но', 'а', 'и', 'когда',
  'пока', 'чтобы', 'так', 'также', 'затем', 'потом', 'однако', 'ведь',
  'хотя', 'если', 'не', 'ни', 'уже', 'ещё', 'еще',
]);

/** Маркер пункта списка в начале строки: «1.», «2)», «-», «•». */
const LIST_ITEM_MARKER = /^\s*(?:\d{1,2}\s*[.)\]:-]|[-–—*•·])\s+/;

/**
 * Консервативное узнавание строки-продолжения: строчное начало, местоимение
 * или союз в начале и признаки настоящего предложения. Пункты со списочным
 * маркером и явная структура «Имя — описание» продолжением не считаются —
 * новые нумерованные/маркированные элементы остаются отдельными.
 */
export function isContinuationLine(line: string): boolean {
  const text = line.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
  if (!text || LIST_ITEM_MARKER.test(text)) return false;

  const firstToken = (text.match(/^[\p{L}][\p{L}\p{N}-]*/u)?.[0] || '').toLowerCase();
  if (!firstToken) return false;
  if (!/^\p{Ll}/u.test(text) && !SENTENCE_START_WORDS.has(firstToken)) return false;

  // «Вера — хранительница…» — новый элемент, даже если первое слово совпало
  // с местоимением/союзом («Аня — …», «И — …»).
  if (/^.{1,60}?\s*(?:—|–|:|\()\s+/.test(text)) return false;

  // Признак предложения: знак в конце, точка/многоточие внутри или запятая.
  return /[.!?…,;:]$/.test(text) || /[.!?…]/.test(text.slice(0, -1)) || /,/.test(text);
}

/** Приклеивает строки-продолжения к предыдущей физической строке. */
function mergeContinuationLines(lines: string[]): string[] {
  const merged: string[] = [];
  for (const line of lines) {
    const text = line.trim();
    if (!text) continue;
    if (merged.length > 0 && isContinuationLine(text)) {
      merged[merged.length - 1] += ` ${text}`;
    } else {
      merged.push(text);
    }
  }
  return merged;
}

/** Делит тело раздела на под-элементы: строки, нумерация, маркеры, `;` и `·`. */
function toListItems(lines: string[]): string[] {
  // 0) Многосоставное описание может продолжаться на следующей строке без
  //    маркера. Такая строка — не новая сущность, а хвост предыдущего пункта.
  const joined = mergeContinuationLines(lines).join('\n').trim();
  if (!joined) return [];

  // 1) Нумерация «1.», «2)» и маркеры «-», «•», «·» — каждый элемент отдельно.
  // Решает не число кусков, а наличие маркера: у раздела из одного пункта
  // («1. Порт.») после `split` тоже один кусок, и нумерация оставалась в тексте.
  const byMarker = joined
    .split(/(?:^|\n)\s*(?:\d{1,2}\s*[.)\]:-]|[-–—*•·])\s+/)
    .map(part => part.trim())
    .filter(Boolean);
  const hasMarker = /(?:^|\n)\s*(?:\d{1,2}\s*[.)\]:-]|[-–—*•·])\s+/.test(joined);
  const byLines = hasMarker ? byMarker : joined.split(/\n+/);

  // 2) Внутри строки элементы могут быть перечислены через «;» и «·».
  const items: string[] = [];
  for (const part of byLines) {
    for (const chunk of part.split(/[;·]/)) {
      const item = chunk
        .replace(/^[\s\-–—*•·]+/, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (item.length > 1) items.push(item);
    }
  }

  // Дедуп с сохранением порядка.
  return Array.from(new Set(items));
}

/**
 * Разбирает ответ внешнего чата на составляющие брифа. Сначала пробуются точные
 * метки разделов (`## КОНФЛИКТ`, `КОНФЛИКТ:`, `[КОНФЛИКТ]`), затем — консервативные
 * фаззи-правила по строкам-заголовкам: слова-ключи внутри обычных абзацев ложных
 * разделов не создают. Каждый раздел фиксируется по первому появлению.
 */
export function parseCreativeBrief(text: string): CreativeBrief {
  const raw = (text || '').trim();
  if (!raw) return {};

  const sections: Partial<Record<BriefSectionKey, string[]>> = {};
  const opened = new Set<BriefSectionKey>();
  let current: BriefSectionKey | null = null;

  for (const line of raw.split(/\r?\n/)) {
    const key = detectSectionKey(line, { sectionOpen: current !== null });
    if (key && !opened.has(key)) {
      opened.add(key);
      current = key;
      if (!sections[key]) sections[key] = [];
      // Для строк-вопросов остаток заголовка — это сама формулировка вопроса,
      // её в тело раздела не переносим.
      const remainder = line.includes('?') ? '' : headingRemainder(line);
      if (remainder) sections[key]!.push(remainder);
      continue;
    }
    if (current) sections[current]!.push(line);
  }

  const textOf = (key: BriefSectionKey): string | undefined => {
    const lines = sections[key];
    if (!lines) return undefined;
    const joined = lines.join('\n').replace(/[ \t]+\n/g, '\n').trim();
    return joined.length > 1 ? joined : undefined;
  };

  const listOf = (key: BriefSectionKey): string[] | undefined => {
    const lines = sections[key];
    if (!lines) return undefined;
    const items = toListItems(lines);
    return items.length > 0 ? items : undefined;
  };

  return {
    raw,
    parsedAt: Date.now(),
    conflict: textOf('conflict'),
    mechanism: textOf('mechanism'),
    rules: textOf('rules'),
    cost: textOf('cost'),
    game: textOf('game'),
    arc: textOf('arc'),
    finale: textOf('finale'),
    turningPoints: listOf('turningPoints'),
    hooks: listOf('hooks'),
    characters: listOf('characters'),
    locations: listOf('locations'),
  };
}

/** Сколько ключевых компонентов распознано (для превью в мастере и карточке). */
export function countRecognizedComponents(brief: CreativeBrief | null | undefined): number {
  if (!brief) return 0;
  return BRIEF_COMPONENT_LABELS.filter(group =>
    group.get(brief).some(item => item.trim().length > 0)
  ).length;
}

/**
 * Подписи и извлекатели компонентов брифа — общие для разбора и UI.
 *
 * `key` связывает подпись с разделом разбора: по нему считается, какие разделы
 * автор вообще заявил в ответе чата (`declaredSectionKeys`).
 */
export const BRIEF_COMPONENT_LABELS: Array<{
  key: BriefSectionKey;
  label: string;
  get: (b: CreativeBrief) => string[];
}> = [
  { key: 'conflict', label: 'Конфликт', get: b => (b.conflict ? [b.conflict] : []) },
  { key: 'mechanism', label: 'Механизм мира', get: b => (b.mechanism ? [b.mechanism] : []) },
  { key: 'rules', label: 'Правила и запреты', get: b => (b.rules ? [b.rules] : []) },
  { key: 'cost', label: 'Цена', get: b => (b.cost ? [b.cost] : []) },
  { key: 'game', label: 'Игра', get: b => (b.game ? [b.game] : []) },
  { key: 'arc', label: 'Арка героя', get: b => (b.arc ? [b.arc] : []) },
  { key: 'finale', label: 'Финал', get: b => (b.finale ? [b.finale] : []) },
  { key: 'turningPoints', label: 'Поворотные события', get: b => b.turningPoints || [] },
  { key: 'hooks', label: 'Сцены-крючки', get: b => b.hooks || [] },
  { key: 'characters', label: 'Персонажи', get: b => b.characters || [] },
  { key: 'locations', label: 'Локации', get: b => b.locations || [] },
];

/**
 * Какие разделы вообще заявлены в сыром ответе чата.
 *
 * Тот же скан строк, что и в `parseCreativeBrief`: раздел считается заявленным
 * по первому появлению метки/заголовка, даже если тело осталось пустым.
 */
function declaredSectionKeys(raw: string): Set<BriefSectionKey> {
  const declared = new Set<BriefSectionKey>();
  let current: BriefSectionKey | null = null;
  for (const line of raw.split(/\r?\n/)) {
    const key = detectSectionKey(line, { sectionOpen: current !== null });
    if (key && !declared.has(key)) {
      declared.add(key);
      current = key;
    }
  }
  return declared;
}

/**
 * Базовые (исторические) разделы брифа. Новые поля входа — рекомендации:
 * старый бриф не должен внезапно становиться «неполным» после обновления.
 */
export const CORE_BRIEF_KEYS: BriefSectionKey[] = [
  'conflict',
  'arc',
  'finale',
  'turningPoints',
  'hooks',
  'characters',
  'locations',
];

/**
 * Все ли базовые разделы замысла распознаны.
 *
 * Один предикат для «показывать ли счётчик»: цифры («2 из 11», «11 из 11») нужны
 * только когда чего-то не хватает. Полностью распознанный замысел читается
 * спокойной строкой без чисел — иначе интерфейс хвалит сам себя. Рекомендуемые
 * поля (механизм/правила/цена/игра) считает отдельный `isHighLeverageBriefComplete`.
 */
export function isBriefComplete(brief: CreativeBrief | null | undefined): boolean {
  if (!brief) return false;
  return BRIEF_COMPONENT_LABELS.filter(group => CORE_BRIEF_KEYS.includes(group.key)).every(
    group => group.get(brief).some(item => item.trim().length > 0)
  );
}

/**
 * Поля входа, без которых архитектор заполняет пустоту клише: механизм мира,
 * правила/запреты, цена и игра. Это не весь бриф, а его «красная зона».
 */
export const HIGH_LEVERAGE_BRIEF_KEYS: BriefSectionKey[] = [
  'mechanism',
  'rules',
  'cost',
  'game',
];

/** Подписи пустых полей красной зоны — для «Здоровья брифа» и гейта. */
export function missingHighLeverageComponents(
  brief: CreativeBrief | null | undefined
): string[] {
  if (!brief) return [];
  return BRIEF_COMPONENT_LABELS.filter(
    group =>
      HIGH_LEVERAGE_BRIEF_KEYS.includes(group.key) &&
      !group.get(brief).some(item => item.trim().length > 0)
  ).map(group => group.label);
}

/** Компоненты брифа, которые остались пустыми (без привязки к сырому тексту). */
function emptyComponentGroups(brief: CreativeBrief) {
  return BRIEF_COMPONENT_LABELS.filter(
    group => !group.get(brief).some(item => item.trim().length > 0)
  );
}

/**
 * Чего в брифе не хватает **вообще** — подписи всех пустых разделов.
 *
 * Другой вопрос, чем у `unrecognizedBriefTail`: здесь важно, чего нет в брифе,
 * независимо от того, просили ли об этом чат. Источник чипов мастера
 * «Не распознано в замысле: …».
 */
export function missingBriefComponents(brief: CreativeBrief | null | undefined): string[] {
  if (!brief) return [];
  return emptyComponentGroups(brief).map(group => group.label);
}

/**
 * Хвост «не распознано: …» — одна формулировка на все места интерфейса.
 *
 * Перечисляет только разделы, которые автор **заявил** в ответе чата (метка
 * есть в `raw`), но парсер не смог наполнить: «не распознано: Персонажи».
 * Раздел, которого в тексте не было вовсе, в хвост не попадает — за «чего не
 * хватает вообще» отвечает `missingBriefComponents`.
 *
 * Если `raw` нет (бриф собран не из чата), поведение прежнее — перечисляем всё
 * пустое: другого источника «заявленного» у нас нет.
 */
export function unrecognizedBriefTail(brief: CreativeBrief | null | undefined): string | null {
  if (!brief) return null;
  const raw = brief.raw?.trim();
  const declared = raw ? declaredSectionKeys(raw) : null;
  const missing = emptyComponentGroups(brief)
    .filter(group => (declared ? declared.has(group.key) : true))
    .map(group => group.label);
  if (missing.length === 0) return null;
  return `не распознано: ${missing.join(', ')}`;
}

/** Все распознанные компоненты брифа в виде подписанных групп. */
export function recognizedBriefGroups(
  brief: CreativeBrief | null | undefined
): Array<{ label: string; items: string[] }> {
  if (!brief) return [];
  return BRIEF_COMPONENT_LABELS.map(group => ({ label: group.label, items: group.get(brief) })).filter(
    group => group.items.length > 0
  );
}

/**
 * Собирает текстовый контекст брифа (только `full`). Используется при построении
 * структуры книги — «Архитектором книги» и «Сеятелем из брифа».
 */
export function buildCreativeBriefContext(
  brief: CreativeBrief | undefined,
  scope: CreativeBriefScope = 'full'
): string {
  if (!brief) return '';

  const parts: string[] = [];
  const addField = (label: string, value?: string) => {
    const trimmed = value?.trim();
    if (trimmed) parts.push(`${label}: ${trimmed}`);
  };
  const addList = (label: string, items?: string[]) => {
    const clean = (items || []).map(item => item.trim()).filter(Boolean);
    if (clean.length > 0) parts.push(`${label}: ${clean.join('; ')}`);
  };

  if (scope === 'full') {
    addField('Главный конфликт и ставка', brief.conflict);
    addField('Механизм мира', brief.mechanism);
    addField('Правила и запреты', brief.rules);
    addField('Цена и кто платит', brief.cost);
    addField('Игра', brief.game);
    addField('Внутренняя арка героя', brief.arc);
    addField('Целевой финал', brief.finale);
    addList('Поворотные события', brief.turningPoints);
    addList('Сцены-крючки', brief.hooks);
    addList('Ключевые персонажи', brief.characters);
    addList('Места действия', brief.locations);
  }

  if (parts.length === 0) return '';
  return `\n[ПРОРАБОТАННЫЙ ЗАМЫСЕЛ (из внешнего чата)]\n${parts.join('\n')}\nУчитывай этот замысел и не противоречь ему.`;
}
