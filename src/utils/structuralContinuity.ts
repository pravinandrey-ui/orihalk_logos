import { ContinuityCheckResult, ContinuityIssue } from '../types/agent';
import { Book } from '../types/book';
import { Character, Location } from '../types/entities';
import { escapeRegex, normalizeKey } from './strings';

/**
 * Детерминированная («локальная») проверка непрерывности (Путь D).
 *
 * Модуль не обращается к LLM: он проверяет инварианты Библии и упоминания
 * сущностей со «мёртвым» статусом в тексте главы. Текстовые проверки идут с
 * эвристикой «имя + глагол действия в том же предложении» и консервативной
 * важностью — легитимные упоминания («могила Ивана») не должны поднимать тревогу
 * без явного действия.
 */

/** Глаголы действия (в нижнем регистре), сигнализирующие, что сущность «действует». */
const ACTION_VERBS = [
  'сказал', 'сказала', 'сказали', 'говорит', 'говорила', 'ответил', 'ответила', 'спросил', 'спросила',
  'прошептал', 'прошептала', 'крикнул', 'крикнула', 'закричал', 'закричала', 'позвал', 'позвала',
  'вошёл', 'вошел', 'вошла', 'вошли', 'вышел', 'вышла', 'вышли', 'пришёл', 'пришел', 'пришла',
  'пошёл', 'пошел', 'пошла', 'пошли', 'побежал', 'побежала', 'бросился', 'бросилась', 'шагнул', 'шагнула',
  'взял', 'взяла', 'взяли', 'схватил', 'схватила', 'поднял', 'подняла', 'бросил', 'бросила',
  'ударил', 'ударила', 'убил', 'убила', 'ранил', 'ранила', 'толкнул', 'толкнула', 'схватился',
  'посмотрел', 'посмотрела', 'посмотрели', 'взглянул', 'взглянула', 'увидел', 'увидела', 'заметил', 'заметила',
  'улыбнулся', 'улыбнулась', 'засмеялся', 'засмеялась', 'кивнул', 'кивнула', 'встал', 'встала',
  'держал', 'держала', 'сжал', 'сжала', 'прикоснулся', 'прикоснулась', 'обнял', 'обняла',
  'написал', 'написала', 'прочитал', 'прочитала', 'открыл', 'открыла', 'закрыл', 'закрыла',
];

/** «Сильные» глаголы: почти однозначно указывают, что сущность действует в настоящем. */
const STRONG_VERBS = [
  'сказал', 'сказала', 'ответил', 'ответила', 'прошептал', 'крикнул', 'закричал',
  'взял', 'схватил', 'ударил', 'убил', 'пошёл', 'пошел', 'пошла', 'побежал', 'шагнул',
  // Перемещение в пространстве: у погибшего это однозначно действие в кадре.
  'вошёл', 'вошел', 'вошла', 'вышел', 'вышла', 'пришёл', 'пришел', 'пришла',
];

/** Разбивает текст на предложения по знакам конца и переносам строк. */
function splitSentences(text: string): string[] {
  return (text || '')
    .replace(/([.!?…]+|\n+)/g, '$1\u0000')
    .split('\u0000')
    .map(s => s.trim())
    .filter(Boolean);
}

/** Упоминается ли имя в предложении по границам слов (регистронезависимо). */
function nameInSentence(sentence: string, name: string): boolean {
  const needle = (name || '').trim();
  if (!sentence || needle.length < 2) return false;
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(needle)}([^\\p{L}\\p{N}]|$)`, 'iu');
  return pattern.test(sentence);
}

function hasActionVerb(sentence: string, strongOnly = false): boolean {
  const lower = sentence.toLowerCase();
  const list = strongOnly ? STRONG_VERBS : ACTION_VERBS;
  return list.some(verb => lower.includes(verb));
}

function makeIssue(
  severity: ContinuityIssue['severity'],
  issue: string,
  entityName: string,
  explanation: string,
  suggestion: string
): ContinuityIssue {
  return { severity, issue, entityName, explanation, suggestion, source: 'local' };
}

function scoreFromIssues(issues: ContinuityIssue[]): number {
  let score = 100;
  for (const issue of issues) {
    if (issue.severity === 'critical') score -= 15;
    else if (issue.severity === 'warning') score -= 7;
    else score -= 2;
  }
  return Math.max(0, Math.min(100, score));
}

/** Находит локацию по свободной ссылке (id или название). */
function resolveLocation(
  ref: string | undefined,
  byId: Map<string, Location>,
  byName: Map<string, Location>
): Location | undefined {
  if (!ref) return undefined;
  return byId.get(ref) || byName.get(normalizeKey(ref));
}

/**
 * Прогоняет детерминированные проверки Библии и текста главы.
 * Возвращает результат со статусами замечаний `source: 'local'`.
 */
export function runStructuralContinuity(
  book: Book,
  chapterContent?: string,
  _chapterNumber?: number
): ContinuityCheckResult {
  const { characters, locations, items, plotLines } = book.entities;
  const charById = new Map(characters.map(c => [c.id, c] as const));
  const locById = new Map(locations.map(l => [l.id, l] as const));
  const locByName = new Map(locations.map(l => [normalizeKey(l.name), l] as const));

  const issues: ContinuityIssue[] = [];

  // --- Инварианты Библии (без анализа текста) ---

  // 1. Предмет за погибшим/пропавшим владельцем.
  for (const item of items) {
    if (!item.ownerId || item.status !== 'active') continue;
    const owner = charById.get(item.ownerId);
    if (!owner) continue;
    if (owner.status === 'deceased') {
      issues.push(
        makeIssue(
          'warning',
          `Предмет «${item.name}» числится за погибшим ${owner.name}`,
          item.name,
          `Владелец «${item.name}» помечен как погибший, но предмет остаётся активным.`,
          `Передайте предмет другому персонажу или обновите статус «${item.name}».`
        )
      );
    } else if (owner.status === 'lost') {
      issues.push(
        makeIssue(
          'info',
          `Предмет «${item.name}» числится за пропавшим ${owner.name}`,
          item.name,
          `Владелец «${item.name}» помечен как пропавший.`,
          `Проверьте, может ли этот предмет быть доступен по сюжету.`
        )
      );
    }
  }

  // 2. Предмет в разрушенной локации.
  for (const item of items) {
    if (!item.locationId || item.status !== 'active') continue;
    const loc = locById.get(item.locationId);
    if (loc?.status === 'destroyed') {
      issues.push(
        makeIssue(
          'warning',
          `Предмет «${item.name}» находится в разрушенной локации «${loc.name}»`,
          item.name,
          `Локация «${loc.name}» помечена как разрушенная, но предмет в ней остаётся доступным.`,
          `Перенесите «${item.name}» в другую локацию или укажите, что он уцелел.`
        )
      );
    }
  }

  // 3. Персонаж в разрушенной локации.
  for (const character of characters) {
    if (character.status === 'deceased' || character.status === 'lost') continue;
    const loc = resolveLocation(character.location, locById, locByName);
    if (loc?.status === 'destroyed') {
      issues.push(
        makeIssue(
          'warning',
          `Персонаж ${character.name} находится в разрушенной локации «${loc.name}»`,
          character.name,
          `Локация «${loc.name}» помечена как разрушенная, но персонаж всё ещё там.`,
          `Переместите ${character.name} или подтвердите, что локация пригодна для жизни.`
        )
      );
    }
  }

  // 4. Активная линия, все участники которой «выбыли».
  for (const line of plotLines) {
    if (line.status !== 'in_progress' && line.status !== 'planned') continue;
    const members = (line.involvedCharacters || [])
      .map(id => charById.get(id))
      .filter((c): c is Character => Boolean(c));
    if (members.length === 0) continue;

    if (members.every(m => m.status === 'deceased')) {
      issues.push(
        makeIssue(
          'warning',
          `Линия «${line.name}» активна, но все её участники погибли`,
          line.name,
          `Сюжетная линия «${line.name}» в статусе «${line.status}», хотя все вовлечённые персонажи мертвы.`,
          `Завершите линию (status: resolved) или пересмотрите состав участников.`
        )
      );
    } else if (members.every(m => m.status === 'deceased' || m.status === 'lost')) {
      issues.push(
        makeIssue(
          'info',
          `Линия «${line.name}» активна, но все её участники погибли или пропали`,
          line.name,
          `Сюжетная линия «${line.name}» в статусе «${line.status}».`,
          `Проверьте, кто двигает эту линию дальше.`
        )
      );
    }
  }

  // 5. Погибший персонаж всё ещё владеет предметами.
  for (const character of characters) {
    if (character.status === 'deceased' && (character.inventory || []).length > 0) {
      issues.push(
        makeIssue(
          'info',
          `Погибший ${character.name} всё ещё владеет предметами`,
          character.name,
          `Инвентарь погибшего: ${(character.inventory || []).join(', ')}.`,
          `Распределите предметы или очистите инвентарь.`
        )
      );
    }
  }

  // --- Упоминания в тексте главы (эвристика «имя + глагол действия») ---

  const sentences = chapterContent ? splitSentences(chapterContent) : [];

  if (sentences.length > 0) {
    for (const character of characters) {
      if (character.status !== 'deceased' && character.status !== 'lost') continue;
      const sentence = sentences.find(s => nameInSentence(s, character.name) && hasActionVerb(s));
      if (!sentence) continue;
      const isDeceased = character.status === 'deceased';
      const critical = hasActionVerb(sentence, true);
      issues.push(
        makeIssue(
          critical ? 'critical' : 'warning',
          isDeceased
            ? `Погибший персонаж ${character.name} действует в тексте`
            : `Пропавший персонаж ${character.name} действует в тексте`,
          character.name,
          `В главе ${character.name} совершает действие, хотя в Библии отмечен как ${
            isDeceased ? 'погибший' : 'пропавший'
          }.`,
          `Если это не воспоминание/флешбэк — приведите текст или статус в Библии в соответствие.`
        )
      );
    }

    for (const item of items) {
      if (item.status !== 'lost' && item.status !== 'destroyed') continue;
      const sentence = sentences.find(s => nameInSentence(s, item.name) && hasActionVerb(s));
      if (!sentence) continue;
      issues.push(
        makeIssue(
          'warning',
          item.status === 'destroyed'
            ? `Уничтоженный предмет «${item.name}» используется в тексте`
            : `Потерянный предмет «${item.name}» используется в тексте`,
          item.name,
          `Предмет «${item.name}» помечен как ${
            item.status === 'destroyed' ? 'уничтоженный' : 'потерянный'
          }, но в главе им действуют.`,
          `Уточните статус предмета в Библии или уберите его из сцены.`
        )
      );
    }

    for (const loc of locations) {
      if (loc.status !== 'destroyed') continue;
      const sentence = sentences.find(s => nameInSentence(s, loc.name) && hasActionVerb(s));
      if (!sentence) continue;
      issues.push(
        makeIssue(
          'warning',
          `Разрушенная локация «${loc.name}» участвует в действии`,
          loc.name,
          `Локация «${loc.name}» помечена как разрушенная, но в главе в ней происходит действие.`,
          `Уточните статус локации или перенесите сцену.`
        )
      );
    }
  }

  return {
    hasIssues: issues.some(i => i.severity === 'critical' || i.severity === 'warning'),
    score: scoreFromIssues(issues),
    issues,
    positiveHighlights: [],
  };
}

/** Нормализация текста замечания для дедупликации. */
function normalizeIssueText(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Ключ замечания для дедупликации: сущность + нормализованный текст. */
function issueKey(issue: ContinuityIssue): string {
  return `${normalizeKey(issue.entityName || '')}#${normalizeIssueText(issue.issue)}`;
}

/**
 * Сливает локальные и ИИ-замечания: дедуп по `entityName + нормализованный текст`,
 * `hasIssues` = есть `critical`/`warning`, `score` — минимум из оценок; потолок 50
 * применяется только к критическому замечанию, которое подтвердила одна проверка
 * из двух (см. комментарий в теле).
 */
export function mergeContinuity(
  structural: ContinuityCheckResult | null,
  llm: ContinuityCheckResult | null
): ContinuityCheckResult {
  const structuralIssues = structural?.issues || [];
  const llmIssues = (llm?.issues || []).map(issue => ({
    ...issue,
    source: issue.source ?? ('llm' as const),
  }));

  const seen = new Set<string>();
  const merged: ContinuityIssue[] = [];
  for (const issue of [...structuralIssues, ...llmIssues]) {
    const key = issueKey(issue);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(issue);
  }

  const hasIssues = merged.some(i => i.severity === 'critical' || i.severity === 'warning');

  const scores = [structural?.score, llm?.score].filter(
    (n): n is number => typeof n === 'number'
  );
  let score = scores.length > 0 ? Math.min(...scores) : 100;
  // Потолок 50 — страховка от «оптимистичной» оценки, когда критический дефект
  // увидела только одна из проверок. Если обе независимо нашли один и тот же
  // дефект (дедуп оставил одно замечание), минимум их оценок уже его учитывает,
  // и повторно резать балл нельзя — иначе слияние занижает оценку главы.
  const structuralKeys = new Set(structuralIssues.map(issueKey));
  const llmKeys = new Set(llmIssues.map(issueKey));
  const unconfirmedCritical = merged.some(
    issue =>
      issue.severity === 'critical' &&
      !(structuralKeys.has(issueKey(issue)) && llmKeys.has(issueKey(issue)))
  );
  if (unconfirmedCritical) score = Math.min(score, 50);

  const highlights = Array.from(
    new Set([...(structural?.positiveHighlights || []), ...(llm?.positiveHighlights || [])])
  );

  return { hasIssues, score, issues: merged, positiveHighlights: highlights };
}
