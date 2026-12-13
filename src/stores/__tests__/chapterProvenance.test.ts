import { describe, it, expect, beforeEach } from 'vitest';
import { useBookStore } from '../useBookStore';
import { getBookById } from '../../utils/storage';
import { stubWebStorage } from '../../test/helpers/storage';
import type { ChapterStageRun } from '../../types/analysis';

// Окружение (localStorage/sessionStorage + их сброс) — общий хелпер, см.
// `src/test/setup.ts` и `src/test/helpers/storage.ts`.
beforeEach(() => {
  stubWebStorage();
});

function stageRun(agentId: string, kind: ChapterStageRun['kind'] = 'prose'): ChapterStageRun {
  return {
    agentId,
    kind,
    channel: 'api',
    finishedAt: Date.now(),
    meta: { provider: 'deepseek', model: 'deepseek-chat', promptOverride: false, promptVersion: 1 },
  };
}

function openChapter(): { bookId: string; chapterId: string } {
  const book = useBookStore.getState().createNewBook('Провенанс', 'Фэнтези', 'Идея книги');
  return { bookId: book.id, chapterId: book.chapters[0].id };
}

/** Обе записи в тесте не должны попасть в одну миллисекунду: версия текста — время. */
const tick = (ms = 8) => new Promise(resolve => setTimeout(resolve, ms));

describe('useBookStore: провенанс прогона', () => {
  it('первый этап фиксирует версию текста, следующие дописываются в ту же запись', () => {
    const { chapterId } = openChapter();

    useBookStore.getState().recordStageRun(chapterId, stageRun('outliner', 'plan'));
    useBookStore.getState().recordStageRun(chapterId, stageRun('writer', 'prose'));

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.pendingRun?.stages.map(stage => stage.agentId)).toEqual(['outliner', 'writer']);
    // Прогон ещё не породил текст — `run` не появляется раньше записи текста.
    expect(chapter.run).toBeUndefined();
  });

  it('запись текста промоутит pendingRun в run и связывает его с новой версией', () => {
    const { bookId, chapterId } = openChapter();

    useBookStore.getState().recordStageRun(chapterId, stageRun('writer'));
    useBookStore.getState().updateChapterContent(chapterId, 'Текст, написанный прогоном.');

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.pendingRun).toBeUndefined();
    expect(chapter.run?.stages).toHaveLength(1);
    expect(chapter.run?.textUpdatedAt).toBe(chapter.contentUpdatedAt);
    // Провенанс — часть документа: он переживает перезагрузку, а не живёт в памяти.
    expect(getBookById(bookId)?.chapters[0].run?.stages[0].agentId).toBe('writer');
  });

  /**
   * Отложенное применение (предложение редактуры): база `pendingRun` — версия
   * текста на старте прогона, а не текущая на момент записи.
   */
  it('прогон, стартовавший до ручной правки, не приписывается новому тексту', async () => {
    const { chapterId } = openChapter();
    useBookStore.getState().updateChapterContent(chapterId, 'Исходный текст.');
    const startVersion = useBookStore.getState().currentBook!.chapters[0].contentUpdatedAt;

    await tick();
    useBookStore.getState().updateChapterContent(chapterId, 'Правка автора до применения.');

    useBookStore
      .getState()
      .recordStageRun(chapterId, stageRun('editor', 'revision'), { textUpdatedAt: startVersion });
    useBookStore.getState().updateChapterContent(chapterId, 'Текст из предложения.');

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.content).toBe('Текст из предложения.');
    // Версии разошлись — `run` не появляется, `pendingRun` брошен.
    expect(chapter.run).toBeUndefined();
    expect(chapter.pendingRun).toBeUndefined();
  });

  it('версия старта совпала с текущей — `pendingRun` промоутится в `run`', () => {
    const { chapterId } = openChapter();
    useBookStore.getState().updateChapterContent(chapterId, 'Исходный текст.');
    const startVersion = useBookStore.getState().currentBook!.chapters[0].contentUpdatedAt;

    useBookStore
      .getState()
      .recordStageRun(chapterId, stageRun('editor', 'revision'), { textUpdatedAt: startVersion });
    useBookStore.getState().updateChapterContent(chapterId, 'Текст из предложения.');

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.run?.stages.map(stage => stage.agentId)).toEqual(['editor']);
  });

  it('ручная правка после прогона не приписывается прогону', async () => {
    const { chapterId } = openChapter();

    useBookStore.getState().recordStageRun(chapterId, stageRun('writer'));
    useBookStore.getState().updateChapterContent(chapterId, 'Текст, написанный прогоном.');
    const produced = useBookStore.getState().currentBook!.chapters[0].run?.textUpdatedAt;

    await tick();
    useBookStore.getState().updateChapterContent(chapterId, 'Правка вручную.');

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    // `run` остался на версии прогона — в «Ограничениях» это видно как ручная правка.
    expect(chapter.run?.textUpdatedAt).toBe(produced);
    expect(chapter.run?.textUpdatedAt).not.toBe(chapter.contentUpdatedAt);
    expect(chapter.content).toBe('Правка вручную.');
  });

  it('отметка этапа анализа пишется в книгу и переживает перезагрузку', () => {
    const { bookId, chapterId } = openChapter();

    useBookStore.getState().markStageDone(chapterId, 'analysis', 'critic');

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.stageMarks?.analysis?.critic).toBeTypeOf('number');
    // Статус — часть документа произведения, а не памяти рабочей зоны.
    expect(getBookById(bookId)?.chapters[0].stageMarks?.analysis?.critic).toBeTypeOf('number');
    // Ревизия живёт отдельной полкой: анализ её не закрывает.
    expect(chapter.stageMarks?.revision).toBeUndefined();
  });

  it('повторный прогон обновляет время отметки, а не копит дубли', async () => {
    const { chapterId } = openChapter();

    useBookStore.getState().markStageDone(chapterId, 'revision', 'reviser');
    const first = useBookStore.getState().currentBook!.chapters[0].stageMarks?.revision?.reviser;

    await tick();
    useBookStore.getState().markStageDone(chapterId, 'revision', 'reviser');

    const marks = useBookStore.getState().currentBook!.chapters[0].stageMarks?.revision;
    expect(Object.keys(marks ?? {})).toEqual(['reviser']);
    expect(marks!.reviser).toBeGreaterThan(first!);
  });

  it('новая оценка сдвигает предыдущую в previousAnalysis', () => {
    const { chapterId } = openChapter();
    const first = useBookStore.getState().currentBook!.chapters[0];

    useBookStore
      .getState()
      .setChapterAnalysis(chapterId, {
        composite: 40,
        pacing: 30,
        dialogue: 20,
        emotional: 10,
        at: Date.now(),
        agentId: 'critic',
      });
    expect(useBookStore.getState().currentBook!.chapters[0].previousAnalysis).toBeUndefined();

    useBookStore
      .getState()
      .setChapterAnalysis(chapterId, {
        composite: 80,
        pacing: 70,
        dialogue: 60,
        emotional: 50,
        at: Date.now(),
        agentId: 'critic',
      });

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.analysis?.composite).toBe(80);
    expect(chapter.previousAnalysis?.composite).toBe(40);
    expect(first.analysis).toBeUndefined();
  });
});
