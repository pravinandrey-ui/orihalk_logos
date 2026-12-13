import React, { useEffect, useState } from 'react';
import type { Book } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { readBookById } from '../../utils/storage';
import { subscribeAppCommands } from '../../utils/commandBus';
import { useBookImportStore } from '../../stores/useBookImportStore';
import { ContinueBookDialog } from './ContinueBookDialog';

/**
 * Хост диалога «Дописать книгу»: один экземпляр на приложение.
 *
 * Нужен шагу «Готово» импорта и любым будущим входам, которые не находятся в
 * списке проектов. Книгу читает по id: карточка в списке держит только метаданные,
 * а диалогу нужны главы и открытые линии.
 */
export const ContinueBookHost: React.FC<{ onBookSelected?: () => void }> = ({
  onBookSelected,
}) => {
  const [book, setBook] = useState<Book | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(
    () =>
      subscribeAppCommands(command => {
        if (command.type === 'open-continue-book') {
          void readBookById(command.bookId).then(full => {
            if (!full) return;
            setBook(full);
            setOpen(true);
          });
        }
      }),
    []
  );

  return (
    <ContinueBookDialog
      open={open}
      onOpenChange={setOpen}
      book={book}
      onStarted={(id, firstChapterId) => {
        setOpen(false);
        // Если диалог открыт с шага «Готово», мастер импорта закрываем только
        // теперь: отмена возвращает автора к провенансу импорта.
        useBookImportStore.getState().closeImport();
        void useBookStore
          .getState()
          .selectBook(id)
          .then(() => {
            useBookStore.getState().setActiveChapter(firstChapterId);
            onBookSelected?.();
          });
      }}
    />
  );
};
