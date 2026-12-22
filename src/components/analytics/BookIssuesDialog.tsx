import React, { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { DiagnosticsList } from './DiagnosticsList';
import { useDiagnosticsExtra } from './useDiagnosticsExtra';
import { collectBookIssues } from '../../utils/bookDiagnostics';
import { filterIgnoredIssues, groupIssues, issueKey } from '../../utils/bookIssue';
import { countCompletedChapters } from '../../utils/chapterProgress';
import { emitAppCommand } from '../../utils/commandBus';
import { useBookStore } from '../../stores/useBookStore';
import { countLabel } from '../../utils/pluralize';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import { filterIssuesForInterface } from '../../utils/interfaceMode';
import type { Book } from '../../types/book';

/**
 * «Причины уведомлений» в диалоге: тот же реестр, что в Аналитике, но без ухода из рабочей
 * зоны.
 *
 * В простом режиме Аналитика скрыта — бейдж предупреждений вёл «в никуда»:
 * клик открывал раздел, которого пользователь не видит. Диалог даёт причинам
 * единственный вход, который работает в обоих режимах; в экспертном снизу
 * остаётся ссылка в полный раздел.
 *
 * **Игнор.** Не каждую причину автор собирается лечить сейчас: «Игнорировать»
 * пишет ключ в книгу (`Book.ignoredIssueKeys`), и причина перестаёт считаться в
 * бейдже рабочей зоны и всплывать в уведомлении. «Игнорировать всё» не создаёт
 * тупика: в шапке есть переключатель «Показать игнорированные», а в каждой такой
 * строке — «Вернуть».
 *
 * Сбор — общий (`collectBookIssues` + `groupIssues`): второй список причин не
 * появляется, диалог только рисует.
 */
export const BookIssuesDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: Book | null;
}> = ({ open, onOpenChange, book }) => {
  const extra = useDiagnosticsExtra(book);
  const { showAi } = useInterfaceMode();
  const [showIgnored, setShowIgnored] = useState(false);
  const ignoreIssue = useBookStore(state => state.ignoreIssue);
  const ignoreIssues = useBookStore(state => state.ignoreIssues);
  const restoreIssue = useBookStore(state => state.restoreIssue);

  const { groups, written, activeIssues, ignoredCount, total } = useMemo(() => {
    if (!book) {
      return { groups: [], written: 0, activeIssues: [], ignoredCount: 0, total: 0 };
    }
    const issues = filterIssuesForInterface(collectBookIssues(book, extra), showAi);
    const active = filterIgnoredIssues(issues, book.ignoredIssueKeys);
    const visible = showIgnored ? issues : active;
    return {
      groups: groupIssues(visible),
      written: countCompletedChapters(book),
      activeIssues: active,
      ignoredCount: issues.length - active.length,
      total: active.length,
    };
  }, [book, extra, showIgnored, showAi]);

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      testId="book-issues-dialog"
      icon={<AlertTriangle className="h-5 w-5" />}
      iconTone="warning"
      title="Причины уведомлений"
      description={
        total === 0
          ? ignoredCount > 0
            ? 'Все причины этой книги игнорированы.'
            : 'Проверки не нашли, что исправить.'
          : `${countLabel(total, ['причина', 'причины', 'причин'])} в книге «${book?.title ?? ''}»`
      }
      headerActions={
        ignoredCount > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            data-testid="book-issues-toggle-ignored"
            aria-pressed={showIgnored}
            onClick={() => setShowIgnored(value => !value)}
          >
            {showIgnored ? 'Скрыть игнорированные' : `Показать игнорированные (${ignoredCount})`}
          </Button>
        ) : undefined
      }
      footer={
        <>
          {activeIssues.length > 0 && (
            <Button
              variant="ghost"
              data-testid="book-issues-ignore-all"
              onClick={() => {
                ignoreIssues(activeIssues.map(issueKey));
                setShowIgnored(false);
              }}
            >
              Игнорировать всё
            </Button>
          )}
          <Button
            variant="ghost"
            data-testid="book-issues-open-analytics"
            onClick={() => {
              onOpenChange(false);
              emitAppCommand({ type: 'open-analytics', focus: 'diagnostics' });
            }}
          >
            Открыть Аналитику
          </Button>
          <Button data-testid="book-issues-close" onClick={() => onOpenChange(false)}>
            Понятно
          </Button>
        </>
      }
    >
      <DiagnosticsList
        groups={groups}
        written={written}
        bare
        ignoredKeys={book?.ignoredIssueKeys}
        showIgnored={showIgnored}
        onIgnore={ignoreIssue}
        onRestore={restoreIssue}
        // Переход выполнен — диалог закрывается: причина привела в место лечения,
        // а не осталась висеть поверх него.
        onAction={() => onOpenChange(false)}
      />
    </ModalShell>
  );
};
