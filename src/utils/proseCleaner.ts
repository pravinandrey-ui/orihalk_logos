import { Book } from '../types/book';
import { escapeRegex } from './strings';
import { cutServiceEcho, isServiceEchoLine } from './serviceEcho';
import { sanitizeText } from './textHygiene';

export interface ProseGenerationResult {
  prose: string;
  /**
   * Название главы из мета-блока (`[НАЗВАНИЕ]: …`). Модель называет главу
   * осмысленно; применяется только к главе с названием-заглушкой
   * (`utils/chapterAutoTitle.ts`).
   */
  title?: string;
  summary?: string;
  continuationSuggestions?: string[];
  /** Похоже, ответ модели оборвался: нет мета-блока и текст кончается не точкой. */
  truncationSuspected?: boolean;
}

/**
 * Очищает сгенерированный литературный текст от технических артефактов:
 * - Тегов рассуждения <think>...</think> (DeepSeek-R1, Qwen etc.)
 * - Markdown-кодовых блоков ```markdown ... ```
 * - Вводных служебных фраз ("Вот текст главы:", "Глава 1: ...")
 * - Служебного блока саммари и предложений продолжения (если попал в текст)
 * - Лишних управляющих символов и избыточных пустых строк
 */
export function cleanGeneratedProse(raw: string): string {
  if (!raw) return '';

  let text = raw;

  // 1. Удаление тегов <think>...</think> (включая незакрытые в случае прерывания)
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  text = text.replace(/<think>[\s\S]*$/gi, ''); // если тег не успел закрыться

  // 2. Снятие Markdown code blocks (```markdown ... ``` или ```text ... ``` или просто ``` ... ```)
  text = text.trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```[a-zA-Z0-9_-]*\s*\n?/, '');
    text = text.replace(/\n?```\s*$/, '');
  }

  // Удаляем изолированные кодовые маркеры внутри текста если они появились
  text = text.replace(/^```[a-zA-Z0-9_-]*\s*$/gm, '');

  // 3. Удаление блока метаданных/саммари из основного художественного текста.
  // Делаем это консервативно: режем только по строке-«шапке» блока — заголовку
  // МЕТАДАННЫЕ_ГЛАВЫ / САММАРИ / ИТОГИ ГЛАВЫ, опционально обрамлённому
  // разделителями ---/===/скобками. Слово «саммари», случайно начавшее обычную
  // строку повествования (например, «Саммари его мыслей…»), больше не обрезает текст.
  const metaKeyword =
    '(?:МЕТАДАННЫЕ[ \\t_-]?ГЛАВЫ|САММАРИ(?:[ \\t]+И[ \\t]+ПРОДОЛЖЕНИЕ)?|ИТОГИ[ \\t_-]?ГЛАВЫ)';
  const metadataSplitterRegex = new RegExp(
    '\\n+[ \\t]*(?:(?:-{3,}|={3,})[ \\t]*|\\[[ \\t]*)?' +
      metaKeyword +
      '[ \\t]*(?:\\]|-{3,}|={3,})?[ \\t]*:?[ \\t]*(?=\\n|$)[\\s\\S]*$',
    'i'
  );
  text = text.replace(metadataSplitterRegex, '');

  // 4. Удаление типичных префиксов и служебных ремарок LLM в начале
  const metaPrefixRegexes = [
    // Метка снимается только с явным разделителем (`Текст главы:`), иначе
    // «Текст главы.» или «Глава 1. Он вошёл» — это уже сама проза.
    /^\s*(\*{1,3}|_{1,3})?(Текст\s+главы|Глава\s+\d+[^:\n]*|Художественный\s+текст|Черновик)(\*{1,3}|_{1,3})?\s*[:：]\s*/i,
    /^\s*\[(Текст\s+главы|Глава\s+\d+|Черновик)\]\s*/i,
    /^\s*(Вот\s+(готовый\s+)?(текст\s+главы|отредактированный\s+текст|продолжение|вариант)[^:\n]*:?)\s*\n+/i,
    /^\s*(Конечно!|Разумеется!|С удовольствием!)\s+(Вот\s+[^:\n]*:?)\s*\n+/i,
  ];

  for (const regex of metaPrefixRegexes) {
    text = text.replace(regex, '');
  }

  // 5. Удаление типичных завершающих пожеланий модели в конце
  const metaSuffixRegexes = [
    // «Надеюсь, вам понравилось» встречается и без существительного — режем оба вида.
    /\n+\s*(Надеюсь,\s+((этот\s+текст|глава|продолжение)\s+)?вам\s+понравилось?|Дайте\s+знать,\s+если\s+нужно\s+(что-то\s+исправить|продолжить)|Если\s+хотите,\s+можем\s+перейти\s+к\s+следующей\s+главе)[^\n]*$/i,
    /\n+\s*\[(Конец\s+главы|Конец\s+текста)\]\s*$/i,
  ];

  for (const regex of metaSuffixRegexes) {
    text = text.replace(regex, '');
  }

  // 6. Нормализация пробелов и пустых строк (не более 2 пустых строк подряд)
  text = text.replace(/\r\n/g, '\n');
  text = text.replace(/\n{3,}/g, '\n\n');

  return text.trim();
}

/**
 * Заголовок мета-блока: `[САММАРИ]`, `САММАРИ И ПРОДОЛЖЕНИЕ`, `САММАРИ ГЛАВЫ`,
 * `МЕТАДАННЫЕ_ГЛАВЫ`, `ИТОГИ ГЛАВЫ`, `Идеи для следующей главы` — опционально в
 * скобках и двоеточием (обычным или полноширинным).
 */
const META_HEADING =
  '(?:САММАРИ(?:\\s+(?:И\\s+ПРОДОЛЖЕНИЕ|ГЛАВЫ))?|МЕТАДАННЫЕ[\\s_-]?ГЛАВЫ|ИТОГИ[\\s_-]?ГЛАВЫ|ИДЕИ(?:\\s+ДЛЯ)?(?:\\s+СЛЕДУЮЩЕЙ)?(?:\\s+ГЛАВЫ)?|ПРЕДЛОЖЕНИЯ(?:\\s+ДЛЯ\\s+ПРОДОЛЖЕНИЯ)?|ВАРИАНТЫ(?:\\s+РАЗВИТИЯ)?)';

/** Строка целиком является заголовком блока (двоеточие необязательно). */
const META_HEADING_ONLY = new RegExp(`^\\s*\\[?\\s*${META_HEADING}\\s*\\]?\\s*[:：]?\\s*$`, 'i');

/**
 * Заголовок с продолжением на той же строке — режем только когда после него стоит
 * двоеточие. Это защищает обычную прозу, случайно начинающуюся со «Идеи…»/«Итог…»,
 * от вырезания.
 */
const META_HEADING_WITH_TEXT = new RegExp(
  `^\\s*\\[?\\s*${META_HEADING}\\s*\\]?\\s*[:：]\\s*`,
  'i'
);

/**
 * Приводит текст мета-блока (саммари, идеи продолжения) к чистому виду: снимает
 * заголовки вида `[САММАРИ]:`/`Саммари главы:`, лидирующие двоеточия (обычные и
 * полноширинные) и маркеры списка (`1.`, `1)`, `-`, `*`, `•`).
 *
 * Единый хелпер для парсера, записи в стор и рендера — иначе баг с ведущими
 * символами возвращается на каком-то из слоёв (см. BUG-1).
 */
export function normalizeMetaText(raw: string): string {
  if (!raw) return '';
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(rawLine => {
      const line = META_HEADING_ONLY.test(rawLine)
        ? ''
        : rawLine.replace(META_HEADING_WITH_TEXT, '');
      return line
        .replace(/^[\s:：]+/, '')
        .replace(/^(\d+[.)]|[-*•])\s*/, '')
        .replace(/\s+$/, '');
    })
    .join('\n');
  return cleaned.replace(/^\n+/, '').replace(/\n+$/, '').trim();
}

/** Завершается ли текст знаком конца предложения (а не обрывом на полуслове). */
function endsWithSentenceTerminator(text: string): boolean {
  const trimmed = text.trimEnd();
  if (!trimmed) return false;
  return /[.!?…»”"')\]]$/.test(trimmed);
}

/**
 * Разделяет сгенерированный ответ ИИ на чистый художественный текст
 * и извлеченное саммари с предложениями для продолжения
 */
/**
 * Разбор ответа прозы на текст и служебный хвост.
 *
 * Легаси-совместимость: дефолтный Мастер прозы служебного блока больше не просит
 * (паспорт главы собирает агент `chapterMeta`), но свои агенты, внешние промпты и
 * старые книги могут его вернуть — тогда хвост отделяется здесь и в прозу не
 * попадает.
 */
export function splitProseAndContinuation(rawText: string): ProseGenerationResult {
  if (!rawText) {
    return { prose: '' };
  }

  // 1. Убираем <think> теги
  const processed = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/gi, '').trim();

  // 2. Ищем границу блока метаданных
  const splitMarkers = [
    /---+\s*МЕТАДАННЫЕ_ГЛАВЫ\s*---+/i,
    /===+\s*МЕТАДАННЫЕ_ГЛАВЫ\s*===+/i,
    /---+\s*САММАРИ И ПРОДОЛЖЕНИЕ\s*---+/i,
    /\[МЕТАДАННЫЕ ГЛАВЫ\]/i,
    /\n(?=\[САММАРИ\]|Саммари\s*[:：])/i,
    // Мета-блок без «шапки»: название главы идёт отдельной строкой. Режем по
    // нулевой ширине, чтобы сама строка `[НАЗВАНИЕ]: …` попала в мета-часть.
    /\n(?=[ \t]*\[?НАЗВАНИЕ\]?[ \t]*[:：])/i,
  ];

  let splitIndex = -1;
  let matchedLength = 0;

  for (const marker of splitMarkers) {
    const match = processed.match(marker);
    if (match && match.index !== undefined) {
      splitIndex = match.index;
      matchedLength = match[0].length;
      break;
    }
  }

  let prosePart = processed;
  let metaPart = '';

  if (splitIndex !== -1) {
    prosePart = processed.slice(0, splitIndex);
    metaPart = processed.slice(splitIndex + matchedLength);
  }

  // Очищаем художественную часть: сначала служебные обёртки, затем гигиена
  // (иероглифы, невидимые символы, артефакты чата) — это сгенерированный текст,
  // поэтому иероглифы здесь удаляются, а не просто подсвечиваются.
  const cleanProse = sanitizeText(cleanGeneratedProse(prosePart), 'generate').text;

  // Извлекаем Название, Саммари и Идеи для продолжения из мета-части
  let summary: string | undefined;
  let title: string | undefined;
  const continuationSuggestions: string[] = [];

  if (metaPart) {
    // Название главы: `[НАЗВАНИЕ]: Тихий маяк` или `НАЗВАНИЕ: Тихий маяк`.
    // Ищем только внутри мета-блока — слово «название» в повествовании не
    // может быть съедено этим правилом.
    const titleMatch = metaPart.match(
      /(?:\[[ \t]*НАЗВАНИЕ[ \t]*\][ \t]*[:：]?|НАЗВАНИЕ[ \t]*[:：])[ \t]*([^\n]+)/i
    );
    if (titleMatch && titleMatch[1]) {
      const candidate = normalizeMetaText(titleMatch[1]);
      if (candidate.length > 1) title = candidate;
    }

    // Поиск саммари: заголовок в скобках (`[САММАРИ]`) либо словом (`Саммари`,
    // `Саммари главы`), двоеточие — обычное или полноширинное.
    const summaryMatch = metaPart.match(
      /(?:\[САММАРИ\][\s:：]*|Саммари(?:\s*главы)?\s*[:：]\s*)([\s\S]*?)(?=(?:\[ИДЕИ_ДЛЯ_СЛЕДУЮЩЕЙ_ГЛАВЫ\]|Идеи(?:\s*для)?(?:\s*следующей)?(?:\s*главы)?|Предложения|Варианты|$))/i
    );
    if (summaryMatch && summaryMatch[1]) {
      // Модель иногда повторяет служебные секции промпта после саммари —
      // блок ниже первого заголовка `[ОБЪЁМ]` уже не саммари.
      const s = normalizeMetaText(cutServiceEcho(summaryMatch[1]));
      if (s.length > 5) {
        summary = s;
      }
    }

    // Поиск идей продолжения: маркеры списка (`1.`, `-`, `•`) снимаем с каждой строки.
    // Ответ часто продолжается эхом служебных секций промпта (`[ОБЪЁМ]`) — режем
    // его на заголовке и отбрасываем отдельные строки-эхо (utils/serviceEcho.ts).
    const ideasMatch = metaPart.match(
      /(?:\[ИДЕИ_ДЛЯ_СЛЕДУЮЩЕЙ_ГЛАВЫ\][\s:：]*|(?:Идеи(?:\s*для)?(?:\s*следующей)?(?:\s*главы)?|Предложения для продолжения|Варианты развития)\s*[:：]\s*)([\s\S]*?)$/i
    );
    if (ideasMatch && ideasMatch[1]) {
      const rawIdeas = cutServiceEcho(ideasMatch[1]).split('\n');
      for (const line of rawIdeas) {
        const trimmed = normalizeMetaText(line);
        if (
          trimmed.length > 5 &&
          !trimmed.toLowerCase().startsWith('надеюсь') &&
          !isServiceEchoLine(trimmed)
        ) {
          continuationSuggestions.push(trimmed);
        }
      }
    }
  }

  // Мета-блока в ответе прозы больше нет (паспорт главы собирает `chapterMeta`),
  // поэтому сигнал обрыва держится на одном признаке: длинный текст, не
  // заканчивающийся знаком конца предложения. Частая причина — упёрлись в лимит
  // токенов. Это лишь мягкий сигнал для UI, текст всё равно сохраняем.
  const hasMeta = !!summary || continuationSuggestions.length > 0;
  const truncationSuspected =
    cleanProse.length > 200 && !hasMeta && !endsWithSentenceTerminator(cleanProse);

  return {
    prose: cleanProse,
    ...(title ? { title } : {}),
    summary,
    continuationSuggestions: continuationSuggestions.length > 0 ? continuationSuggestions : undefined,
    ...(truncationSuspected ? { truncationSuspected: true } : {}),
  };
}

interface DetectedSceneMetadata {
  charactersFound: Array<{ id: string; name: string }>;
  locationsFound: Array<{ id: string; name: string }>;
  wordCount: number;
  characterCount: number;
  dialogueLinesCount: number;
  estimatedTone: 'Напряженный' | 'Драматический' | 'Спокойный' | 'Динамичный' | 'Загадочный';
  keyHighlights: string[];
}

/**
 * Анализирует текст на упоминания сущностей из Библии книги
 * и вычисляет основные параметры сцены для информативного превью
 */
export function extractSceneMetadata(text: string, book: Book): DetectedSceneMetadata {
  const cleaned = cleanGeneratedProse(text);
  const words = cleaned.trim() ? cleaned.trim().split(/\s+/).length : 0;
  const characterCount = cleaned.length;

  // Поиск персонажей из Библии
  const charactersFound: Array<{ id: string; name: string }> = [];
  if (book?.entities?.characters) {
    for (const char of book.entities.characters) {
      if (!char.name || char.name.trim().length < 2) continue;
      const firstName = char.name.split(' ')[0].trim();
      const pattern = new RegExp(`(^|[^a-zA-Zа-яА-ЯёЁ])${escapeRegex(firstName)}([^a-zA-Zа-яА-ЯёЁ]|$)`, 'i');
      if (pattern.test(cleaned)) {
        charactersFound.push({ id: char.id, name: char.name });
      }
    }
  }

  // Поиск локаций из Библии
  const locationsFound: Array<{ id: string; name: string }> = [];
  if (book?.entities?.locations) {
    for (const loc of book.entities.locations) {
      if (!loc.name || loc.name.trim().length < 2) continue;
      const locWord = loc.name.split(' ')[0].trim();
      const pattern = new RegExp(`(^|[^a-zA-Zа-яА-ЯёЁ])${escapeRegex(locWord)}([^a-zA-Zа-яА-ЯёЁ]|$)`, 'i');
      if (pattern.test(cleaned)) {
        locationsFound.push({ id: loc.id, name: loc.name });
      }
    }
  }

  // Подсчет строк диалога (начинающихся с тире — или -)
  const lines = cleaned.split('\n');
  let dialogueLines = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('—') || trimmed.startsWith('–') || trimmed.startsWith('- ')) {
      dialogueLines++;
    }
  }

  // Определение преобладающего тона
  const lower = cleaned.toLowerCase();
  let tone: DetectedSceneMetadata['estimatedTone'] = 'Спокойный';

  const tensionWords = ['опасность', 'страх', 'клинок', 'кровь', 'крик', 'угроза', 'смерть', 'бежать', 'тревога'];
  const dramaticWords = ['слезы', 'любовь', 'предательство', 'прости', 'молчание', 'взгляд', 'тяжело', 'сердце'];
  const actionWords = ['удар', 'выстрел', 'погоня', 'взрыв', 'ворвался', 'бросился', 'схватил', 'быстро'];
  const mysteryWords = ['тайна', 'тень', 'шорох', 'странно', 'тьма', 'секрет', 'знак', 'знамение'];

  const countMatches = (list: string[]) =>
    list.reduce((acc, word) => acc + (lower.includes(word) ? 1 : 0), 0);

  const tScore = countMatches(tensionWords);
  const dScore = countMatches(dramaticWords);
  const aScore = countMatches(actionWords);
  const mScore = countMatches(mysteryWords);

  if (aScore >= 3 || (aScore > tScore && aScore > dScore)) {
    tone = 'Динамичный';
  } else if (tScore >= 3) {
    tone = 'Напряженный';
  } else if (dScore >= 3) {
    tone = 'Драматический';
  } else if (mScore >= 2) {
    tone = 'Загадочный';
  }

  const keyHighlights: string[] = [];
  if (dialogueLines > 5) {
    keyHighlights.push(`Активный диалог (${dialogueLines} реплик)`);
  }
  if (charactersFound.length > 0) {
    keyHighlights.push(`В сцене: ${charactersFound.map(c => c.name).slice(0, 3).join(', ')}`);
  }
  if (locationsFound.length > 0) {
    keyHighlights.push(`Место: ${locationsFound.map(l => l.name).slice(0, 2).join(', ')}`);
  }
  if (keyHighlights.length === 0) {
    keyHighlights.push('Описательное повествование сцены');
  }

  return {
    charactersFound,
    locationsFound,
    wordCount: words,
    characterCount,
    dialogueLinesCount: dialogueLines,
    estimatedTone: tone,
    keyHighlights,
  };
}
