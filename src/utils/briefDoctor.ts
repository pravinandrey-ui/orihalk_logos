import {
  BRIEF_COMPONENT_LABELS,
  BRIEF_SECTIONS,
  HIGH_LEVERAGE_BRIEF_KEYS,
  type BriefSectionKey,
  type CreativeBrief,
} from '../types/creativeBrief';
import { detectBriefMarker } from '../types/creativeBriefSections';

/**
 * «Доктор брифа»: детерминированные вопросы по пустым местам входа.
 *
 * Это не LLM-интервью, а быстрый чек перед архитектором: поле, вопрос и причина.
 * Модель здесь не нужна — вопросы фиксированы, ответы автор вписывает в бриф.
 * Grill с моделью (Q14c) добавляет уточнения и варианты, но не заменяет этот слой.
 */
export type BriefDoctorGapKey = BriefSectionKey | 'finale-price';

export interface BriefDoctorGap {
  key: BriefDoctorGapKey;
  label: string;
  question: string;
  why: string;
}

export interface BriefDoctorReport {
  ok: boolean;
  gaps: BriefDoctorGap[];
  /** Готовый список вопросов для копирования в чат/себе. */
  questions: string[];
}

const QUESTIONS: Record<Exclude<BriefDoctorGapKey, 'finale-price'>, string> = {
  mechanism: 'Что в мире работает не так, как у нас? Назови правило и что оно запрещает.',
  rules: 'Что нельзя и что случится при нарушении?',
  cost: 'Кто платит за это и чем? Назови конкретную потерю.',
  game: 'Какая игра повторяется? Кто игроки, какой ход, что значит выиграть?',
  finale: 'Что герой выбирает в финале и что теряет? Это выбор с ценой, а не «победа».',
  conflict: '',
  arc: '',
  turningPoints: '',
  hooks: '',
  characters: '',
  locations: '',
};

const WHY: Record<Exclude<BriefDoctorGapKey, 'finale-price'>, string> = {
  mechanism: 'Без правила архитектор придумает его сам — обычно жанровым клише.',
  rules: 'Без запрета механизм всесилен; конфликт перестаёт стоить.',
  cost: 'Без цены выбор героя ничего не теряет, и финал не оплачивается.',
  game: 'Без повторяющейся игры главы становятся набором эпизодов.',
  finale: 'Финал должен быть выбором с ценой, иначе это остановка, а не развязка.',
  conflict: '',
  arc: '',
  turningPoints: '',
  hooks: '',
  characters: '',
  locations: '',
};

const FINALE_PRICE_RE = /(выбир|реша|теря|плат|отда|цена|ценой|расплат|отказ|жертв|лиша)/iu;

function labelFor(key: BriefSectionKey): string {
  return BRIEF_COMPONENT_LABELS.find(group => group.key === key)?.label ?? key;
}

/** Вопросы по пустым полям красной зоны и финалу без цены. */
export function buildBriefDoctor(
  brief: CreativeBrief | null | undefined
): BriefDoctorReport {
  if (!brief) {
    return {
      ok: false,
      gaps: [],
      questions: [],
    };
  }

  const gaps: BriefDoctorGap[] = [];
  for (const key of HIGH_LEVERAGE_BRIEF_KEYS) {
    const group = BRIEF_COMPONENT_LABELS.find(item => item.key === key);
    if (group && group.get(brief).some(item => item.trim().length > 0)) continue;
    gaps.push({
      key,
      label: labelFor(key),
      question: QUESTIONS[key],
      why: WHY[key],
    });
  }

  const finale = (brief.finale || '').trim();
  if (!finale) {
    gaps.push({
      key: 'finale',
      label: labelFor('finale'),
      question: QUESTIONS.finale,
      why: WHY.finale,
    });
  } else if (!FINALE_PRICE_RE.test(finale)) {
    gaps.push({
      key: 'finale-price',
      label: 'Финал без цены',
      question: 'Финал описан, но без цены. Что герой теряет, выбирая этот финал?',
      why: 'Финал без потери читается как «победа», а не как выбор.',
    });
  }

  const limited = gaps.slice(0, 5);
  return {
    ok: limited.length === 0,
    gaps: limited,
    questions: limited.map(gap => gap.question),
  };
}

/**
 * Мягкий критерий «принято» для ответа grill. Не блокирует переход: показывает,
 * чего не хватает, чтобы автор сам решил, достаточно ли ответа. Критерии
 * фиксированы в коде, а не отданы модели.
 */
export interface BriefAnswerCheck {
  accepted: boolean;
  missing?: string;
}

const ANSWER_RULES: Partial<
  Record<Exclude<BriefDoctorGapKey, 'finale-price'>, { test: RegExp; missing: string }>
> = {
  mechanism: {
    test: /(не так|иначе|только|нельзя|запрещ|не может|не работает|обмен|ценой)/iu,
    missing: 'Нужно правило и запрет: что именно нельзя и почему.',
  },
  rules: {
    test: /(если|иначе|тогда|последств|плат|теря|умр|исчез|будет|запрещ)/iu,
    missing: 'Нужно ограничение и последствие нарушения.',
  },
  cost: {
    test: /(теря|плат|отда|жертв|лиша|расплач|ценой|цену|цена)/iu,
    missing: 'Нужен субъект и глагол потери: кто и чем платит.',
  },
  game: {
    test: /(игрок|ход|выигр|проигр|ставк|правил|партия|обмен)/iu,
    missing: 'Нужны игроки, повторяющийся ход и условие выигрыша.',
  },
  finale: {
    test: /(выбир|реша|теря|плат|отда|цена|ценой|отказ)/iu,
    missing: 'Нужен выбор героя и цена, а не «победа».',
  },
};

/** Проверка ответа по ключу: длина + обязательные смысловые сигналы. */
export function checkBriefAnswer(key: BriefDoctorGapKey, answer: string): BriefAnswerCheck {
  const text = answer.trim();
  if (text.length < 12) {
    return { accepted: false, missing: 'Слишком коротко: добавьте конкретное решение.' };
  }
  if (key === 'finale-price') {
    return /(теря|плат|отда|цена|ценой|отказ|жертв)/iu.test(text)
      ? { accepted: true }
      : { accepted: false, missing: 'Нужна конкретная потеря, а не общее «станет другим».' };
  }
  const rule = ANSWER_RULES[key];
  if (!rule) return { accepted: true };
  return rule.test.test(text)
    ? { accepted: true }
    : { accepted: false, missing: rule.missing };
}

/** Экранирует строки ответа, которые разбор брифа принял бы за новый раздел. */
function escapeSectionMarkers(answer: string): string {
  return answer
    .split(/\r?\n/)
    .map(line => {
      if (detectBriefMarker(line) === null) return line;
      // Zero-width после первого символа: текст выглядит как есть, но
      // `detectBriefMarker`/фаззи-правила больше не видят метку. Без этого
      // ответ «Цена: каждое заклинание…» создавал новый раздел и следующий
      // ответ доктора мог съесть хвост предыдущего.
      const first = [...line][0] ?? '';
      return `${first}\u200B${line.slice(first.length)}`;
    })
    .join('\n');
}

/** Границы раздела: заголовок находится по тем же правилам, что и разбор брифа. */
function sectionRange(
  lines: string[],
  key: BriefSectionKey
): { start: number; end: number } | null {
  const start = lines.findIndex(line => detectBriefMarker(line) === key);
  if (start < 0) return null;
  let end = start + 1;
  // Конец — любой следующий заголовок брифа, включая синонимы и человеческие
  // заголовки («ПРАВИЛА:», «**ФИНАЛ**»). Раньше искали только `##`, и ответ
  // доктора мог съесть соседний раздел.
  while (end < lines.length && detectBriefMarker(lines[end]) === null) end += 1;
  return { start, end };
}

/**
 * Вставляет/заменяет раздел брифа, не трогая остальные.
 *
 * Заголовок сохраняется в каноническом виде `## МЕТКА`: разбор и так принимает
 * синонимы, а канон убирает дубли «МЕХАНИЗМ:» + «## МЕХАНИЗМ».
 */
export function upsertBriefSection(
  raw: string,
  key: BriefSectionKey,
  answer: string
): string {
  const text = escapeSectionMarkers(answer).trim();
  if (!text) return raw;
  const section = BRIEF_SECTIONS.find(item => item.key === key);
  if (!section) return raw;
  const marker = section.marker;
  const lines = raw.replace(/\s+$/g, '').split(/\r?\n/);
  const range = sectionRange(lines, key);
  if (!range) {
    return [raw.trim(), '', marker, text].filter(Boolean).join('\n');
  }
  const next = [
    ...lines.slice(0, range.start),
    marker,
    text,
    '',
    ...lines.slice(range.end),
  ];
  return next.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Дописывает ответ в существующий раздел, не заменяя его.
 *
 * Нужно для `finale-price`: вопрос спрашивает только о цене, а выбор героя уже
 * написан. Замена `## ФИНАЛ` целиком стирала сам финал.
 */
export function appendBriefSection(
  raw: string,
  key: BriefSectionKey,
  answer: string
): string {
  const text = escapeSectionMarkers(answer).trim();
  if (!text) return raw;
  const section = BRIEF_SECTIONS.find(item => item.key === key);
  if (!section) return raw;
  const lines = raw.replace(/\s+$/g, '').split(/\r?\n/);
  const range = sectionRange(lines, key);
  if (!range) return upsertBriefSection(raw, key, text);
  const bodyEnd = range.end;
  // Пустые строки перед следующим заголовком не копим.
  let insertAt = bodyEnd;
  while (insertAt > range.start + 1 && !lines[insertAt - 1].trim()) insertAt -= 1;
  const next = [
    ...lines.slice(0, insertAt),
    text,
    '',
    ...lines.slice(insertAt),
  ];
  return next.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Применяет ответы доктора к сырому брифу. `finale-price` дописывает цену в `## ФИНАЛ`. */
export function applyBriefDoctorAnswers(
  raw: string,
  answers: Partial<Record<BriefDoctorGapKey, string>>
): string {
  let next = raw;
  for (const [key, answer] of Object.entries(answers)) {
    if (!answer?.trim()) continue;
    if (key === 'finale-price') {
      next = appendBriefSection(next, 'finale', answer);
      continue;
    }
    next = upsertBriefSection(next, key as BriefSectionKey, answer);
  }
  return next;
}
