import React, { useMemo, useState } from 'react';
import { ADD, CLOCK, COLLAPSE, EXPAND, REMOVE } from '../icons/semantics';
import type { Book } from '../../types/book';
import type { TimelineEvent } from '../../types/timeline';
import { bookTimeline } from '../../types/timeline';
import { useBookStore } from '../../stores/useBookStore';
import { generateId } from '../../utils/ids';
import { emitAppCommand } from '../../utils/commandBus';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';

/**
 * Вкладка «Хронология» Библии мира: события в порядке, который задал автор.
 * Это не сюжетные линии (они про обещания и оплату), а временной костяк мира;
 * событие можно привязать к главе и перейти к ней.
 */
export const TimelineTab: React.FC<{ book: Book }> = ({ book }) => {
  const setBookTimeline = useBookStore(state => state.setBookTimeline);
  const events = useMemo(() => bookTimeline(book), [book]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [when, setWhen] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setEditingId(null);
    setWhen('');
    setTitle('');
    setDescription('');
    setChapterId('');
    setSaving(false);
  };

  const startEdit = (event: TimelineEvent) => {
    setEditingId(event.id);
    setWhen(event.when);
    setTitle(event.title);
    setDescription(event.description ?? '');
    setChapterId(event.chapterId ?? '');
    setSaving(true);
  };

  const save = () => {
    if (!title.trim()) return;
    const next: TimelineEvent = {
      id: editingId ?? generateId(),
      when: when.trim(),
      title: title.trim(),
      ...(description.trim() ? { description: description.trim() } : {}),
      ...(chapterId ? { chapterId } : {}),
    };
    const updated = editingId
      ? events.map(event => (event.id === editingId ? next : event))
      : [...events, next];
    setBookTimeline(updated);
    reset();
  };

  const remove = (id: string) => {
    setBookTimeline(events.filter(event => event.id !== id));
    if (editingId === id) reset();
  };

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= events.length) return;
    const copy = [...events];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    setBookTimeline(copy);
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,420px)]" data-testid="timeline-tab">
      <div className="space-y-3">
        {events.length === 0 ? (
          <div className="rounded-2xl border border-zinc-200/80 bg-card p-6 text-center text-xs text-muted-foreground dark:border-zinc-800">
            Событий пока нет. Добавьте первое — например, «Начало войны» или «Герой приезжает в город».
          </div>
        ) : (
          <ol className="space-y-2">
            {events.map((event, index) => {
              const linkedChapter = event.chapterId
                ? book.chapters.find(chapter => chapter.id === event.chapterId)
                : undefined;
              return (
                <li
                  key={event.id}
                  data-testid={`timeline-event-${event.id}`}
                  className="rounded-2xl border border-zinc-200/80 bg-card p-3.5 shadow-sm dark:border-zinc-800"
                >
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-2xs font-bold text-primary">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <span className="text-xs font-semibold text-foreground">{event.title}</span>
                        {event.when && (
                          <span className="inline-flex items-center gap-1 text-2xs text-muted-foreground">
                            <CLOCK className="h-3 w-3" /> {event.when}
                          </span>
                        )}
                      </div>
                      {event.description && (
                        <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">
                          {event.description}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {linkedChapter && (
                          <button
                            type="button"
                            onClick={() =>
                              emitAppCommand({ type: 'switch-chapter', chapterId: linkedChapter.id })
                            }
                            className="rounded-lg border border-zinc-200 px-2 py-0.5 text-2xs font-semibold text-primary hover:border-primary/40 dark:border-zinc-800"
                          >
                            Глава {linkedChapter.number}. {linkedChapter.title}
                          </button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => startEdit(event)}
                          className="h-7 rounded-lg px-2 text-2xs"
                        >
                          Изменить
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => move(index, -1)}
                          disabled={index === 0}
                          className="h-7 rounded-lg px-2 text-2xs"
                          aria-label="Поднять событие выше"
                        >
                          <EXPAND className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => move(index, 1)}
                          disabled={index === events.length - 1}
                          className="h-7 rounded-lg px-2 text-2xs"
                          aria-label="Опустить событие ниже"
                        >
                          <COLLAPSE className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => remove(event.id)}
                          className="h-7 rounded-lg px-2 text-2xs text-danger hover:text-danger"
                          aria-label="Удалить событие"
                        >
                          <REMOVE className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <div className="h-fit rounded-2xl border border-zinc-200/80 bg-card p-4 shadow-sm lg:sticky lg:top-4 dark:border-zinc-800">
        <h3 className="text-sm font-bold text-foreground">
          {editingId ? 'Изменить событие' : 'Новое событие'}
        </h3>
        <div className="mt-3 space-y-3">
          <div className="space-y-1">
            <label htmlFor="timeline-title" className="text-2xs font-semibold text-muted-foreground">
              Что произошло *
            </label>
            <Input
              id="timeline-title"
              value={title}
              onChange={event => setTitle(event.target.value)}
              placeholder="Герой приезжает в город"
              className="rounded-xl text-xs"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="timeline-when" className="text-2xs font-semibold text-muted-foreground">
              Когда
            </label>
            <Input
              id="timeline-when"
              value={when}
              onChange={event => setWhen(event.target.value)}
              placeholder="12 марта 1927 или «через два дня после пожара»"
              className="rounded-xl text-xs"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="timeline-description" className="text-2xs font-semibold text-muted-foreground">
              Подробности
            </label>
            <Textarea
              id="timeline-description"
              value={description}
              onChange={event => setDescription(event.target.value)}
              rows={3}
              className="rounded-xl text-xs"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="timeline-chapter" className="text-2xs font-semibold text-muted-foreground">
              Глава, где это происходит
            </label>
            <select
              id="timeline-chapter"
              value={chapterId}
              onChange={event => setChapterId(event.target.value)}
              className="w-full rounded-xl border border-border bg-background px-2.5 py-2 text-xs"
            >
              <option value="">не привязано</option>
              {book.chapters.map(chapter => (
                <option key={chapter.id} value={chapter.id}>
                  Глава {chapter.number}. {chapter.title}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={save} disabled={!title.trim()} className="gap-1.5 rounded-xl text-xs">
              <ADD className="h-3.5 w-3.5" /> {editingId ? 'Сохранить' : 'Добавить событие'}
            </Button>
            {editingId && (
              <Button type="button" variant="ghost" onClick={reset} className="rounded-xl text-xs">
                Отмена
              </Button>
            )}
          </div>
          {saving && <span className="text-2xs text-muted-foreground">Редактирование события</span>}
        </div>
      </div>
    </div>
  );
};
