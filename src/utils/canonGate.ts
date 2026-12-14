/**
 * Канон-гейт: детерминированная проверка имён, бытовых фактов и лексикона.
 *
 * Модель выводит отчество, класс и возраст «из головы»; один и тот же персонаж
 * за книгу может стать Викторовичем, Петровичем и Сергеевичем. Промпт это не
 * лечит. Здесь — проверка по канону книги и Библии, с точной цитатой.
 */
import type { Book } from '../types/book';
import type { Character } from '../types/entities';

export type CanonIssueCode =
  | 'patronymic-mismatch'
  | 'class-mismatch'
  | 'age-context'
  | 'forbidden-term'
  | 'latex-math'
  | 'spelling'
  | 'institution-number';

export interface CanonIssue {
  code: CanonIssueCode;
  severity: 'P0' | 'P1' | 'P2';
  message: string;
  quote?: string;
}

/** Подписи кодов канона: панель показывает симптом, а не машинный ключ. */
export const CANON_ISSUE_LABELS: Record<CanonIssueCode, string> = {
  'patronymic-mismatch': 'Отчество персонажа',
  'class-mismatch': 'Класс или статус',
  'age-context': 'Возраст',
  'forbidden-term': 'Запрещённая лексика',
  'latex-math': 'Формула в тексте',
  spelling: 'Написание имени',
  'institution-number': 'Учреждение с номером без канона',
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');
}

function sentenceAround(text: string, index: number, length: number): string {
  const start = Math.max(0, text.lastIndexOf('.', index) + 1, text.lastIndexOf('!', index) + 1, text.lastIndexOf('?', index) + 1);
  const ends = [text.indexOf('.', index + length), text.indexOf('!', index + length), text.indexOf('?', index + length)]
    .filter(pos => pos >= 0)
    .sort((a, b) => a - b);
  const end = ends[0] !== undefined ? ends[0] + 1 : text.length;
  return text.slice(start, Math.min(end, start + 320)).trim();
}

function characterShortName(character: Character): string {
  const full = character.fullName?.trim();
  if (full) return full.split(/\s+/)[0];
  return character.name.trim().split(/\s+/)[0] || character.name.trim();
}

function checkPatronymics(text: string, characters: Character[]): CanonIssue[] {
  const issues: CanonIssue[] = [];
  for (const character of characters) {
    if (!character.patronymic?.trim()) continue;
    const short = characterShortName(character);
    if (!short || short.length < 2) continue;
    const re = new RegExp(
      `(?<![А-Яа-яЁё])${escapeRegex(short)}\\s+([А-ЯЁ][а-яё]+(?:ович|евич|ич|овна|евна|ична|инична))(?![А-Яа-яЁё])`,
      'g'
    );
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const seen = match[1];
      if (normalize(seen) === normalize(character.patronymic)) continue;
      issues.push({
        code: 'patronymic-mismatch',
        severity: 'P0',
        message: `Отчество «${seen}» не совпадает с каноном «${character.patronymic}» (${short}).`,
        quote: sentenceAround(text, match.index, match[0].length),
      });
    }
  }
  return issues;
}

function checkClasses(text: string, characters: Character[]): CanonIssue[] {
  const graded = characters.filter(character => character.grade || character.class);
  if (graded.length === 0) return [];
  const issues: CanonIssue[] = [];
  const re = /\d{1,2}\s*[-–]\s*[А-ЯЁ](?![А-Яа-яЁё])/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    // Класс проверяем только рядом с персонажем, у которого класс задан:
    // иначе любое упоминание чужого класса в школе — ложное срабатывание.
    const window = text.slice(Math.max(0, match.index - 140), match.index + match[0].length + 140);
    const owner = graded.find(character => {
      const short = characterShortName(character);
      return short && new RegExp(`(?<![А-Яа-яЁё])${escapeRegex(short)}(?![А-Яа-яЁё])`, 'i').test(window);
    });
    if (!owner) continue;
    const allowed = normalize(owner.grade || owner.class || '');
    if (normalize(match[0]) === allowed) continue;
    issues.push({
      code: 'class-mismatch',
      severity: 'P0',
      message: `Класс «${match[0]}» не совпадает с каноном «${owner.grade || owner.class}» (${owner.name}).`,
      quote: sentenceAround(text, match.index, match[0].length),
    });
  }
  return issues;
}

function checkAgeContext(text: string, characters: Character[]): CanonIssue[] {
  const issues: CanonIssue[] = [];
  for (const character of characters) {
    if (typeof character.age !== 'number' || character.age < 7) continue;
    const short = characterShortName(character);
    if (!short) continue;
    const re = new RegExp(`(?<![А-Яа-яЁё])${escapeRegex(short)}(?![А-Яа-яЁё])`, 'gi');
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const window = text.slice(Math.max(0, match.index - 80), match.index + 120).toLowerCase();
      if (!/садик|детский сад|ясли/.test(window)) continue;
      issues.push({
        code: 'age-context',
        severity: 'P0',
        message: `${short} — ${character.age} лет; «садик» противоречит возрасту.`,
        quote: sentenceAround(text, match.index, match[0].length),
      });
    }
  }
  return issues;
}

function checkForbiddenTerms(text: string, book: Book): CanonIssue[] {
  const issues: CanonIssue[] = [];
  const banned = book.canon?.lexicon?.ban || [];
  for (const term of banned) {
    const clean = term.trim();
    if (!clean) continue;
    const re = new RegExp(`(?<![А-Яа-яЁё])${escapeRegex(clean)}[А-Яа-яЁё]*`, 'gi');
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      issues.push({
        code: 'forbidden-term',
        severity: 'P1',
        message: `Запрещённое слово «${clean}»: в каноне книги оно не используется.`,
        quote: sentenceAround(text, match.index, match[0].length),
      });
    }
  }
  return issues;
}

function checkLatex(text: string): CanonIssue[] {
  const issues: CanonIssue[] = [];
  const patterns: RegExp[] = [/\$[^$\n]{1,120}\$/g, /\\[a-zA-Z]{2,}/g];
  for (const re of patterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      issues.push({
        code: 'latex-math',
        severity: 'P0',
        message: 'LaTeX-разметка в прозе: используйте обычные символы или слова.',
        quote: sentenceAround(text, match.index, match[0].length),
      });
    }
  }
  return issues;
}

/**
 * Номера учреждений и классов, которых нет в каноне.
 *
 * Модель любит придумать «школу № 147» или «класс 7-Б» на пустом месте. Если
 * номер не встречается ни в одной сущности Библии, ни в фактах канона — это
 * новая сущность, и её надо либо ввести в канон, либо убрать.
 */
function checkInstitutionNumbers(text: string, book: Book): CanonIssue[] {
  const known = [
    ...(book.entities?.characters ?? []).flatMap(c => [
      c.name,
      c.fullName ?? '',
      c.school ?? '',
      c.grade ?? '',
      c.class ?? '',
    ]),
    ...(book.entities?.locations ?? []).map(l => l.name),
    ...(book.entities?.items ?? []).map(i => i.name),
    ...(book.canon?.facts ?? []),
  ]
    .map(value => normalize(value))
    .filter(Boolean);

  const issues: CanonIssue[] = [];
  // Только учреждения и класс с литерой: «дело №», «палата №», «объект №» —
  // обычная проза, а не новая сущность.
  const re = /(?:школ[а-я]*|учрежден[а-я]*)\s*(?:№|номер|#)?\s*\d+|класс\s*\d{1,2}\s*[-–]\s*[А-ЯЁ]/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const token = normalize(match[0]);
    if (known.some(name => name.includes(token) || token.includes(name))) continue;
    issues.push({
      code: 'institution-number',
      severity: 'P1',
      message: `«${match[0].trim()}» не найдено в каноне: новая учрежденческая сущность без записи в Библии.`,
      quote: sentenceAround(text, match.index, match[0].length),
    });
  }
  return issues;
}

function checkSpelling(text: string): CanonIssue[] {
  const issues: CanonIssue[] = [];
  const re = /Эвклид[А-Яа-яЁё]*/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    issues.push({
      code: 'spelling',
      severity: 'P1',
      message: 'Правильно: «Евклид».',
      quote: sentenceAround(text, match.index, match[0].length),
    });
  }
  return issues;
}

/** Все нарушения канона в тексте. Порядок — от P0 к P2. */
export function checkCanon(text: string, book: Book): CanonIssue[] {
  if (!text.trim()) return [];
  const characters = book.entities?.characters || [];
  const issues = [
    ...checkPatronymics(text, characters),
    ...checkClasses(text, characters),
    ...checkAgeContext(text, characters),
    ...checkLatex(text),
    ...checkForbiddenTerms(text, book),
    ...checkInstitutionNumbers(text, book),
    ...checkSpelling(text),
  ];
  const rank = { P0: 0, P1: 1, P2: 2 } as const;
  return issues.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

/** Компактный блок канона для планировщика и писателя. */
export function buildCanonBlock(book: Book): string {
  const lines: string[] = ['[КАНОН КНИГИ]'];
  const canon = book.canon;
  if (canon?.tense) {
    lines.push(`Время повествования: ${canon.tense === 'past' ? 'прошедшее' : canon.tense === 'present' ? 'настоящее' : 'смешанное'}.`);
  }
  if (canon?.pov) lines.push(`Точка зрения: ${canon.pov}.`);

  const characters = book.entities?.characters || [];
  const withForms = characters.filter(character => character.fullName || character.patronymic);
  if (withForms.length > 0) {
    lines.push('Имена и обращения:');
    for (const character of withForms) {
      const forms = character.addressForms?.length
        ? ` Обращения: ${character.addressForms.join('; ')}.`
        : '';
      const facts = [
        character.age ? `${character.age} лет` : '',
        character.grade || character.class ? `${character.grade || character.class}` : '',
        character.school || '',
      ].filter(Boolean);
      lines.push(
        `- ${character.fullName || character.name}${character.patronymic ? ` (отчество: ${character.patronymic})` : ''}.${forms}${
          facts.length ? ` Факты: ${facts.join(', ')}.` : ''
        }`
      );
    }
  }

  if (canon?.facts?.length) {
    lines.push(`Жёсткие факты: ${canon.facts.join('; ')}.`);
  }
  if (canon?.lexicon?.ban?.length) {
    lines.push(`Не использовать: ${canon.lexicon.ban.join(', ')}.`);
  }
  if (lines.length === 1) return '';
  lines.push('Не меняй эти формы, числа и слова без прямой правки канона.');
  return lines.join('\n');
}
