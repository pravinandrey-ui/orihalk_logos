import React, { useEffect, useMemo, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Button } from '../ui/button';
import { ModalShell } from '../ui/modal-shell';
import { Minimize2, Sparkles } from 'lucide-react';
import {
  collectCompactionTargets,
  compactEntities,
  type CompactionSummary,
} from '../../utils/bibleCompaction';
import { showActionToast, showError } from '../../utils/toast';
import { errorMessage } from '../../utils/jsonValue';
import { emitAppCommand } from '../../utils/commandBus';
import { SegmentedControl } from '../ui/segmented-control';
import { launchMetaChannel } from '../../utils/launchChannel';
import { BibleCompactionChat } from './BibleCompactionChat';
import {
  latestTaskOf,
  useBackgroundTasksStore,
} from '../../stores/useBackgroundTasksStore';
import {
  clearTaskStop,
  isTaskStopRequested,
  progressLabel,
  requestTaskStop,
} from '../../utils/backgroundTasks';

interface BibleCompactionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Подтверждение и прогресс ИИ-сжатия описаний Библии.
 *
 * Вынесено из `BookBible` по шву: шапка Библии отвечает за вход в операцию, а
 * сам прогон (сводка, прогресс, результат) живёт здесь и читает книгу из стора
 * внутри — тот же путь записи, что был в шапке. Ничего не удаляется: неудачная
 * сущность остаётся без изменений.
 *
 * **Фоновая операция.** Прогон — это задача в
 * `stores/useBackgroundTasksStore.ts`, а не `useState`: закрытие модалки работу
 * не останавливает и результат не теряет. Повторное открытие показывает
 * реальное состояние — «Уже идёт: 4 из 12», прошлую сводку и «Остановить».
 * Записи адресованы `bookId`: сменив книгу, автор не получит результат сжатия
 * чужой Библии в своей.
 */
export const BibleCompactionDialog: React.FC<BibleCompactionDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const currentBook = useBookStore(state => state.currentBook);
  const tasks = useBackgroundTasksStore(state => state.tasks);
  const startTask = useBackgroundTasksStore(state => state.start);
  const progressTask = useBackgroundTasksStore(state => state.progress);
  const finishTask = useBackgroundTasksStore(state => state.finish);
  const failTask = useBackgroundTasksStore(state => state.fail);
  /**
   * Канал операции — решение автора на этот заход: «Внешний чат» не тратит
   * ключ, а пошагово ведёт по сущностям. Начальное значение берётся у шва
   * (`launchMetaChannel`: сессия → прогон → настройка), но сегмент его не
   * переписывает.
   */
  const [channel, setChannel] = useState<'api' | 'external'>(() =>
    launchMetaChannel(currentBook, 'bibleCompactor')
  );
  const [isChatOpen, setIsChatOpen] = useState(false);

  const bookId = currentBook?.id ?? null;
  const task = useMemo(() => latestTaskOf(tasks, 'bible-compaction', bookId), [tasks, bookId]);
  const isCompacting = task?.status === 'running';
  const progress = task?.progress ?? null;
  const summary = (task?.payload as CompactionSummary | null) ?? null;

  // Канал берётся у шва при открытии: это подсказка, а не запись настройки.
  useEffect(() => {
    if (!open) return;
    setIsChatOpen(false);
    const book = useBookStore.getState().currentBook;
    if (book) setChannel(launchMetaChannel(book, 'bibleCompactor'));
  }, [open]);

  if (!currentBook) return null;

  const { characters, locations, items, plotLines } = currentBook.entities;
  const totalEntityCount = characters.length + locations.length + items.length + plotLines.length;
  const compactableCount = collectCompactionTargets(currentBook.entities).length;

  const runCompaction = async () => {
    const book = useBookStore.getState().currentBook;
    if (!book || isCompacting) return;
    const id = startTask({
      kind: 'bible-compaction',
      title: 'Сжатие описаний',
      bookId: book.id,
      progress: { done: 0, total: compactableCount, label: 'описаний' },
    });
    clearTaskStop(id);
    try {
      // Мутаторы адресованы книге: фон не должен зависеть от `currentBook`.
      const result = await compactEntities(
        book,
        {
          updateCharacter: entity => useBookStore.getState().updateCharacterFor(book.id, entity),
          updateLocation: entity => useBookStore.getState().updateLocationFor(book.id, entity),
          updateItem: entity => useBookStore.getState().updateItemFor(book.id, entity),
          updatePlotLine: entity => useBookStore.getState().updatePlotLineFor(book.id, entity),
        },
        next =>
          progressTask(id, {
            done: next.done,
            total: next.total,
            label: next.entityName || 'описаний',
          }),
        { shouldStop: () => isTaskStopRequested(id) }
      );
      // Честный итог: в режиме отладки книга не менялась, и «сжато N» без
      // второй половины читалось бы как ложь.
      const queuedTail = result.queued > 0 ? `, в очереди ${result.queued}` : '';
      const line = `${result.stopped ? 'остановлено, ' : ''}сжато ${result.compacted} из ${result.total}${queuedTail}`;
      finishTask(id, { summary: line, payload: result });
      if (result.queued > 0) {
        showActionToast(`Сжатие описаний: ${line}`, {
          actionLabel: 'Открыть пробы',
          onAction: () => emitAppCommand({ type: 'open-debug-probes' }),
        });
      } else if (result.compacted > 0 || result.stopped) {
        showActionToast(`Сжатие описаний: ${line}`, {
          actionLabel: 'Открыть',
          onAction: () => emitAppCommand({ type: 'open-bible' }),
        });
      } else {
        showError('Не удалось сжать описания: проверьте ответ модели.');
      }
    } catch (e: unknown) {
      failTask(id, errorMessage(e, 'Ошибка сжатия описаний'));
      showError(errorMessage(e, 'Ошибка сжатия описаний'));
    } finally {
      clearTaskStop(id);
    }
  };

  return (
    <>
      <ModalShell
        open={open}
        onOpenChange={onOpenChange}
        size="md"
        icon={<Minimize2 className="h-5 w-5" />}
        iconTone="success"
        title="Сжать описания (ИИ)"
        description="Короткая сводка + инварианты + свёрнутый лор"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="rounded-xl"
              data-testid="bible-compaction-close"
            >
              {/* Закрытие — «свернуть»: прогон продолжается, поэтому подпись честная. */}
              {isCompacting ? 'Свернуть' : 'Закрыть'}
            </Button>
            {isCompacting && task ? (
              <Button
                variant="outline"
                data-testid="bible-compaction-stop"
                onClick={() => requestTaskStop(task.id)}
                className="rounded-xl"
              >
                Остановить
              </Button>
            ) : channel === 'external' ? (
              <Button
                onClick={() => setIsChatOpen(true)}
                disabled={compactableCount === 0}
                className="gap-2 rounded-xl bg-success text-success-foreground hover:bg-success/90"
              >
                <Minimize2 className="h-4 w-4" />
                {`Начать в чате (${compactableCount})`}
              </Button>
            ) : (
              <Button
                onClick={runCompaction}
                disabled={compactableCount === 0}
                className="gap-2 rounded-xl bg-success text-success-foreground hover:bg-success/90"
              >
                <Minimize2 className="h-4 w-4" />
                {`Сжать (${compactableCount})`}
              </Button>
            )}
          </>
        }
      >
        <div className="my-2 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
              Канал сжатия
            </span>
            <SegmentedControl
              value={channel}
              onChange={setChannel}
              ariaLabel="Канал сжатия описаний"
              size="sm"
              testId="bible-compaction-channel"
              options={[
                { id: 'api', label: 'API' },
                { id: 'external', label: 'Внешний чат' },
              ]}
            />
          </div>

          <p className="text-xs leading-relaxed text-zinc-600 dark:text-muted-foreground">
            Сжимается только проза: длинный лор сворачивается до ключевых событий, а короткая
            сводка и проверяемые инварианты остаются. Статусы, владельцы и локации не
            переписываются — Контролёр непрерывности продолжит ловить противоречия.
          </p>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/40">
              <div className="text-2xs uppercase tracking-wide text-muted-foreground">
                Всего сущностей
              </div>
              <div className="text-lg font-bold text-zinc-800 dark:text-zinc-100">
                {totalEntityCount}
              </div>
            </div>
            <div className="rounded-xl border border-success/25 bg-success/10 p-3 dark:border-success/30 dark:bg-success/15">
              <div className="text-2xs uppercase tracking-wide text-success dark:text-success">
                С большим лором
              </div>
              <div className="text-lg font-bold text-success dark:text-success">
                {compactableCount}
              </div>
            </div>
          </div>

          <p className="text-2xs leading-snug text-muted-foreground">
            {channel === 'external'
              ? 'Каждая сущность — отдельный промпт в чате: ответ вставляется вручную, «Применить и следующая» ведёт дальше. Ничего не удаляется: пропущенная сущность остаётся без изменений.'
              : 'Каждая сущность — отдельный вызов ИИ, поэтому операция может занять время. Модалку можно закрыть: работа продолжится, а результат появится в Библии.'}
          </p>

          {isCompacting && (
            <div className="space-y-1.5" data-testid="bible-compaction-progress">
              <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
                {/* Повторное открытие показывает реальное состояние, а не пустой старт. */}
                <span className="min-w-0 truncate">
                  Уже идёт: {progress ? progressLabel(progress) : 'подготовка…'}
                </span>
                <span className="shrink-0 font-mono font-semibold text-success dark:text-success">
                  {progress ? `${progress.done}/${progress.total}` : '0/0'}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700">
                <div
                  className="h-full rounded-full bg-success transition-all"
                  style={{
                    width: `${
                      progress && progress.total > 0
                        ? Math.round((progress.done / progress.total) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {summary && !isCompacting && (
            <div
              data-testid="bible-compaction-summary"
              className={`flex items-start gap-2 rounded-xl p-3 text-xs ${
                summary.compacted > 0
                  ? 'border border-success/25 bg-success/10 text-success dark:border-success/30 dark:bg-success/15 dark:text-success'
                  : 'border border-warning/25 bg-warning/10 text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning'
              }`}
            >
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Сжато: {summary.compacted} из {summary.total}
                {(summary.queued ?? 0) > 0 ? `, в очереди ${summary.queued}` : ''}
                {summary.failed > 0 ? ` (не удалось: ${summary.failed})` : ''}
                {summary.stopped ? '. Прогон остановлен.' : '.'}
                {(summary.queued ?? 0) > 0 && (
                  <>
                    {' '}
                    <button
                      type="button"
                      onClick={() => emitAppCommand({ type: 'open-debug-probes' })}
                      className="font-semibold underline underline-offset-2"
                    >
                      Открыть пробы
                    </button>
                  </>
                )}
              </span>
            </div>
          )}
        </div>
      </ModalShell>

      {/* Чат-проход живёт поверх подтверждения: закрыли проход — вернулись к сводке. */}
      <BibleCompactionChat open={isChatOpen} onClose={() => setIsChatOpen(false)} />
    </>
  );
};
