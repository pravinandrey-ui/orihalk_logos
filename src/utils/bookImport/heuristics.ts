/**
 * Оффлайн-эвристика: третий канал анализа, а не заглушка.
 *
 * Без ключа API и без сети книга всё равно получает метаданные:
 *  - название — из подсказки файла (`<h1>`/`<title>`/имя файла);
 *  - жанр — по ключевым словам и `canonicalizeGenre`;
 *  - синопсис — из первых абзацев.
 *
 * **Библия этим каналом не собирается.** Раньше персонажи угадывались по словам
 * с заглавной буквы и в канон попадали «Тогда», «Мне», «Почему», падежные формы
 * одного имени. Ложные сущности портят контекст и ledger сильнее, чем пустая
 * Библия, поэтому оффлайн-канал честно оставляет её пустой: нужен ИИ или ручной
 * ввод.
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

  const diff: ExtractedEntityDiff = {
    summaryOfEvents: summaries
      .slice(0, 12)
      .map(item => item.summary)
      .join(' ')
      .slice(0, 800),
    emotionalScore: 0,
    charactersToCreate: [],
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
