/**
 * Решения по замечаниям аналитика: ключ, значение по умолчанию и счётчики.
 *
 * Замечание — совет, а не правка, поэтому у автора два решения: отправить его в
 * книгу заметкой главы (`book`) или осознанно отклонить (`ignored`). Доставка
 * фильтруется на сборке нагрузки (`payload.ts`), а сам разбор остаётся полным:
 * игнорированное замечание видно в панели и на шаге «Результат».
 *
 * Ключ строится из **содержания**, а не из индекса в массиве: повторный разбор
 * набора не должен сбрасывать решения, а одинаковые замечания в одной главе
 * различаются, потому что у них разный текст. Глава в ключе обязательна:
 * «нестыковка» в главе 2 и та же формулировка в главе 7 — два замечания, а не
 * одно.
 */
import type { ImportIssue, ImportIssueDecision } from '../../types/bookImport';

/** Ключ замечания: глава + тип + текст замечания. */
export function issueKey(issue: ImportIssue): string {
  return `${issue.chapterNumber}|${issue.severity}|${issue.issue.trim()}`;
}

/** Решение по замечанию: по умолчанию — «в книгу». */
export function decisionOf(
  decisions: Record<string, ImportIssueDecision> | undefined,
  issue: ImportIssue
): ImportIssueDecision {
  return decisions?.[issueKey(issue)] === 'ignored' ? 'ignored' : 'book';
}

/** Замечания, которые действительно уедут в книгу. */
export function deliveredIssues(
  issues: ImportIssue[],
  decisions: Record<string, ImportIssueDecision> | undefined
): ImportIssue[] {
  return issues.filter(issue => decisionOf(decisions, issue) === 'book');
}

/**
 * Замечания без повторов: одно и то же замечание главы — одно замечание.
 *
 * Разбор может вернуть одну и ту же формулировку дважды (повтор в ответе модели,
 * пересечение пачек). Заметка в главе дедуплицируется, поэтому счётчик
 * провенанса и нагрузка обязаны считать то же самое, иначе автор читает «2
 * замечания» там, где в книге лежит одно.
 */
export function uniqueIssues(issues: ImportIssue[]): ImportIssue[] {
  const seen = new Set<string>();
  const result: ImportIssue[] = [];
  for (const issue of issues) {
    const key = issueKey(issue);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(issue);
  }
  return result;
}

/** Счётчики для шапки секции и шага «Результат». */
export function issuesDecisionCounts(
  issues: ImportIssue[],
  decisions: Record<string, ImportIssueDecision> | undefined
): { total: number; toBook: number; ignored: number } {
  const toBook = deliveredIssues(issues, decisions).length;
  return { total: issues.length, toBook, ignored: issues.length - toBook };
}

/** Записать решение, не теряя остальные (иммутабельно). */
export function withDecision(
  decisions: Record<string, ImportIssueDecision> | undefined,
  issue: ImportIssue,
  decision: ImportIssueDecision
): Record<string, ImportIssueDecision> {
  return { ...(decisions ?? {}), [issueKey(issue)]: decision };
}

/**
 * Терпимое чтение решений из черновика: только известные значения и строковые
 * ключи. Мусор отбрасывается — иначе старый или битый черновик скрывал бы
 * замечания, которых никто не отклонял.
 */
export function normalizeIssueDecisions(raw: unknown): Record<string, ImportIssueDecision> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, ImportIssueDecision> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key) continue;
    if (value === 'book' || value === 'ignored') result[key] = value;
  }
  return result;
}
