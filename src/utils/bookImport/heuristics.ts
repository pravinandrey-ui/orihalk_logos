/**
 * Оффлайн-эвристика: третий канал анализа, а не заглушка.
 *
 * Без ключа API и без сети книга всё равно получает метаданные и Библию:
 *  - название — из подсказки файла (`<h1>`/`<title>`/имя файла);
 *  - жанр — по ключевым словам и `canonicalizeGenre`;
 *  - синопсис — из первых абзацев;
 *  - персонажи — по частоте имён собственных с описанием «упомянут в N главах».
 *
 * Всё, что здесь считается, — производные данные: слова и объёмы берутся из
 * существующих функций (`countWords`, `canonicalizeGenre`), а не пишутся руками.
 */
import type { ImportChapterSummary, ImportedBookMeta } from '../../types/bookImport';
import type { ParsedChapter } from '../manuscriptImport/types';
import type { ExtractedEntityDiff } from '../../types/agent';
import { canonicalizeGenre } from '../../data/genreAliases';
import { normalizeImportedMeta } from './parse';
import { clampText } from './text';

/** Жанровые маркеры: первое совпадение побеждает, дальше — фолбэк. */
const GENRE_MARKERS: Array<{ genre: string; words: string[] }> = [
  { genre: 'Тёмное фэнтези', words: ['некромант', 'демон', 'проклят', 'тьма'] },
  { genre: 'Фэнтези', words: ['маг', 'магия', 'дракон', 'эльф', 'заклина', 'королевств', 'меч'] },
  { genre: 'Космоопера', words: ['звездолёт', 'звездолет', 'космос', 'планет', 'галакт'] },
  { genre: 'Научная фантастика', words: ['корабл', 'станц', 'андроид', 'нейросет', 'экспедиц'] },
  { genre: 'Детектив', words: ['детектив', 'следовател', 'убийств', 'преступлен', 'уликт'] },
  { genre: 'Триллер', words: ['погон', 'похит', 'заложник', 'террор'] },
  { genre: 'Хоррор', words: ['ужас', 'тварь', 'нежить', 'зомби', 'крик'] },
  { genre: 'Любовный роман', words: ['любов', 'поцелу', 'сердц', 'свидан'] },
  { genre: 'Исторический роман', words: ['император', 'князь', 'гусар', 'век', 'война 18'] },
  { genre: 'Психологический роман', words: ['память', 'детств', 'одиночеств', 'депресс'] },
];

/** Слова, которые пишутся с заглавной не потому, что это имя. */
const STOP_NAMES = new Set(
  [
    'он', 'она', 'они', 'оно', 'я', 'ты', 'мы', 'вы', 'но', 'и', 'да', 'нет', 'так', 'там', 'тут',
    'это', 'этот', 'эта', 'эти', 'тот', 'та', 'те', 'как', 'что', 'чтобы', 'когда', 'если', 'где',
    'кто', 'чем', 'для', 'при', 'про', 'без', 'над', 'под', 'через', 'после', 'перед', 'между',
    'потом', 'затем', 'вдруг', 'снова', 'опять', 'уже', 'ещё', 'еще', 'только', 'даже', 'ведь',
    'раз', 'два', 'три', 'господи', 'боже', 'чёрт', 'черт', 'дама', 'господин', 'доктор',
    'глава', 'часть', 'пролог', 'эпилог', 'конец', 'начало', 'книга', 'роман',
  ].map(word => word.toLowerCase())
);

/** Первое-второе предложение главы — короткое саммари без модели. */
function shortSummary(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const sentences = clean.match(/[^.!?…]+[.!?…]+/g) ?? [clean];
  let summary = '';
  for (const sentence of sentences) {
    if (summary && summary.length + sentence.length > 220) break;
    summary += sentence.trim() + ' ';
    if (summary.length > 120) break;
  }
  return clampText(summary.trim(), 400);
}

/** Жанр по ключевым словам первой половины книги. */
function guessGenre(chapters: ParsedChapter[], hint?: string): string {
  const sample = chapters
    .slice(0, Math.max(1, Math.ceil(chapters.length / 2)))
    .map(chapter => chapter.text)
    .join(' ')
    .toLowerCase()
    .slice(0, 60_000);

  for (const marker of GENRE_MARKERS) {
    if (marker.words.some(word => sample.includes(word))) {
      return canonicalizeGenre(marker.genre, { silent: true });
    }
  }
  return canonicalizeGenre(hint || 'Современная проза', { silent: true }) || 'Современная проза';
}

/** Синопсис из первых абзацев: что происходит в начале книги. */
function guessSynopsis(chapters: ParsedChapter[]): string {
  const paragraphs = chapters
    .slice(0, 3)
    .flatMap(chapter => chapter.text.split(/\n{2,}/))
    .map(paragraph => paragraph.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 3);
  return clampText(paragraphs.join(' '), 900);
}

interface NameStat {
  name: string;
  mentions: number;
  chapters: Set<number>;
}

/**
 * Имена собственные по частоте. Считаем слова с заглавной буквы, встречающиеся
 * не в начале предложения, и оставляем те, что попали хотя бы в две главы.
 */
function collectNames(chapters: ParsedChapter[]): NameStat[] {
  const stats = new Map<string, NameStat>();

  chapters.forEach((chapter, index) => {
    // Смотрим текст без начала предложений: режем по знакам конца фразы.
    const sentences = chapter.text.split(/[.!?…\n]+/);
    for (const sentence of sentences) {
      const words = sentence.trim().split(/\s+/).slice(1);
      for (const rawWord of words) {
        const word = rawWord.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
        if (!word || word.length < 3) continue;
        if (!/^\p{Lu}/u.test(word)) continue;
        const key = word.toLowerCase();
        if (STOP_NAMES.has(key)) continue;
        const stat = stats.get(key) ?? { name: word, mentions: 0, chapters: new Set<number>() };
        stat.mentions += 1;
        stat.chapters.add(index + 1);
        stats.set(key, stat);
      }
    }
  });

  return [...stats.values()]
    .filter(stat => stat.chapters.size >= 2 || stat.mentions >= 3)
    .sort((a, b) => b.chapters.size - a.chapters.size || b.mentions - a.mentions)
    .slice(0, 8);
}

interface HeuristicInput {
  chapters: ParsedChapter[];
  /** Название-гипотеза: имя файла, `<h1>`/`<title>`, `book-title` FB2. */
  titleGuess: string;
  genreHint?: string;
}

interface HeuristicResult {
  meta: ImportedBookMeta;
  diff: ExtractedEntityDiff;
  summaries: ImportChapterSummary[];
}

/** Полный оффлайн-разбор книги. Никогда не бросает и не ходит в сеть. */
export function runHeuristicAnalysis(input: HeuristicInput): HeuristicResult {
  const { chapters } = input;
  const summaries: ImportChapterSummary[] = chapters.map((chapter, index) => ({
    number: index + 1,
    summary: shortSummary(chapter.text) || chapter.title,
  }));

  const names = collectNames(chapters);
  const diff: ExtractedEntityDiff = {
    summaryOfEvents: summaries
      .slice(0, 12)
      .map(item => item.summary)
      .join(' ')
      .slice(0, 800),
    emotionalScore: 0,
    charactersToCreate: names.map(stat => ({
      name: stat.name,
      description: `Упомянут в ${stat.chapters.size} главах книги (оффлайн-разбор без ИИ).`,
      status: 'active' as const,
      inventory: [],
      canonFacts: [],
      details: '',
      importance: stat.chapters.size >= Math.max(3, Math.ceil(chapters.length / 3)) ? ('main' as const) : ('minor' as const),
      sourceQuote: '',
    })),
    charactersToUpdate: [],
    locationsToCreate: [],
    locationsToUpdate: [],
    itemsToCreate: [],
    itemsToUpdate: [],
    plotLinesToCreate: [],
    plotLinesToUpdate: [],
  };

  const meta = normalizeImportedMeta(
    {
      title: input.titleGuess,
      genre: guessGenre(chapters, input.genreHint),
      synopsis: guessSynopsis(chapters),
      kind: chapters.length <= 3 && chapters.length > 0 ? 'story' : 'book',
    },
    {
      title: input.titleGuess || 'Импортированная книга',
      genre: 'Современная проза',
      synopsis: '',
      kind: 'book',
    }
  );

  return { meta, diff, summaries };
}
