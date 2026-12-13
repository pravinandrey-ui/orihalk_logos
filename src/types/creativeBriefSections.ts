/**
 * Распознавание разделов «брифа» — отдельный слой от разбора содержимого.
 *
 * Здесь живёт вся эвристика заголовков: контракт разделов (`BRIEF_SECTIONS`),
 * точные метки (`## КОНФЛИКТ`, синонимы) и фаззи-правила для «человеческих»
 * заголовков. Вынесено из `creativeBrief.ts`, чтобы файл разбора не распухал:
 * у эвристики свой повод меняться (новые синонимы меток), у разбора — свой (как
 * режем списки на пункты).
 *
 * Правило, которое дороже всего обошлось: **пункт списка — это содержимое**, а
 * не заголовок. Пока раздел открыт, фаззи-распознавание работает только для
 * «чистых» заголовков, иначе «1. Иван — протагонист…» переключало раздел на
 * «арку», и шаблонный ответ распознавался «6 из 7».
 *
 * Зависимость односторонняя: сюда — только типы, обратно — значения. Иначе
 * `MARKER_TO_KEY` считался бы до инициализации `BRIEF_SECTIONS`.
 */
import type { BriefSectionKey } from './creativeBrief';

/**
 * Раздел контракта брифа: метка, которую просим во внешнем чате, и подсказка
 * «что писать». Один источник правды: и промпт мастера, и разборщик, и справки
 * в UI берут разделы отсюда — дрейф между «что просим» и «что разбираем» исключён.
 */
export interface BriefSection {
  key: BriefSectionKey;
  /** Метка раздела — именно её ищет разбор (`## КОНФЛИКТ`). */
  marker: string;
  /** Подпись раздела в UI. */
  label: string;
  /** Текст-раздел (абзац) или список под-элементов. */
  kind: 'text' | 'list';
  /** Подсказка для UI: что писать в разделе. */
  hint: string;
  /** Образец строк раздела — из него собирается контракт вывода. */
  template: string[];
}

export const BRIEF_SECTIONS: BriefSection[] = [
  {
    key: 'conflict',
    marker: '## КОНФЛИКТ',
    label: 'Конфликт',
    kind: 'text',
    hint: 'Главный конфликт и что стоит на кону для героя.',
    template: ['Главный конфликт и что стоит на кону для героя.'],
  },
  {
    key: 'mechanism',
    marker: '## МЕХАНИЗМ',
    label: 'Механизм мира',
    kind: 'text',
    hint: 'Что в мире работает не так, как у нас: правило, механизм, необычное.',
    template: ['Механизм мира: что работает не так, как у нас.'],
  },
  {
    key: 'rules',
    marker: '## ПРАВИЛА',
    label: 'Правила и запреты',
    kind: 'text',
    hint: 'Что нельзя, что будет при нарушении, какие ограничения у механизма.',
    template: ['Правила и запреты: что нельзя и что будет при нарушении.'],
  },
  {
    key: 'cost',
    marker: '## ЦЕНА',
    label: 'Цена',
    kind: 'text',
    hint: 'Кто платит за механизм и чем: потеря, плата, расплата.',
    template: ['Цена: кто платит и чем.'],
  },
  {
    key: 'game',
    marker: '## ИГРА',
    label: 'Игра',
    kind: 'text',
    hint: 'Какая игра повторяется: игроки, ходы, условие выигрыша.',
    template: ['Игра: игроки, ходы и условие выигрыша.'],
  },
  {
    key: 'arc',
    marker: '## АРКА',
    label: 'Арка героя',
    kind: 'text',
    hint: 'Внутренняя арка протагониста: от чего к чему он меняется.',
    template: ['Внутренняя арка протагониста: от чего к чему он меняется.'],
  },
  {
    key: 'finale',
    marker: '## ФИНАЛ',
    label: 'Финал',
    kind: 'text',
    hint: 'Самый сильный целевой финал.',
    template: ['Самый сильный целевой финал.'],
  },
  {
    key: 'turningPoints',
    marker: '## ПОВОРОТЫ',
    label: 'Поворотные события',
    kind: 'list',
    hint: '3–5 поворотных событий, ведущих к финалу — по одному в строке.',
    template: [
      '1. Первое поворотное событие.',
      '2. Второе поворотное событие.',
      '3. …',
    ],
  },
  {
    key: 'hooks',
    marker: '## КРЮЧКИ',
    label: 'Сцены-крючки',
    kind: 'list',
    hint: 'Сцены-крючки, которые откроют первые главы — по одной в строке.',
    template: [
      '1. Сцена-крючок для первой главы.',
      '2. Сцена-крючок для следующей главы.',
    ],
  },
  {
    key: 'characters',
    marker: '## ПЕРСОНАЖИ',
    label: 'Персонажи',
    kind: 'list',
    hint: 'Имя — роль и характер (по одному персонажу в строке).',
    template: [
      '1. Иван — протагонист, от чего к чему меняется.',
      '2. Мария — наставница, которая скрывает правду.',
    ],
  },
  {
    key: 'locations',
    marker: '## ЛОКАЦИИ',
    label: 'Локации',
    kind: 'list',
    hint: 'Название — короткое описание (по одной локации в строке).',
    template: [
      '1. Порт Кальвейн — туманная гавань контрабандистов.',
      '2. Собор на холме — место последней встречи.',
    ],
  },
];

/** Синонимы меток: как ещё пользователь/чат может назвать раздел. */
const SECTION_ALIASES: Record<BriefSectionKey, string[]> = {
  conflict: ['КОНФЛИКТ', 'ГЛАВНЫЙ КОНФЛИКТ', 'КОНФЛИКТ И СТАВКА', 'СТАВКА'],
  mechanism: ['МЕХАНИЗМ', 'МЕХАНИЗМ МИРА', 'КАК РАБОТАЕТ МИР', 'НЕОБЫЧНОЕ'],
  rules: ['ПРАВИЛА', 'ПРАВИЛА МИРА', 'ЗАПРЕТЫ', 'ОГРАНИЧЕНИЯ'],
  cost: ['ЦЕНА', 'КТО ПЛАТИТ', 'ПЛАТА', 'РАСПЛАТА'],
  game: ['ИГРА', 'ИГРЫ', 'ИГРОКИ', 'ПРАВИЛА ИГРЫ'],
  arc: ['АРКА', 'АРКА ГЕРОЯ', 'ВНУТРЕННЯЯ АРКА', 'АРКА ПРОТАГОНИСТА'],
  finale: ['ФИНАЛ', 'ФИНАЛ И РАЗВЯЗКА', 'РАЗВЯЗКА', 'ЦЕЛЕВОЙ ФИНАЛ'],
  turningPoints: [
    'ПОВОРОТЫ',
    'ПОВОРОТ',
    'ПОВОРОТНЫЕ СОБЫТИЯ',
    'ПОВОРОТНЫЕ ТОЧКИ',
    'КЛЮЧЕВЫЕ СОБЫТИЯ',
  ],
  hooks: ['КРЮЧКИ', 'СЦЕНЫ-КРЮЧКИ', 'СЦЕНЫ КРЮЧКИ', 'ОТКРЫВАЮЩИЕ СЦЕНЫ'],
  characters: ['ПЕРСОНАЖИ', 'КЛЮЧЕВЫЕ ПЕРСОНАЖИ', 'ГЕРОИ', 'КЛЮЧЕВЫЕ ГЕРОИ', 'ДЕЙСТВУЮЩИЕ ЛИЦА'],
  locations: ['ЛОКАЦИИ', 'КЛЮЧЕВЫЕ ЛОКАЦИИ', 'МЕСТА ДЕЙСТВИЯ', 'МЕСТО ДЕЙСТВИЯ', 'СЕТТИНГ'],
};

/** Карта точных меток: `КОНФЛИКТ` → `conflict` (синонимы включены). */
export const MARKER_TO_KEY: Record<string, BriefSectionKey> = (() => {
  const map: Record<string, BriefSectionKey> = {};
  for (const section of BRIEF_SECTIONS) {
    for (const alias of SECTION_ALIASES[section.key]) map[alias] = section.key;
  }
  return map;
})();

/** Синонимы, отсортированные по длине: длинные метки проверяются раньше коротких. */
const ALIASES_BY_LENGTH: string[] = Object.keys(MARKER_TO_KEY).sort((a, b) => b.length - a.length);

// Порядок фаззи-правил важен: более специфичные темы проверяются раньше.
// «Поворотные события, ведущие к финалу» должны стать turningPoints, а не finale;
// «главный конфликт героя» — conflict, а не characters. `arc` НЕ ловит слово
// «протагонист»: шаблон раздела «Персонажи» начинается с «Иван — протагонист…»,
// и такое совпадение уводило первый пункт персонажей в арку.
const SECTION_RULES: Array<{ key: BriefSectionKey; pattern: RegExp }> = [
  { key: 'mechanism', pattern: /механизм|как работает|не так, как у нас|необычн/i },
  { key: 'game', pattern: /игр[аыу]|игрок|выигр|\bходы\b/i },
  { key: 'rules', pattern: /правил|запрет|ограничен/i },
  { key: 'cost', pattern: /(?<![а-яё])цена|(?<![а-яё])цены|плат[аи]|расплат|теряет/i },
  { key: 'turningPoints', pattern: /поворотн|ключев\w*\s+событ/i },
  { key: 'hooks', pattern: /крючк|открывающ\w*\s+глав/i },
  { key: 'conflict', pattern: /конфликт|стоит на кону|ставк/i },
  { key: 'arc', pattern: /арк[аиу]|развити[ея]\s+геро/ },
  { key: 'characters', pattern: /персонаж|геро[ий]|протагонист/i },
  { key: 'locations', pattern: /локаци|место действия|сеттинг/i },
  { key: 'finale', pattern: /финал|развязк/i },
];

const detectFuzzySectionKey = (line: string): BriefSectionKey | null => {
  for (const rule of SECTION_RULES) {
    if (rule.pattern.test(line)) return rule.key;
  }
  return null;
};

/** Строка похожа на заголовок раздела (а не на обычную фразу повествования). */
const isHeadingLike = (line: string): boolean => {
  const trimmed = line.trim();
  return (
    /^\s*(?:#{1,6}\s|\*{1,2}|_{1,2})/.test(line) ||
    /^\s*\d{1,2}\s*[.)\]:-]\s*/.test(line) ||
    /^\s*[-–—*•·]\s/.test(line) ||
    /\?\s*$/.test(trimmed) ||
    /:\s*$/.test(trimmed)
  );
};

/**
 * Строка — «чистый» заголовок раздела, а не пункт списка и не проза.
 *
 * Метка `## …` — всегда заголовок. Строка-вопрос — тоже заголовок, и это
 * правило стоит **до** проверки нумерации: шаблон брифа — нумерованные вопросы
 * («2. Какая внутренняя арка у протагониста?»), и раньше «арка» терялась, потому
 * что строка считалась пунктом списка. Нумерованный/маркированный пункт без
 * вопроса — всегда содержимое. Короткая строка без знаков конца предложения —
 * тоже заголовок («Персонажи», «Арка героя»).
 */
const isCleanHeading = (line: string): boolean => {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^\s*#{1,6}\s/.test(line)) return true;
  if (/\?\s*$/.test(trimmed)) return true;
  if (/^\s*(?:\d{1,2}\s*[.)\]:-]|[-–—*•·])\s*/.test(line)) return false;
  if (/[.!?…]\s*$/.test(trimmed)) return false;
  return trimmed.length <= 60 && trimmed.split(/\s+/).length <= 6;
};

/** Снимает маркеры, нумерацию, markdown- и скобочные обёртки со строки. */
export const stripDecoration = (line: string): string =>
  line
    .replace(/^\s*#{1,6}\s*/, '')
    .replace(/^\s*[[(]\s*/, '')
    .replace(/^\s*[-–—*•·]+\s*/, '')
    .replace(/^\s*\d{1,2}\s*[.)\]:-]?\s*/, '')
    .replace(/[*_`>]/g, '')
    .replace(/\s*[\])]\s*$/, '')
    .trim();

/** Приводит возможную метку к виду карты: верхний регистр, без разделителей на конце. */
const normalizeMarker = (line: string): string =>
  stripDecoration(line)
    .replace(/\s*[:—–-]+\s*$/, '')
    .replace(/\.\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

/**
 * Ищет в строке точную метку раздела: `## КОНФЛИКТ`, `КОНФЛИКТ:`, `[КОНФЛИКТ]`,
 * `**ПОВОРОТЫ**`, `ПЕРСОНАЖИ — список`. Обычная проза («Конфликт героя
 * внутренний…») меткой не считается.
 */
export function detectBriefMarker(line: string): BriefSectionKey | null {
  const normalized = normalizeMarker(line);
  if (!normalized) return null;
  if (MARKER_TO_KEY[normalized]) return MARKER_TO_KEY[normalized];

  // «КОНФЛИКТ: месть за отца» — метка стоит до разделителя.
  const head = normalized.split(/[:—–]/)[0].trim();
  if (head && MARKER_TO_KEY[head]) return MARKER_TO_KEY[head];

  // «ПОВОРОТЫ 1. …», «ПЕРСОНАЖИ (список)» — метка с продолжением в той же строке.
  const body = stripDecoration(line);
  const upper = body.toUpperCase();
  for (const alias of ALIASES_BY_LENGTH) {
    if (!upper.startsWith(alias)) continue;
    const rest = body.slice(alias.length);
    // После метки допустимы только разделитель, скобка, под-элемент или конец строки.
    if (!/^\s*(?:$|[:—–-]|[[({]|\d{1,2}\s*[.)\]]|[-–—*•·]\s)/.test(rest)) continue;

    // Защита от прозы: метка должна быть записана заглавными (или как заголовок).
    const rawHead = body.slice(0, alias.length);
    if (rawHead === rawHead.toUpperCase() || isHeadingLike(line)) return MARKER_TO_KEY[alias];
  }

  return null;
}

/**
 * Ключ раздела для строки: сначала точные метки, потом фаззи-правила.
 *
 * `sectionOpen` — уже открыт какой-то раздел. Пока он открыт, фаззи-правила
 * применяются только к «чистым» заголовкам: пункт списка («1. Иван —
 * протагонист, …») остаётся содержимым текущего раздела.
 */
export function detectSectionKey(
  line: string,
  options: { sectionOpen: boolean }
): BriefSectionKey | null {
  const marker = detectBriefMarker(line);
  if (marker) return marker;
  if (!isHeadingLike(line)) return null;
  if (options.sectionOpen && !isCleanHeading(line)) return null;
  return detectFuzzySectionKey(line);
}

/** Контракт вывода: ровно тот формат, который разбирает `parseCreativeBrief`. */
export function buildBriefSectionContract(): string {
  const lines: string[] = [
    'Отвечай строго по разделам ниже. Метка раздела — отдельной строкой, под-элементы — с новой строки.',
    '',
  ];

  for (const section of BRIEF_SECTIONS) {
    lines.push(section.marker);
    lines.push(...section.template);
    lines.push('');
  }

  return lines.join('\n').trim();
}
