import { describe, expect, it } from 'vitest';
import type { BookIssue } from '../bookIssue';
import { filterIgnoredIssues, ignoredIssueCount, isIssueIgnored, issueKey } from '../bookIssue';

/**
 * Игнор причин: ключ и фильтрация.
 *
 * Ключ — `code + chapterId + title`, то есть содержание, а не позиция в списке:
 * после правки главы причина не должна «слетать» с игнора, а игнор одной главы
 * не должен скрывать ту же причину в другой.
 */

const issue = (patch: Partial<BookIssue> = {}): BookIssue => ({
  code: 'chapter-without-plan',
  layer: 'structure',
  severity: 'warning',
  certainty: 'fact',
  title: 'Глава без плана',
  chapterId: 'ch-1',
  chapterNumber: 1,
  occurrences: 1,
  systemic: false,
  ...patch,
});

describe('issueKey', () => {
  it('стабилен при неизменном содержании причины', () => {
    expect(issueKey(issue())).toBe(issueKey(issue({ chapterNumber: 9, occurrences: 4 })));
  });

  it('различает причины с разным кодом, главой или заголовком', () => {
    expect(issueKey(issue({ code: 'no-style' }))).not.toBe(issueKey(issue()));
    expect(issueKey(issue({ chapterId: 'ch-2' }))).not.toBe(issueKey(issue()));
    expect(issueKey(issue({ title: 'Другая причина' }))).not.toBe(issueKey(issue()));
  });

  it('меняющийся счётчик в заголовке не сбрасывает игнор', () => {
    const before = issue({ title: 'Пайплайн: 2 замечания' });
    const after = issue({ title: 'Пайплайн: 5 замечаний' });
    expect(issueKey(before)).toBe(issueKey(after));
    expect(isIssueIgnored(after, [issueKey(before)])).toBe(true);
  });

  it('старый точный ключ продолжает работать', () => {
    const legacy = 'chapter-without-plan|ch-1|Глава без плана';
    expect(isIssueIgnored(issue(), [legacy])).toBe(true);
  });
});

describe('filterIgnoredIssues', () => {
  const first = issue();
  const second = issue({ chapterId: 'ch-2', chapterNumber: 2 });
  const global = issue({ chapterId: undefined, chapterNumber: undefined, title: 'Нет замысла' });

  it('без списка игнора ничего не меняет', () => {
    expect(filterIgnoredIssues([first, second], undefined)).toEqual([first, second]);
    expect(filterIgnoredIssues([first, second], [])).toEqual([first, second]);
  });

  it('убирает только игнорированную причину, не теряя соседнюю главу', () => {
    const result = filterIgnoredIssues([first, second], [issueKey(first)]);
    expect(result).toEqual([second]);
  });

  it('книжная причина без главы фильтруется своим ключом', () => {
    expect(filterIgnoredIssues([global, first], [issueKey(global)])).toEqual([first]);
  });

  it('чужие ключи не скрывают причин', () => {
    expect(filterIgnoredIssues([first], ['мусор'])).toEqual([first]);
    expect(isIssueIgnored(first, ['мусор'])).toBe(false);
  });

  it('считает игнорированные, чтобы подпись «Показать игнорированные (N)» была верной', () => {
    expect(ignoredIssueCount([first, second, global], [issueKey(first), issueKey(global)])).toBe(2);
  });
});
