/**
 * Замечания аналитика → заметки главы.
 *
 * Почему заметки, а не новое поле книги. Замечание — это «что поправить в
 * этом месте текста», то есть ровно смысл `Chapter.styleFeedback.notes`: оно
 * попадает в промпт блоком `[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]`
 * (`buildStyleFeedbackBlock`), считается кнопкой «Переписать по замечаниям»,
 * переживает ревизию (`reconcileStyleFeedback`), имеет UI, удаление и перенос в
 * правила стиля. Отдельное поле `importIssues` потребовало бы типа и
 * нормализации в `bookSchema`, второго блока промпта (и бампа
 * `DEFAULT_PROMPTS_VERSION`), второго счётчика и второго пути к той же кнопке.
 *
 * Провенанс остаётся на самом пункте: `origin: 'import'` (опциональное поле —
 * миграций нет) и тип замечания началом текста («нестыковка: …»).
 *
 * **Цитата-якорь проверяется по факту текста.** Модель возвращает цитату с
 * расхождениями, а `parse.ts` режет только длину. Если цитаты в тексте нет,
 * замечание приезжает **без** якоря — как заметка ко всей главе: иначе ревизор
 * искал бы фрагмент, которого не существует, и «общее замечание» превращалось бы
 * в правку соседней сцены.
 */
import type { ImportIssue, ImportIssueSeverity } from '../../types/bookImport';
import type { StyleNote } from '../../types/styleFeedback';
import { clampNote, clampQuote, normalizeFeedback } from '../styleFeedback';
import { generateId } from '../ids';

/** Подписи типов замечаний: те же слова, что в панели набора. */
const SEVERITY_LABELS: Record<ImportIssueSeverity, string> = {
  logic: 'логика',
  continuity: 'нестыковка',
  fact: 'факт',
  style: 'стиль',
};

/**
 * Текст заметки: тип, замечание и предлагаемая правка одной строкой.
 *
 * Тип виден в тексте, а не только бейджем: заметка уходит в промпт текстом, и
 * ревизор должен понимать, о чём замечание («нестыковка» и «стиль» требуют
 * разных правок).
 */
function noteTextFromIssue(issue: ImportIssue): string {
  const label = SEVERITY_LABELS[issue.severity] ?? '';
  const head = label ? `${label}: ${issue.issue}` : issue.issue;
  const tail = issue.suggestion ? ` · правка: ${issue.suggestion}` : '';
  return clampNote(`${head}${tail}`) || '';
}

/**
 * Якорь заметки: цитата принимается, только если буквально есть в тексте главы.
 * Пробелы схлопываются с обеих сторон — `clampQuote` всё равно их схлопывает, а
 * перевод строки в тексте не должен отменять совпадение.
 */
function anchorFor(issue: ImportIssue, chapterText: string): string | undefined {
  const quote = (issue.quote || '').replace(/\s+/g, ' ').trim();
  if (!quote) return undefined;
  const haystack = (chapterText || '').replace(/\s+/g, ' ');
  return haystack.includes(quote) ? clampQuote(quote) : undefined;
}

/**
 * Замечания одной главы → заметки этой главы.
 *
 * Дедуп и обрезка — те же, что у заметок автора (`normalizeFeedback`): одно
 * замечание не появится дважды, а текст не выйдет за `STYLE_NOTE_MAX`.
 */
export function styleNotesFromIssues(
  issues: ImportIssue[],
  chapterText: string,
  now = Date.now()
): StyleNote[] {
  const notes: StyleNote[] = [];
  for (const issue of issues) {
    const text = noteTextFromIssue(issue);
    if (!text) continue;
    const quote = anchorFor(issue, chapterText);
    notes.push({
      id: generateId(),
      text,
      createdAt: now,
      origin: 'import',
      ...(quote ? { quote } : {}),
    });
  }
  return normalizeFeedback({ marks: [], notes }).notes;
}
