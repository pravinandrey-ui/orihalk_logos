/**
 * Разбор свободного текста `chapter.plan` на структурные элементы.
 *
 * План — это текст, который пишет пользователь или Архитектор сюжета, но часть
 * блоков в него добавляет само приложение (`ContextPanel`: «Итог прошлой главы»,
 * «Ориентиры из предыдущей главы», «Задачи в работу…»; `WritingWorkspace`:
 * «Ориентир из идей Writer», «Идеи развития (из предложений Writer)»). Чтобы
 * показывать их отдельными карточками, текст режется на абзацы-чанки
 * (`\n{2,}`), и чанк становится блоком, если его первая строка выглядит как
 * заголовок «<метка>: …».
 *
 * Разбор намеренно неразрушающий: незнакомый заголовок всё равно становится
 * блоком (нейтральный тон) и остаётся в разметке, а всё нераспознанное
 * сохраняется как свободный текст «как есть». Парсер — чистая функция без
 * побочных эффектов, поэтому его поведение закреплено юнит-тестами.
 */

/** Ключи блоков, которые приложение добавляет в план программно. */
type PlanBlockKey = 'previousSummary' | 'previousGuidelines' | 'tasks' | 'ideas';

/** Цветовой акцент блока. Фиолетовый зарезервирован под primary CTA. */
export type PlanBlockTone = 'amber' | 'sky' | 'emerald' | 'indigo' | 'neutral';

/** Имя иконки блока — UI разворачивает его в конкретный компонент lucide. */
export type PlanBlockIcon = 'flag' | 'compass' | 'list-checks' | 'lightbulb' | 'dot';

interface PlanBlockStyle {
  /** Заголовок по умолчанию (если метка в тексте выглядит иначе). */
  title: string;
  tone: PlanBlockTone;
  icon: PlanBlockIcon;
}

interface PlanBlockMeta extends PlanBlockStyle {
  key: PlanBlockKey;
  /** Префиксы метки в нижнем регистре; сравнение идёт по началу строки. */
  prefixes: string[];
}

const PLAN_BLOCK_REGISTRY: PlanBlockMeta[] = [
  {
    key: 'previousSummary',
    title: 'Итог прошлой главы',
    tone: 'amber',
    icon: 'flag',
    prefixes: ['итог прошлой главы'],
  },
  {
    key: 'previousGuidelines',
    title: 'Ориентиры из предыдущей главы',
    tone: 'sky',
    icon: 'compass',
    prefixes: ['ориентиры из предыдущей главы'],
  },
  {
    key: 'tasks',
    title: 'Задачи в работу',
    tone: 'emerald',
    icon: 'list-checks',
    prefixes: ['задачи в работу'],
  },
  {
    key: 'ideas',
    title: 'Идеи развития',
    tone: 'indigo',
    icon: 'lightbulb',
    prefixes: ['идеи развития', 'ориентир из идей writer'],
  },
];

/** Стиль нераспознанного блока: нейтральный, но заметный. */
const PLAN_BLOCK_FALLBACK: PlanBlockStyle = {
  title: '',
  tone: 'neutral',
  icon: 'dot',
};

/** Стиль по ключу блока (`'other'` — нейтральный fallback). */
export function planBlockStyle(labelKey: PlanBlockKey | 'other'): PlanBlockStyle {
  if (labelKey === 'other') return PLAN_BLOCK_FALLBACK;
  const meta = PLAN_BLOCK_REGISTRY.find(entry => entry.key === labelKey);
  return meta ?? PLAN_BLOCK_FALLBACK;
}

/** Реестр по метке из текста плана; `null` — метка неизвестна. */
export function matchPlanBlock(label: string): PlanBlockMeta | null {
  const normalized = label.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) return null;
  return PLAN_BLOCK_REGISTRY.find(entry =>
    entry.prefixes.some(prefix => normalized.startsWith(prefix))
  ) ?? null;
}

interface PlanBodySegment {
  kind: 'body';
  id: string;
  text: string;
}

export interface PlanBlockSegment {
  kind: 'block';
  id: string;
  /** Исходный чанк целиком — на случай, если понадобится показать текст как есть. */
  raw: string;
  /** Метка из текста («Задачи в работу», «Ориентиры из предыдущей главы», …). */
  label: string;
  labelKey: PlanBlockKey | 'other';
  /** Нумерованные/маркированные пункты блока — по порядку следования. */
  items: string[];
  /** Остальной текст блока (в порядке следования строк). */
  body: string;
}

type PlanSegment = PlanBodySegment | PlanBlockSegment;

/** «<метка>: …» — метка до 64 символов, без двоеточий и переводов строк. */
const LABEL_RE = /^([^:\n]{1,64}?):[ \t]*(.*)$/;
/** Пункт списка: «1.», «1)», «-», «•», «*». */
const ITEM_RE = /^\s*(?:\d{1,3}[.)]|[-–—•*])\s+(.+)$/;
/** Метки с такими знаками — не заголовки, а обычный текст («Герой вошёл. Он...»). */
const SENTENCE_PUNCTUATION_RE = /[.!?…;]/;

function isHeadingLabel(label: string): boolean {
  const trimmed = label.trim();
  return trimmed.length > 0 && !SENTENCE_PUNCTUATION_RE.test(trimmed);
}

/**
 * Разбирает план на сегменты. Порядок сегментов и их текст сохраняются:
 * `parseChapterPlan(plan)` при склейке `text`/`raw` даёт исходный текст без
 * потерь (нормализуются только отступы абзацев).
 */
export function parseChapterPlan(plan: string): PlanSegment[] {
  if (!plan || !plan.trim()) return [];

  const chunks = plan
    .split(/\n{2,}/)
    .map(chunk => chunk.trim())
    .filter(Boolean);

  return chunks.map((chunk, index): PlanSegment => {
    const lines = chunk.split('\n');
    const head = lines[0].match(LABEL_RE);
    const label = head?.[1]?.trim() ?? '';

    if (!head || !isHeadingLabel(label)) {
      return { kind: 'body', id: `body-${index}`, text: chunk };
    }

    const inline = head[2]?.trim() ?? '';
    const candidates = inline ? [inline, ...lines.slice(1)] : lines.slice(1);
    const items: string[] = [];
    const bodyLines: string[] = [];

    for (const line of candidates) {
      const item = line.match(ITEM_RE);
      if (item) items.push(item[1].trim());
      else if (line.trim()) bodyLines.push(line.trim());
    }

    const meta = matchPlanBlock(label);
    return {
      kind: 'block',
      id: `block-${index}`,
      raw: chunk,
      label,
      labelKey: meta?.key ?? 'other',
      items,
      body: bodyLines.join('\n'),
    };
  });
}

/**
 * Сколько ориентиров в плане: считаются **пункты** блоков, а не блоки — иначе
 * кнопка «В работу → план (2)» обещала бы два пункта, а чип показывал «1
 * ориентир». Блок без списка (например, «Итог прошлой главы: …») — один пункт.
 */
export function countPlanItems(segments: PlanSegment[]): number {
  return segments.reduce((total, segment) => {
    if (segment.kind !== 'block' || segment.labelKey === 'other') return total;
    return total + (segment.items.length > 0 ? segment.items.length : segment.body ? 1 : 0);
  }, 0);
}

/** Из общего числа ориентиров — сколько перенесено из идей (блок «Задачи в работу»). */
export function countCarriedPlanItems(segments: PlanSegment[]): number {
  return segments.reduce((total, segment) => {
    if (segment.kind !== 'block' || segment.labelKey !== 'tasks') return total;
    return total + (segment.items.length > 0 ? segment.items.length : segment.body ? 1 : 0);
  }, 0);
}

/** Абзацы плана в порядке следования (`\n{2,}` — граница абзаца). */
function splitPlanChunks(plan: string): string[] {
  return plan
    .split(/\n{2,}/)
    .map(chunk => chunk.trim())
    .filter(Boolean);
}

/** Склейка пунктов и текста двух блоков одного типа — без дублей, с дедупом. */
function mergeBlockSegments(existing: PlanBlockSegment, incoming: PlanBlockSegment): string {
  const items = [...existing.items];
  for (const item of incoming.items) {
    const key = item.trim().toLowerCase();
    if (key && !items.some(existingItem => existingItem.trim().toLowerCase() === key)) {
      items.push(item.trim());
    }
  }

  const seen = new Set<string>();
  const bodyLines: string[] = [];
  for (const line of [existing.body, incoming.body]) {
    for (const raw of (line || '').split('\n')) {
      const trimmed = raw.trim();
      const key = trimmed.toLowerCase();
      if (!trimmed || seen.has(key)) continue;
      seen.add(key);
      bodyLines.push(trimmed);
    }
  }

  // Метка сохраняется такой, какой была в плане: у неё может быть уточнение
  // («Задачи в работу (из идей главы 2)»), и переписывать его — терять контекст.
  const head = `${existing.label}:`;
  return [head, ...items.map((item, index) => `${index + 1}. ${item}`), bodyLines.join('\n')]
    .filter(line => line !== '')
    .join('\n');
}

/**
 * Перенос блока в план без дублей.
 *
 * Блок того же типа (по реестру `PLAN_BLOCK_REGISTRY`) **заменяется**:
 * пункты объединяются с дедупом, номерки перенумеровываются. Свободный текст
 * пользователя и нераспознанные блоки остаются на месте — новый блок просто
 * дописывается в конец. Повторный перенос тех же идей не меняет план.
 */
export function mergePlanBlock(plan: string, block: string): string {
  const incomingText = (block ?? '').trim();
  if (!incomingText) return plan ?? '';

  const current = (plan ?? '').trim();
  if (!current) return incomingText;

  const chunks = splitPlanChunks(current);
  const appended: string[] = [];

  for (const segment of parseChapterPlan(incomingText)) {
    if (segment.kind === 'body' || segment.labelKey === 'other') {
      appended.push(segment.kind === 'body' ? segment.text : segment.raw);
      continue;
    }

    const index = chunks.findIndex(chunk => {
      const [parsed] = parseChapterPlan(chunk);
      return parsed?.kind === 'block' && parsed.labelKey === segment.labelKey;
    });

    if (index < 0) {
      appended.push(segment.raw);
      continue;
    }

    const [existing] = parseChapterPlan(chunks[index]);
    if (!existing || existing.kind !== 'block') {
      appended.push(segment.raw);
      continue;
    }

    chunks[index] = mergeBlockSegments(existing, segment);
  }

  return [...chunks, ...appended].join('\n\n');
}

/** Однострочный превью-«хвост» плана для свёрнутой секции. */
export function planPreview(plan: string, maxLength = 120): string {
  const flat = (plan || '').replace(/\s+/g, ' ').trim();
  if (flat.length <= maxLength) return flat;
  return `${flat.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}
