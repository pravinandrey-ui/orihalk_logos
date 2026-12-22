import React, { useEffect, useRef, useState } from 'react';
import type { Book } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { MAX_CONTINUATION_CHAPTERS } from '../../stores/bookContinuation';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { showSuccess } from '../../utils/toast';
import { BRANCH } from '../icons/semantics';

/**
 * «Дописать книгу»: продолжение **в той же книге**.
 *
 * Отличается от «Продолжения цикла» (`ContinuationDialog`): там новая книга из
 * саммари завершённого произведения, здесь — новые главы уже начатой рукописи
 * (в том числе только что импортированной). Уже написанный текст не меняется.
 */
export const ContinueBookDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: Book | null;
  /** Книга дополнена: открыть её на первой новой главе. */
  onStarted: (bookId: string, firstChapterId: string) => void;
}> = ({ open, onOpenChange, book, onStarted }) => {
  const startBookContinuation = useBookStore(state => state.startBookContinuation);
  const [chapterCount, setChapterCount] = useState('3');
  const [direction, setDirection] = useState('');
  const [error, setError] = useState<string | null>(null);

  const bookId = book?.id;
  // Направление читается в момент открытия: сохранение книги не должно
  // сбрасывать уже введённое автором значение.
  const continuationDirectionRef = useRef(book?.continuationDirection ?? '');
  continuationDirectionRef.current = book?.continuationDirection ?? '';
  useEffect(() => {
    if (!open || !bookId) return;
    setChapterCount('3');
    setDirection(continuationDirectionRef.current);
    setError(null);
    // Зависимость — id, а не объект книги: иначе каждое сохранение книги
    // сбрасывало бы уже введённое направление.
  }, [open, bookId]);

  const openLineNames = book
    ? book.entities.plotLines
        .filter(line => line.status !== 'resolved' && line.status !== 'abandoned')
        .map(line => line.name)
    : [];
  const openLines = openLineNames.length;

  const handleSubmit = () => {
    if (!book) return;
    const count = Number(chapterCount);
    if (!Number.isFinite(count) || count < 1 || count > MAX_CONTINUATION_CHAPTERS) {
      setError(`Добавьте от 1 до ${MAX_CONTINUATION_CHAPTERS} глав.`);
      return;
    }
    const firstChapterId = startBookContinuation({
      bookId: book.id,
      chapterCount: count,
      direction,
    });
    if (!firstChapterId) {
      setError('Не удалось добавить главы: откройте книгу с текстом и повторите.');
      return;
    }
    showSuccess(
      `Добавлено глав: ${count}. Начните с плана первой новой главы — канон уже под рукой.`
    );
    onOpenChange(false);
    onStarted(book.id, firstChapterId);
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      title="Дописать книгу"
      description="Продолжение в этой же книге: новые главы встают после последней, написанное не меняется."
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
            Отмена
          </Button>
          <Button onClick={handleSubmit} className="gap-1.5 rounded-xl px-5 text-xs">
            <BRANCH className="h-3.5 w-3.5" /> Добавить главы
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {book && (
          <div className="rounded-2xl bg-zinc-50 px-3.5 py-3 text-2xs leading-relaxed text-muted-foreground dark:bg-zinc-900/60">
            <span className="font-semibold text-zinc-800 dark:text-zinc-200">{book.title}</span>
            {' · '}
            глав: {book.chapters.length}
            {' · '}
            открытых линий: {openLines}
            {openLineNames.length > 0 ? (
              <span className="mt-1 block" data-testid="continue-book-open-lines">
                Открытые линии: {openLineNames.slice(0, 3).join('; ')}
                {openLineNames.length > 3 ? ` и ещё ${openLineNames.length - 3}` : ''}.
              </span>
            ) : (
              <span className="mt-1 block text-warning">
                Открытых линий нет: продолжение будет опираться только на саммари и
                стиль. Если импорт шёл без анализа ИИ, сначала прогоните анализ — иначе
                канон останется пустым.
              </span>
            )}
            <span className="mt-1 block">
              План и текст новых глав строятся по Библии и последним главам. Чем точнее
              направление, тем меньше риск, что продолжение начнёт историю заново.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[160px_minmax(0,1fr)]">
          <div className="space-y-1">
            <Label className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
              Сколько глав добавить
            </Label>
            <Input
              type="number"
              min={1}
              max={MAX_CONTINUATION_CHAPTERS}
              value={chapterCount}
              onChange={event => setChapterCount(event.target.value)}
              aria-label="Сколько глав добавить"
              data-testid="continue-book-count"
              className="h-9 rounded-xl text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
              Направление продолжения (необязательно)
            </Label>
            <Textarea
              value={direction}
              onChange={event => setDirection(event.target.value)}
              rows={4}
              maxLength={800}
              placeholder="Например: вернуть линию маяка, но ответить на вопрос, кто ведёт смотрителя; не вводить новых главных героев."
              aria-label="Направление продолжения"
              data-testid="continue-book-direction"
              className="rounded-xl text-xs"
            />
            <span className="block text-right text-2xs text-muted-foreground">
              {direction.length} / 800
            </span>
          </div>
        </div>

        {error && (
          <p className="rounded-xl border border-danger/25 bg-danger/10 px-3 py-2 text-xs text-danger dark:border-danger/30 dark:bg-danger/15">
            {error}
          </p>
        )}
      </div>
    </ModalShell>
  );
};
