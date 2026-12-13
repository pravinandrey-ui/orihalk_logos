import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  ISSUE_NOTIFY_LIMIT,
  getIssueNotifyPrefs,
  isBookNotifyMuted,
  isChapterNotifyMuted,
  setBookNotifyMuted,
  setChapterNotifyMuted,
  subscribeIssueNotify,
} from '../issueNotify';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * Тумблеры уведомлений о причинах.
 *
 * Ключевые обещания: глава и книга независимы (одно не гасит другое), снятие
 * тумблера возвращает уведомление, а списки не растут бесконечно.
 */

let storage: Storage;

beforeEach(() => {
  storage = stubWebStorage().local;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('issueNotify', () => {
  it('по умолчанию ничего не отключено', () => {
    expect(getIssueNotifyPrefs()).toEqual({ mutedBooks: [], mutedChapters: [] });
    expect(isBookNotifyMuted('book-1')).toBe(false);
    expect(isChapterNotifyMuted('ch-1')).toBe(false);
  });

  it('глава и книга отключаются независимо', () => {
    setChapterNotifyMuted('ch-1', true);
    expect(isChapterNotifyMuted('ch-1')).toBe(true);
    expect(isChapterNotifyMuted('ch-2')).toBe(false);
    expect(isBookNotifyMuted('book-1')).toBe(false);

    setBookNotifyMuted('book-1', true);
    expect(isBookNotifyMuted('book-1')).toBe(true);
    // Главы другой книги не задеты.
    expect(isChapterNotifyMuted('ch-2')).toBe(false);
  });

  it('снятие тумблера возвращает уведомление и не дублирует запись', () => {
    setChapterNotifyMuted('ch-1', true);
    setChapterNotifyMuted('ch-1', true);
    expect(getIssueNotifyPrefs().mutedChapters).toEqual(['ch-1']);

    setChapterNotifyMuted('ch-1', false);
    expect(getIssueNotifyPrefs().mutedChapters).toEqual([]);
    expect(isChapterNotifyMuted('ch-1')).toBe(false);
  });

  it('оповещает подписчиков и отписывается', () => {
    const seen: boolean[] = [];
    const unsubscribe = subscribeIssueNotify(prefs =>
      seen.push(prefs.mutedBooks.includes('book-1'))
    );
    setBookNotifyMuted('book-1', true);
    unsubscribe();
    setBookNotifyMuted('book-1', false);
    expect(seen).toEqual([true]);
  });

  it('держит списки в пределах лимита, вытесняя старые записи', () => {
    for (let index = 0; index < ISSUE_NOTIFY_LIMIT + 5; index += 1) {
      setChapterNotifyMuted(`ch-${index}`, true);
    }
    const { mutedChapters } = getIssueNotifyPrefs();
    expect(mutedChapters.length).toBe(ISSUE_NOTIFY_LIMIT);
    expect(mutedChapters).toContain(`ch-${ISSUE_NOTIFY_LIMIT + 4}`);
    expect(mutedChapters).not.toContain('ch-0');
  });

  it('битая запись в хранилище читается как «ничего не отключено»', () => {
    storage.setItem('orichalc-logos-issue-notify-v1', '{не json');
    expect(getIssueNotifyPrefs()).toEqual({ mutedBooks: [], mutedChapters: [] });
  });

  it('снапшот стабилен: повторный вызов возвращает ту же ссылку', () => {
    // Инвариант `useSyncExternalStore`: Object.is(prev, next) без изменений данных.
    expect(getIssueNotifyPrefs()).toBe(getIssueNotifyPrefs());
  });

  it('после записи ссылка меняется и данные новые', () => {
    const before = getIssueNotifyPrefs();
    setChapterNotifyMuted('ch-1', true);
    const after = getIssueNotifyPrefs();
    expect(after).not.toBe(before);
    expect(after.mutedChapters).toEqual(['ch-1']);
    // И снова стабильна.
    expect(getIssueNotifyPrefs()).toBe(after);
  });

  it('кэш не залипает: прямое изменение хранилища читается', () => {
    getIssueNotifyPrefs();
    storage.setItem(
      'orichalc-logos-issue-notify-v1',
      JSON.stringify({ mutedBooks: ['book-2'], mutedChapters: [] })
    );
    expect(getIssueNotifyPrefs().mutedBooks).toEqual(['book-2']);
    expect(isBookNotifyMuted('book-2')).toBe(true);
  });
});
