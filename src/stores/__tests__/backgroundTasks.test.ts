import { beforeEach, describe, expect, it } from 'vitest';
import { useBackgroundTasksStore, runningTasks, latestTaskOf } from '../useBackgroundTasksStore';

/**
 * Реестр фоновых задач: жизненный цикл и адресация.
 *
 * Задача — витрина операции, а не сама операция, поэтому проверяется ровно то,
 * на чём держится интерфейс: прогресс идёт только у идущей задачи, две задачи
 * одной книги не перетирают друг друга, а завершённая задача остаётся доступной
 * для «Открыть».
 */

beforeEach(() => {
  useBackgroundTasksStore.setState({ tasks: [] });
});

describe('реестр фоновых задач', () => {
  it('проходит путь старт → прогресс → готово', () => {
    const id = useBackgroundTasksStore
      .getState()
      .start({ kind: 'bible-compaction', title: 'Сжатие описаний', bookId: 'b1' });

    expect(runningTasks(useBackgroundTasksStore.getState().tasks)).toHaveLength(1);

    useBackgroundTasksStore.getState().progress(id, { done: 4, total: 12, label: 'описаний' });
    const running = latestTaskOf(useBackgroundTasksStore.getState().tasks, 'bible-compaction', 'b1');
    expect(running?.progress).toEqual({ done: 4, total: 12, label: 'описаний' });

    useBackgroundTasksStore.getState().finish(id, { summary: 'сжато 12 из 12' });
    const done = latestTaskOf(useBackgroundTasksStore.getState().tasks, 'bible-compaction', 'b1');
    expect(done?.status).toBe('done');
    expect(done?.summary).toBe('сжато 12 из 12');
    expect(runningTasks(useBackgroundTasksStore.getState().tasks)).toHaveLength(0);
  });

  it('две задачи одной книги не перетирают друг друга', () => {
    const store = useBackgroundTasksStore.getState();
    const first = store.start({ kind: 'bible-compaction', title: 'Сжатие', bookId: 'b1' });
    const second = store.start({ kind: 'prompt-adapter', title: 'Адаптер', bookId: 'b1' });

    expect(first).not.toBe(second);
    expect(runningTasks(useBackgroundTasksStore.getState().tasks)).toHaveLength(2);
    expect(latestTaskOf(useBackgroundTasksStore.getState().tasks, 'prompt-adapter', 'b1')?.id).toBe(
      second
    );
  });

  it('прогресс и завершение чужой задачи не задевают соседнюю', () => {
    const store = useBackgroundTasksStore.getState();
    const first = store.start({ kind: 'bible-compaction', title: 'Сжатие', bookId: 'b1' });
    const second = store.start({ kind: 'prompt-adapter', title: 'Адаптер', bookId: 'b2' });

    useBackgroundTasksStore.getState().finish(first, { summary: 'готово' });

    const tasks = useBackgroundTasksStore.getState().tasks;
    expect(tasks.find(task => task.id === first)?.status).toBe('done');
    expect(tasks.find(task => task.id === second)?.status).toBe('running');
  });

  it('ошибка закрывает задачу и не оставляет «идёт»', () => {
    const id = useBackgroundTasksStore
      .getState()
      .start({ kind: 'prompt-adapter', title: 'Адаптер', bookId: 'b1' });
    useBackgroundTasksStore.getState().fail(id, 'нет ключа');

    const task = latestTaskOf(useBackgroundTasksStore.getState().tasks, 'prompt-adapter', 'b1');
    expect(task?.status).toBe('failed');
    expect(task?.error).toBe('нет ключа');
    expect(runningTasks(useBackgroundTasksStore.getState().tasks)).toHaveLength(0);
  });

  it('прогресс завершённой задачи не откатывает её в работу', () => {
    const id = useBackgroundTasksStore
      .getState()
      .start({ kind: 'bible-compaction', title: 'Сжатие', bookId: 'b1' });
    useBackgroundTasksStore.getState().finish(id, { summary: 'готово' });
    useBackgroundTasksStore.getState().progress(id, { done: 1, total: 5 });

    const task = useBackgroundTasksStore.getState().tasks[0];
    expect(task.status).toBe('done');
    expect(task.progress).toBeNull();
  });
});
