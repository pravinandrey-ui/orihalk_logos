import { useEffect, useMemo, useState } from 'react';
import type { Book } from '../../types/book';
import { collectBookIssues } from '../../utils/bookDiagnostics';
import { filterIgnoredIssues, type BookIssue } from '../../utils/bookIssue';
import { selectNotificationIssues } from '../../utils/issueRelevance';
import { useIssueNotify } from '../../hooks/useIssueNotify';
import { useBookStore } from '../../stores/useBookStore';
import { seriesContextFromMeta } from '../../types/series';
import { reportError } from '../../utils/errorReporter';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import { filterIssuesForInterface } from '../../utils/interfaceMode';

/**
 * Состояние уведомления: причины открытой главы, тумблеры и то, что реально
 * видно. Сбор один на полосу (`WorkspaceRunStrip` зовёт хук, чтобы не рисовать
 * пустую строку), поэтому и чип, и полоса читают один результат.
 *
 * Хук вынесен из `IssueNotifyChip.tsx`: компонентный файл экспортирует только
 * компоненты (`react-refresh/only-export-components`).
 */
export interface IssueNotifications {
  /**
   * Причины главы и книжные (без `info`-подсказок), уместные текущему шагу:
   * фильтр `selectNotificationIssues` скрывает советы, которые рано давать.
   */
  scoped: BookIssue[];
  /** Глава или книга отключены тумблером. */
  muted: boolean;
  /** Что рендерить: `scoped`, если тумблеры не выключены. */
  visible: BookIssue[];
}

/**
 * Причины для бейджа рабочей зоны.
 *
 * Сбор читает всю книгу, поэтому он отложен (600 мс) и мемоизирован по ссылке
 * книги — набор текста не должен тормозить. Фильтрация по главе идёт уже после
 * сбора: она дешёвая.
 */
export function useIssueNotifications(
  book: Book | null,
  chapterId: string | null | undefined
): IssueNotifications {
  const [issues, setIssues] = useState<BookIssue[]>([]);
  const { showAi } = useInterfaceMode();
  const prefs = useIssueNotify();
  const bookList = useBookStore(state => state.bookList);

  useEffect(() => {
    if (!book || !showAi) {
      setIssues([]);
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        // Сбор идёт через кэш метрик (`analyzeProseCached`/`chapterVolume`):
        // неизменившиеся главы не пересчитываются каждые 600 мс. Игнорированные
        // причины отбрасываются сразу — они не должны попадать ни в бейдж, ни в
        // уведомление (но остаются в «Аналитике»).
        const series = book.seriesId
          ? seriesContextFromMeta(
              useBookStore.getState().bookList,
              book.seriesId,
              book.id
            )
          : undefined;
        setIssues(
          filterIssuesForInterface(
            filterIgnoredIssues(
              collectBookIssues(book, { series: series ?? undefined }),
              book.ignoredIssueKeys
            ),
            showAi
          )
        );
      } catch (error) {
        // Пустой список — это «причин нет», а не «считать не смогли»: сбой
        // обязан остаться в журнале, иначе дефект в диагностике не виден.
        // `silent` гасит только тост — запись в журнал при этом идёт.
        setIssues([]);
        reportError(error, 'issues:collect', { silent: true });
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [book, bookList, showAi]);

  return useMemo<IssueNotifications>(() => {
    const scoped = selectNotificationIssues(issues, book, chapterId);
    const muted =
      !!book &&
      (prefs.mutedBooks.includes(book.id) ||
        (!!chapterId && prefs.mutedChapters.includes(chapterId)));
    return { scoped, muted, visible: muted ? [] : scoped };
  }, [issues, chapterId, prefs, book]);
}
