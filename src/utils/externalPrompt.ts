/**
 * Чистая логика «внешнего чата»: сборка промпта, детект и разбор ответа,
 * список доступных чатов и оценка объёма. Модуль не знает ни о сторе книги,
 * ни о React — это позволяет покрыть его юнит-тестами и переиспользовать
 * в диалоге `ExternalPromptDialog` и в пайплайне (`runner.buildExternalStagePrompt`).
 */
import { ExternalChat, EXTERNAL_CHATS, compareExternalChats } from '../data/externalChats';
import { buildBriefSectionContract } from '../types/creativeBrief';
import { estimateTokens } from './llmClient';
import { cleanGeneratedProse, normalizeMetaText, splitProseAndContinuation } from './proseCleaner';
import { extractJsonObject, repairJsonObject } from './jsonExtract';

/** Ожидаемый формат ответа внешнего чата. */
export type ExternalResponseFormat = 'text' | 'json';

/** Разобранный ответ внешнего чата. */
export interface ParsedExternalResponse {
  /** Чистый текст (для text-формата). */
  text?: string;
  /** Валидный JSON (для json-формата). */
  json?: unknown;
  /** Мета-блок Writer: название главы, саммари и идеи для следующей главы. */
  meta?: { title?: string; summary?: string; ideas?: string[] };
}

/**
 * Плейсхолдеры шаблона обёртки внешнего промпта. Шаблон задаёт, как именно
 * системная инструкция и задача склеиваются в один текст для внешнего чата.
 */
export const EXTERNAL_PROMPT_PLACEHOLDERS = [
  { token: '{{system}}', label: 'Системная инструкция', description: 'systemPrompt агента' },
  { token: '{{user}}', label: 'Задача и контекст', description: 'userPrompt агента (обязателен)' },
  { token: '{{agentName}}', label: 'Имя агента', description: 'название выполняющего агента' },
  { token: '{{chatName}}', label: 'Имя чата', description: 'название выбранного чата' },
] as const;

/**
 * Дефолтный шаблон обёртки — воспроизводит прежний формат внешнего промпта:
 * два раздела с разделителем `==========`.
 */
export const DEFAULT_EXTERNAL_PROMPT_TEMPLATE = `[ИНСТРУКЦИЯ ДЛЯ АССИСТЕНТА]
{{system}}

==========

[ЗАДАЧА И КОНТЕКСТ]
{{user}}`;

/** Известные токены шаблона — allow-list для проверки опечаток. */
const KNOWN_EXTERNAL_PROMPT_TOKENS: readonly string[] = EXTERNAL_PROMPT_PLACEHOLDERS.map(
  ph => ph.token
);

/** Готовый пресет обёртки: подставляется в черновик текущей цели. */
interface ExternalPromptPreset {
  id: string;
  name: string;
  description: string;
  template: string;
}

/**
 * Три готовых обёртки — чтобы не изобретать форму с нуля: компактная,
 * с ролевой экспертностью и минимальная «только JSON-задание» для
 * JSON-агентов. Каждый пресет обязан быть валидным (`{{user}}` присутствует).
 */
export const EXTERNAL_PROMPT_PRESETS: readonly ExternalPromptPreset[] = [
  {
    id: 'compact',
    name: 'Компактный',
    description: 'Короткая склейка без разделителей — меньше токенов во внешнем чате.',
    template: '{{system}}\n\n---\n\n{{user}}',
  },
  {
    id: 'role',
    name: 'С ролевой экспертностью',
    description: 'Подчёркивает роль агента «{{agentName}}» и канал «{{chatName}}».',
    template:
      'Ты выступаешь как «{{agentName}}».\n\n[ИНСТРУКЦИЯ]\n{{system}}\n\n==========\n\n[ЗАДАЧА]\n{{user}}\n\nОтветь в формате, который требует задача выше.',
  },
  {
    id: 'json',
    name: 'Только JSON-задание',
    description: 'Строгая рамка «верни только JSON» для аналитических агентов.',
    template:
      '[ИНСТРУКЦИЯ]\n{{system}}\n\n==========\n\n[ЗАДАЧА]\n{{user}}\n\nВАЖНО: верни только валидный JSON-объект без markdown-обёрток, пояснений и текста вокруг.',
  },
];

/**
 * Находит «плейсхолдеры» шаблона вне allow-list. Такие токены остаются в готовом
 * промпте буквальным текстом (типичная опечатка `{{User}}` или `{{ sy stem }}`),
 * поэтому UI о них предупреждает. Сохранение это не блокирует: валидатор
 * `validateExternalPromptTemplate` по-прежнему требует только `{{user}}`.
 *
 * `allowedTokens` по умолчанию — плейсхолдеры обёртки; для шаблонов брифа и стиля
 * allow-list передаётся явно.
 */
export function findUnknownPlaceholders(
  template: unknown,
  allowedTokens: readonly string[] = KNOWN_EXTERNAL_PROMPT_TOKENS
): string[] {
  if (typeof template !== 'string' || !template) return [];
  const found = template.match(/\{\{[^{}]*\}\}/g) ?? [];
  const unknown = found.filter(token => !allowedTokens.includes(token));
  return Array.from(new Set(unknown));
}

/**
 * Общая проверка шаблона промпта: непустая строка и наличие обязательных
 * плейсхолдеров (`required`). У обёртки обязателен `{{user}}`; у шаблонов брифа
 * и стиля обязательных плейсхолдеров нет — пустой шаблон откатывается к дефолту.
 */
export function validatePromptTemplate(
  template: unknown,
  options?: { required?: readonly string[] }
): ExternalPromptTemplateValidation {
  if (typeof template !== 'string' || !template.trim()) {
    return { ok: false, error: 'Шаблон не задан' };
  }
  for (const token of options?.required ?? []) {
    if (!template.includes(token)) {
      return { ok: false, error: `Шаблон обязан содержать плейсхолдер ${token}` };
    }
  }
  return { ok: true };
}

/**
 * Нормализация пустых строк после подстановки: подряд идущие пустые строки
 * схлопываются до одной, края обрезаются. Так необязательные строки
 * (`genreGuidance`/`tone`/`description`) в шаблоне стиля исчезают, а осмысленные
 * пустые строки-разделители сохраняются — дефолтный шаблон воспроизводит прежний
 * вывод 1:1.
 */
export function collapseEmptyLines(text: string): string {
  const lines = (text ?? '').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    const isBlank = line.trim() === '';
    if (isBlank && out.length > 0 && out[out.length - 1].trim() === '') continue;
    out.push(line);
  }
  while (out.length > 0 && out[0].trim() === '') out.shift();
  while (out.length > 0 && out[out.length - 1].trim() === '') out.pop();
  return out.join('\n');
}

/**
 * Убирает пустые строки целиком (края и середину). Используется промптом брифа:
 * его прежний вывод собирался через `filter(Boolean)`, то есть без пустых строк
 * вообще.
 */
export function dropEmptyLines(text: string): string {
  return (text ?? '')
    .split('\n')
    .filter(line => line.trim() !== '')
    .join('\n');
}

interface ExternalPromptTemplateVars {
  system: string;
  user: string;
  agentName?: string;
  chatName?: string;
}

interface ExternalPromptTemplateValidation {
  ok: boolean;
  error?: string;
}

/**
 * Проверяет пригодность шаблона: он должен быть непустой строкой и содержать
 * плейсхолдер `{{user}}` (иначе задача с контекстом в чат не попадёт).
 */
export function validateExternalPromptTemplate(
  template: unknown
): ExternalPromptTemplateValidation {
  return validatePromptTemplate(template, { required: ['{{user}}'] });
}

/** Разворачивает шаблон: подставляет переменные вместо плейсхолдеров. */
export function applyExternalPromptTemplate(
  template: string,
  vars: ExternalPromptTemplateVars
): string {
  // Замена через функцию: значения не должны интерпретировать `$&`/`$'` из текста.
  return template
    .replace(/\{\{system\}\}/g, () => vars.system)
    .replace(/\{\{user\}\}/g, () => vars.user)
    .replace(/\{\{agentName\}\}/g, () => vars.agentName ?? '')
    .replace(/\{\{chatName\}\}/g, () => vars.chatName ?? '');
}

interface BuildExternalPromptOptions {
  /** Уже разрешённый шаблон обёртки (per-chat → global → default). */
  template?: string;
  agentName?: string;
  chatName?: string;
}

/**
 * Склеивает системную инструкцию и задачу с контекстом в один текстовый блок,
 * который вставляется во внешний чат (у внешнего бота нет раздельных ролей).
 *
 * Без `opts` (или при некорректном шаблоне) откатывается к
 * `DEFAULT_EXTERNAL_PROMPT_TEMPLATE` — прежнему фиксированному формату. Отсутствие
 * `{{user}}` не бросает ошибку, а логирует `console.warn`: `runStage` не сломается.
 */
export function buildExternalPrompt(
  systemPrompt: string,
  userPrompt: string,
  opts?: BuildExternalPromptOptions
): string {
  const vars: ExternalPromptTemplateVars = {
    system: (systemPrompt || '').trim(),
    user: (userPrompt || '').trim(),
    agentName: opts?.agentName,
    chatName: opts?.chatName,
  };

  const template = opts?.template?.trim();
  if (template) {
    const validation = validateExternalPromptTemplate(template);
    if (validation.ok) return applyExternalPromptTemplate(template, vars);
    console.warn(
      `buildExternalPrompt: некорректный шаблон внешнего промпта (${validation.error}). Использую дефолтный.`
    );
  }

  return applyExternalPromptTemplate(DEFAULT_EXTERNAL_PROMPT_TEMPLATE, vars);
}

/**
 * Определяет формат ответа: JSON, если ответ начинается с `{`/`[` или содержит
 * markdown-фенс с json; иначе — обычный текст.
 */
export function detectResponseFormat(raw: string): ExternalResponseFormat {
  const text = (raw || '').trim();
  if (!text) return 'text';
  if (text.startsWith('{') || text.startsWith('[')) return 'json';
  if (/```\s*json\b/i.test(text)) return 'json';
  return 'text';
}

/**
 * Разбирает ответ внешнего чата. Для `text` — отделяет прозу от мета-блока
 * Writer (`splitProseAndContinuation`), для `json` — извлекает и «починяет»
 * JSON-объект. При явно заданном `json` и невалидном ответе — бросает ошибку,
 * чтобы вызывающий код показал её пользователю и не применял пустой результат.
 */
export function parseExternalResponse(
  raw: string,
  format?: ExternalResponseFormat
): ParsedExternalResponse {
  const text = raw ?? '';
  const resolved = format ?? detectResponseFormat(text);

  if (resolved === 'json') {
    const cleaned = cleanGeneratedProse(text);
    const extracted = extractJsonObject(cleaned);
    const json = JSON.parse(repairJsonObject(extracted)) as unknown;
    return { json };
  }

  const result = splitProseAndContinuation(text);
  const prose = result.prose || cleanGeneratedProse(text);
  // BUG-1: даже если парсер уже нормализовал мета-блок, снимаем ведущие `:`/`-`
  // ещё раз на границе разбора — это последняя точка доверия к внешнему тексту.
  const summary = result.summary ? normalizeMetaText(result.summary) : undefined;
  const ideas = result.continuationSuggestions?.map(normalizeMetaText).filter(Boolean);
  const title = result.title ? normalizeMetaText(result.title) : undefined;
  const meta = title || summary || (ideas && ideas.length > 0) ? { title, summary, ideas } : undefined;
  return meta ? { text: prose, meta } : { text: prose };
}

/** Ранг группы чата для сортировки: доступные напрямую идут раньше требующих прокси. */
function availabilityRank(chat: ExternalChat): number {
  return chat.availability === 'ru' ? 0 : 1;
}

/**
 * Все чаты реестра, упорядоченные для показа: «любимый» → подходящие агенту
 * (`bestFor`) → остальные; внутри каждой группы доступные напрямую (`ru`) идут
 * перед требующими прокси (`restricted`). Исходный порядок внутри группы
 * сохраняется (sort стабилен).
 */
export function getExternalChatLinks(agentId?: string, preferredChatId?: string): ExternalChat[] {
  const rank = (chat: ExternalChat): number => {
    if (preferredChatId && chat.id === preferredChatId) return 0;
    if (agentId && chat.bestFor.includes(agentId)) return 1;
    return 2;
  };

  return EXTERNAL_CHATS.slice().sort((a, b) => {
    const byRank = rank(a) - rank(b);
    if (byRank !== 0) return byRank;
    // После «выбранный / подходящий агенту» — доступность и польза для прозы:
    // два разных пользователя видят один и тот же осмысленный порядок.
    const byAvailability = availabilityRank(a) - availabilityRank(b);
    if (byAvailability !== 0) return byAvailability;
    return compareExternalChats(a, b);
  });
}

/**
 * Сколько рекомендованных чатов показывать в свёрнутом виде — см.
 * `RECOMMENDED_CHATS_COLLAPSED_COUNT` в реестре чатов (`data/externalChats`):
 * это свойство каталога, а не сборки промпта.
 */

/** Группы рекомендаций по доступности: `ru` (напрямую) и `restricted` (через прокси). */
interface ChatsByAvailability {
  ru: ExternalChat[];
  restricted: ExternalChat[];
}

/**
 * Разбивает произвольный список чатов на две группы доступности, сохраняя
 * исходный порядок внутри каждой. Пустые группы остаются пустыми массивами —
 * решение о том, показывать ли заголовок, принимает вызывающий код.
 */
export function splitChatsByAvailability(chats: ExternalChat[]): ChatsByAvailability {
  const groups: ChatsByAvailability = { ru: [], restricted: [] };
  for (const chat of chats) {
    groups[chat.availability].push(chat);
  }
  return groups;
}

/** Оценка объёма промпта в токенах (та же эвристика, что у API-вызовов). */
export function estimateTokensForExternal(prompt: string): number {
  return estimateTokens(prompt);
}

/* ------------------------------------------------------------------ */
/* Внешний промпт проработки идеи (мастер настройки)                   */
/* ------------------------------------------------------------------ */

/**
 * Плейсхолдеры промпта проработки идеи. Бриф приходит ответом внешнего чата и
 * разбирается `parseCreativeBrief`, поэтому контракт разделов идёт отдельным
 * плейсхолдером `{{briefContract}}`.
 */
export const BRIEF_IDEA_PROMPT_PLACEHOLDERS = [
  { token: '{{title}}', label: 'Название', description: 'рабочее название книги' },
  { token: '{{genre}}', label: 'Жанр', description: 'жанровые ориентиры' },
  { token: '{{synopsis}}', label: 'Идея', description: 'текущий синопсис' },
  { token: '{{tone}}', label: 'Тон', description: 'тон и особые пожелания (может быть пустым)' },
  {
    token: '{{styleInstruction}}',
    label: 'Стиль',
    description: 'синтез выбранных авторов и жанров',
  },
  {
    token: '{{briefContract}}',
    label: 'Контракт замысла',
    description: 'разделы, которые разбирает приложение',
  },
] as const;

/**
 * Дефолтный шаблон промпта проработки идеи — воспроизводит прежний вывод мастера
 * настройки 1:1 (после `dropEmptyLines`).
 */
export const DEFAULT_BRIEF_IDEA_PROMPT_TEMPLATE = `Ты — опытный литературный редактор и соавтор. Помоги проработать идею книги.

Рабочее название: {{title}}
Жанр: {{genre}}
Текущая идея: {{synopsis}}
{{tone}}
{{styleInstruction}}

Подумай над вопросами и предложи варианты:
1. В чём главный конфликт и что стоит на кону для героя?
2. Что в мире работает не так, как у нас: механизм, правило, необычное?
3. Какие правила и запреты? Что будет при нарушении?
4. Кто платит за механизм и чем: потеря, плата, расплата?
5. Какая игра повторяется: игроки, ходы, условие выигрыша?
6. Какая внутренняя арка у протагониста?
7. Какой финал был бы наиболее сильным — как выбор с ценой?
8. Какие 3–5 поворотных событий ведут к финалу?
9. Какие сцены-крючки откроют каждую из первых глав?
10. Какие ключевые персонажи и какова роль каждого?
11. Какое место действия и сеттинг (ключевые локации)?

Итоговый ответ дай на русском языке строго по формату ниже: приложение разбирает
только эти метки и раскладывает содержимое по структуре книги автоматически.

{{briefContract}}`;

/** Контекст промпта проработки идеи (шаг «Идея и стиль» мастера). */
export interface BriefIdeaPromptContext {
  title?: string;
  /** Уже разрешённые жанровые ориентиры (или `genre`); пусто → «не задан». */
  genre?: string;
  synopsis?: string;
  tone?: string;
  /** Готовый блок стиля (`buildStyleInstruction`) — может быть пустым. */
  styleInstruction?: string;
}

/** Подстановка карты значений в шаблон; незнакомые токены остаются как есть. */
function applyTokenMap(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{([a-zA-Z]+)\}\}/g, (match, name: string) =>
    name in vars ? vars[name] : match
  );
}

/**
 * Собирает промпт проработки идеи для внешнего чата. Пустой/незаданный шаблон
 * откатывается к `DEFAULT_BRIEF_IDEA_PROMPT_TEMPLATE`. Пустые строки удаляются:
 * так необязательные блоки (тон, стилевой синтез) не оставляют дыр в промпте.
 */
export function buildBriefIdeaPrompt(
  context: BriefIdeaPromptContext,
  template?: string
): string {
  const chosen = template?.trim() ? template : DEFAULT_BRIEF_IDEA_PROMPT_TEMPLATE;
  const tone = (context.tone || '').trim();
  return dropEmptyLines(
    applyTokenMap(chosen, {
      title: (context.title || '').trim() || 'без названия',
      genre: (context.genre || '').trim() || 'не задан',
      synopsis: (context.synopsis || '').trim() || 'пока не сформулирована',
      tone: tone ? `Тон и стиль: ${tone}` : '',
      styleInstruction: (context.styleInstruction || '').trim(),
      briefContract: buildBriefSectionContract(),
    })
  );
}

/* ------------------------------------------------------------------ */
/* Свой стиль через внешний чат (T4)                                  */
/* ------------------------------------------------------------------ */

/** Контекст для сборки промпта «собери структурный профиль стиля». */
export interface CustomStylePromptContext {
  /** Название стиля/автора — обязательное поле профиля. */
  name: string;
  /** Канонические жанровые ориентиры из мастера (приоритетнее `genre`). */
  genres?: string[];
  /** Свободное поле «Жанр» из шага «Идея» — используется, если нет `genres`. */
  genre?: string;
  /** Тон и особые пожелания к стилю. */
  tone?: string;
  /** Описание желаемой манеры или образец (своими словами). */
  description?: string;
  /**
   * Готовый блок «жанровое руководство» (описания и ориентиры жанров из
   * справочника). Формируется через `renderGenreGuidance` — так внешний чат
   * получает ту же жанровую традицию, что и агенты пайплайна.
   */
  genreGuidance?: string;
}

/** Плейсхолдеры шаблона промпта стиля. */
export const STYLE_PROMPT_PLACEHOLDERS = [
  { token: '{{name}}', label: 'Название', description: 'название стиля/автора' },
  {
    token: '{{genreList}}',
    label: 'Жанры',
    description: 'строка «Жанровые ориентиры: …» (пусто, если жанры не заданы)',
  },
  {
    token: '{{genreGuidance}}',
    label: 'Жанровое руководство',
    description: 'описания и ориентиры выбранных жанров',
  },
  { token: '{{tone}}', label: 'Тон', description: 'строка «Тон и пожелания: …»' },
  {
    token: '{{description}}',
    label: 'Опора и пожелания',
    description: 'строка «На кого опираться и что важно: …» (имена, доли словами, черты)',
  },
] as const;

/**
 * Дефолтный шаблон промпта манеры. JSON-контракт `AuthorStyleV5Schema` остаётся
 * частью текста: его валидация живёт в `CustomStyleWizard` и не меняется.
 *
 * Имена авторов приходят **от пользователя** (поле «На кого опираться»), а не из
 * курируемого каталога: их больше нет в приложении. Поэтому в тексте прямо
 * сказано (1) доли описываются словами, (2) результат — опора на манеру, а не
 * текст названного автора: цитировать и подписываться его именем запрещено.
 */
export const DEFAULT_CUSTOM_STYLE_PROMPT_TEMPLATE = `Ты — литературный редактор и стилист. Составь структурный профиль манеры письма,
который можно передать другой ИИ-модели как инструкцию к манере повествования.

Название манеры: {{name}}
{{genreList}}
{{genreGuidance}}
{{tone}}
{{description}}

Если пользователь называет авторов — опирайся на их манеру (приёмы, интонацию, ритм),
а не на текст: не цитируй произведения, не пересказывай сюжеты и не подписывай результат
именем автора. Доли влияния описаны словами («примерно поровну», «больше первого») —
переведи их в операторы, а не в проценты. Имена в ответ не выноси: профиль описывает
манеру, а не человека.

Верни ровно один JSON-объект без пояснений и markdown-обёрток, строго такой формы:
{
  "name": "название стиля",
  "genres": {
    "primary": "основной жанр",
    "market": ["дополнительный жанр", "..."],
    "techniques": ["литературный приём", "..."]
  },
  "style": {
    "syntax": "описание синтаксиса",
    "lexicon": "описание лексики",
    "metaphor": "описание метафорики",
    "tempo": "быстрый | средний | медленный | переменный",
    "pov": "описание точки зрения",
    "tonality": "описание тональности",
    "sampleQuote": "короткий образец — пример фраз (необязательно)",
    "quoteSource": "paraphrase",
    "antiPatterns": ["чего избегать", "..."]
  },
  "notable_works": ["ориентир", "..."]
}

Требования:
— все описания на русском языке, конкретные и применимые к письму;
— "tempo" — строго одно из четырёх значений;
— "antiPatterns" — от 3 до 5 пунктов;
— "sampleQuote" — только пример фраз (quoteSource: "paraphrase"), не более 500 символов, без чужих защищённых авторским правом отрывков;
— в ответе не должно быть текста кроме JSON.`;

/**
 * Чистая сборка промпта для внешнего чата: просит вернуть структурный профиль
 * стиля (v5) строго по схеме `AuthorStyleV5Schema`. Ответ разбирается в
 * `CustomStyleWizard` и сохраняется как свой автор через `useLibraryStore`.
 *
 * Формат детерминирован: одинаковый контекст → одинаковый промпт (удобно для
 * юнит-тестов и повторного копирования). Пустой/незаданный шаблон откатывается
 * к дефолту — контракт стиля сломать нельзя.
 */
export function buildCustomStylePrompt(
  context: CustomStylePromptContext,
  template?: string
): string {
  const name = (context.name || '').trim();
  const genreList = (context.genres && context.genres.length > 0
    ? context.genres
    : context.genre
      ? [context.genre]
      : []
  )
    .map(genre => genre.trim())
    .filter(Boolean);

  const chosen = template?.trim() ? template : DEFAULT_CUSTOM_STYLE_PROMPT_TEMPLATE;
  const tone = (context.tone || '').trim();
  const description = (context.description || '').trim();

  return collapseEmptyLines(
    applyTokenMap(chosen, {
      name: name || 'без названия',
      genreList: genreList.length > 0 ? `Жанровые ориентиры: ${genreList.join(', ')}` : '',
      genreGuidance: (context.genreGuidance || '').trim(),
      tone: tone ? `Тон и пожелания: ${tone}` : '',
      description: description ? `Описание желаемой манеры: ${description}` : '',
    })
  );
}

/* ------------------------------------------------------------------ */
/* Импорт Библиотеки: промпты авторов, жанров и пачки стилей           */
/* ------------------------------------------------------------------ */

/** Границы размера пачки при импорте через ИИ (совпадает с UI мастера). */
export const LIBRARY_IMPORT_MIN_COUNT = 1;
export const LIBRARY_IMPORT_MAX_COUNT = 10;
/**
 * Дефолт «Сколько» в мастере импорта — 1.
 *
 * Было 3: автор, которому нужна одна запись, каждый раз правил число, а пачка из
 * трёх молча тратила токены. Одна запись — самый частый вход.
 */
export const LIBRARY_IMPORT_DEFAULT_COUNT = 1;

/** Нормализует запрошенное число сущностей в пачке (1–10, иначе дефолт). */
export function normalizeImportCount(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : LIBRARY_IMPORT_DEFAULT_COUNT;
  return Math.min(LIBRARY_IMPORT_MAX_COUNT, Math.max(LIBRARY_IMPORT_MIN_COUNT, n));
}

/* ---------------------------- Жанры ------------------------------- */

/** Плейсхолдеры промпта жанров. */
export const GENRE_PROMPT_PLACEHOLDERS = [
  { token: '{{count}}', label: 'Сколько', description: 'число записей в пачке (1–10)' },
  {
    token: '{{existingGenres}}',
    label: 'Существующие жанры',
    description: 'блок обогащения: жанры и их текущие описания (пусто при создании)',
  },
  { token: '{{tone}}', label: 'Тон', description: 'строка «Тон и пожелания: …»' },
] as const;

/** Дефолтный шаблон промпта жанров: просит JSON-массив записей жанра. */
export const DEFAULT_GENRE_PROMPT_TEMPLATE = `Ты — литературный редактор и составитель справочника жанров. Подготовь {{count}} записей о жанрах для приложения, помогающего писателю.
{{existingGenres}}
{{tone}}

Верни ровно один JSON-массив из {{count}} объектов, каждый строго такой формы:
{
  "name": "каноническое название жанра",
  "description": "краткое описание в одну фразу",
  "landmarks": ["автор или произведение-эталон", "..."],
  "family": "семейство жанров"
}

Требования:
— "name" — короткое каноническое название жанра на русском;
— "description" — одна конкретная фраза;
— "landmarks" — от 2 до 4 эталонов;
— в ответе не должно быть текста кроме JSON-массива.`;

/** Контекст промпта жанров (создание или обогащение существующих). */
interface GenresPromptContext {
  count?: number;
  /** Существующие жанры для обогащения (пусто → создание новых). */
  existing?: Array<{ name: string; description?: string }>;
  tone?: string;
}

/** Чистая сборка промпта жанров (детерминированная; пустой шаблон → дефолт). */
export function buildGenresPrompt(context: GenresPromptContext, template?: string): string {
  const count = normalizeImportCount(context.count);
  const existing = (context.existing ?? []).filter(entry => entry && entry.name.trim());
  const tone = (context.tone || '').trim();
  const existingGenres =
    existing.length > 0
      ? [
          'Обогати существующие жанры, сохранив "name" ровно как указано:',
          ...existing.map(entry => {
            const description = (entry.description || '').trim();
            return description
              ? `- ${entry.name.trim()}: ${description}`
              : `- ${entry.name.trim()}`;
          }),
        ].join('\n')
      : '';
  const chosen = template?.trim() ? template : DEFAULT_GENRE_PROMPT_TEMPLATE;

  return collapseEmptyLines(
    applyTokenMap(chosen, {
      count: String(count),
      existingGenres,
      tone: tone ? `Тон и пожелания: ${tone}` : '',
    })
  );
}

/* ------------------------- Пачка стилей --------------------------- */

/** Режим пачки: создать новые, обогатить существующие или похожие на них. */
type LibraryBatchTask = 'create' | 'enrich' | 'similar';

/** Контекст промпта пачки стилей: профиль манеры + надстройка «сделай N штук». */
interface StylePresetsPromptContext extends CustomStylePromptContext {
  count?: number;
  /** Названия/темы пресетов (опционально). */
  themes?: string[];
  /**
   * Существующие пресеты: цель обогащения (`enrich`) или образец для похожих
   * (`similar`). Заголовок батча описывает задачу — сам шаблон стиля не меняется.
   */
  existing?: Array<{ name: string; genre?: string; summary?: string }>;
  task?: LibraryBatchTask;
}

/** Блок целей пачки в заголовке: что обновляем или на что быть похожими. */
function renderExistingPresetsBlock(
  existing: Array<{ name: string; genre?: string; summary?: string }>,
  task: LibraryBatchTask
): string {
  if (existing.length === 0 || task === 'create') return '';
  const lines = existing.map(entry => {
    const genre = (entry.genre || '').trim();
    const summary = (entry.summary || '').trim();
    const details = [genre, summary].filter(Boolean).join(' · ');
    return details ? `- ${entry.name.trim()} (${details})` : `- ${entry.name.trim()}`;
  });
  return [
    task === 'similar'
      ? 'Похожие по манере на эти пресеты (названия придумай новые, сами имена не повторяй):'
      : 'Обогати существующие пресеты, сохранив "name" ровно как указано:',
    ...lines,
  ].join('\n');
}

/**
 * Батч-надстройка над промптом стиля: переиспользует `stylePromptTemplate`
 * (контракт профиля не дублируется), но просит вернуть JSON-массив профилей.
 */
export function buildStylePresetsPrompt(
  context: StylePresetsPromptContext,
  template?: string
): string {
  const count = normalizeImportCount(context.count);
  const themes = (context.themes ?? []).map(item => item.trim()).filter(Boolean);
  const existing = (context.existing ?? []).filter(entry => entry && entry.name.trim());
  const task = context.task ?? 'create';

  const base = buildCustomStylePrompt(
    {
      name: themes.length > 0 ? themes.join(', ') : context.name,
      genres: context.genres,
      genre: context.genre,
      tone: context.tone,
      description: context.description,
      genreGuidance: context.genreGuidance,
    },
    template
  );

  const targetBlock = renderExistingPresetsBlock(existing, task);

  const header = [
    `[ПАКЕТНЫЙ РЕЖИМ] Составь не один, а ${count} разных стилевых профилей.`,
    themes.length > 0
      ? `Названия/темы (в том же порядке): ${themes.join('; ')}.`
      : 'Придумай самодостаточные названия для каждого профиля.',
    ...(targetBlock ? [targetBlock] : []),
    `Верни ровно один JSON-массив из ${count} объектов той же формы, что описана ниже. Без пояснений и markdown-обёрток.`,
  ].join('\n');

  return `${header}\n\n${base}`;
}
