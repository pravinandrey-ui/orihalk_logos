/**
 * Хост мастера импорта книги: всегда смонтирован на корне и подписан на
 * `open-book-import`.
 *
 * Мастер тянет парсер EPUB/FB2 и промпты анализа, поэтому грузится лениво при
 * первом открытии — сам хост обязан оставаться крошечным.
 */
import React, { Suspense, lazy, useEffect } from 'react';
import { useEverOpened } from '../../../hooks/useEverOpened';
import { subscribeAppCommands } from '../../../utils/commandBus';
import { useBookImportStore } from '../../../stores/useBookImportStore';

const BookImportSession = lazy(() =>
  import('./BookImportSession').then(module => ({ default: module.BookImportSession }))
);

interface BookImportHostProps {
  /** Книга создана: приложение переходит в рабочую зону. */
  onOpenBook?: (bookId: string) => void;
}

export const BookImportHost: React.FC<BookImportHostProps> = ({ onOpenBook }) => {
  const open = useBookImportStore(state => state.open);
  const openImport = useBookImportStore(state => state.openImport);
  const closeImport = useBookImportStore(state => state.closeImport);
  const mounted = useEverOpened(open);

  useEffect(
    () =>
      subscribeAppCommands(command => {
        if (command.type === 'open-book-import') openImport();
      }),
    [openImport]
  );

  if (!mounted) return null;

  return (
    <Suspense fallback={null}>
      <BookImportSession
        open={open}
        onOpenChange={next => (next ? openImport() : closeImport())}
        onOpenBook={onOpenBook}
      />
    </Suspense>
  );
};
