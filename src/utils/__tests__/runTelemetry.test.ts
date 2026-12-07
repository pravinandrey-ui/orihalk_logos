import { describe, it, expect, beforeEach } from 'vitest';
import { useBookStore } from '../../stores/useBookStore';
import { getBookById } from '../storage';
import { stubWebStorage } from '../../test/helpers/storage';
import {
  markStageCompleted,
  recordAgentRun,
  recordStageCompletion,
  recordStageRunMeta,
} from '../runTelemetry';
import type { PipelineStage } from '../../types/pipeline';
import type { StageRunMeta } from '../../types/analysis';

// Окружение (localStorage/sessionStorage + их сброс) — общий хелпер, см.
// `src/test/setup.ts` и `src/test/helpers/storage.ts`.
beforeEach(() => {
  stubWebStorage();
});

const meta: StageRunMeta = {
  provider: 'deepseek',
  model: 'deepseek-chat',
  promptOverride: false,
  promptVersion: 1,
};

function stage(kind: PipelineStage['kind'], agentId = 'critic'): PipelineStage {
  return { id: `${kind}-${agentId}`, agentId, kind, label: kind, icon: 'star', enabled: true };
}

function openChapter(): { bookId: string; chapterId: string } {
  const book = useBookStore.getState().createNewBook('Телеметрия', 'Фэнтези', 'Идея книги');
  return { bookId: book.id, chapterId: book.chapters[0].id };
}

/** Отметка измеряется временем: две записи в одну миллисекунду неразличимы. */
const tick = (ms = 8) => new Promise(resolve => setTimeout(resolve, ms));

describe('runTelemetry: один шов «этап отработал»', () => {
  it('этап анализа пишет и провенанс прогона, и отметку шага', () => {
    const { bookId, chapterId } = openChapter();

    recordStageCompletion(chapterId, stage('analysis'), meta);

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.pendingRun?.stages.map(item => item.agentId)).toEqual(['critic']);
    expect(chapter.stageMarks?.analysis?.critic).toBeTypeOf('number');
    // Статус шага — часть документа: он переживает перезагрузку, а не живёт в памяти.
    expect(getBookById(bookId)?.chapters[0].stageMarks?.analysis?.critic).toBeTypeOf('number');
  });

  it('этап плана пишет только прогон: отметки у него нет по определению', () => {
    const { chapterId } = openChapter();

    recordStageCompletion(chapterId, stage('plan', 'outliner'), meta);

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.pendingRun?.stages.map(item => item.agentId)).toEqual(['outliner']);
    expect(chapter.stageMarks).toBeUndefined();
  });

  it('ручная отметка ставится без прогона: у внешнего ответа нет `stageRuns`', () => {
    const { chapterId } = openChapter();

    markStageCompleted(chapterId, 'revision', 'reviser');

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.stageMarks?.revision?.reviser).toBeTypeOf('number');
    expect(chapter.pendingRun).toBeUndefined();
    expect(chapter.run).toBeUndefined();
  });

  it('повторная отметка обновляет время, а не копит дубли', async () => {
    const { chapterId } = openChapter();

    markStageCompleted(chapterId, 'analysis', 'critic');
    const first = useBookStore.getState().currentBook!.chapters[0].stageMarks?.analysis?.critic;

    await tick();
    markStageCompleted(chapterId, 'analysis', 'critic');

    const marks = useBookStore.getState().currentBook!.chapters[0].stageMarks?.analysis;
    expect(Object.keys(marks ?? {})).toEqual(['critic']);
    expect(marks!.critic).toBeGreaterThan(first!);
  });

  /**
   * Отложенное применение (предложение редактуры): провенанс пишется не в момент
   * ответа модели, поэтому база `pendingRun` берётся из версии текста **на
   * старте**, иначе прогон по старому тексту выдал бы себя за прогон по новому.
   */
  it('прогон по версии, изменившейся до применения, не становится `run`', async () => {
    const { chapterId } = openChapter();
    useBookStore.getState().updateChapterContent(chapterId, 'Исходный текст.');
    const startVersion = useBookStore.getState().currentBook!.chapters[0].contentUpdatedAt;

    // Автор правит текст, пока предложение висит в диалоге.
    await tick();
    useBookStore.getState().updateChapterContent(chapterId, 'Правка автора до принятия.');

    recordAgentRun(chapterId, 'editor', 'revision', { textUpdatedAt: startVersion });
    useBookStore.getState().updateChapterContent(chapterId, 'Принятая редактура.');

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.content).toBe('Принятая редактура.');
    // Расхождение версий — не ошибка: это ручная правка, и она видна в «Ограничениях».
    expect(chapter.run).toBeUndefined();
    expect(chapter.pendingRun).toBeUndefined();
  });

  it('прогон по текущей версии промоутится в `run` при применении', () => {
    const { chapterId } = openChapter();
    useBookStore.getState().updateChapterContent(chapterId, 'Исходный текст.');
    const version = useBookStore.getState().currentBook!.chapters[0].contentUpdatedAt;

    recordAgentRun(chapterId, 'editor', 'revision', { textUpdatedAt: version });
    useBookStore.getState().updateChapterContent(chapterId, 'Принятая редактура.');

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.run?.stages.map(item => item.agentId)).toEqual(['editor']);
    expect(chapter.run?.textUpdatedAt).toBe(chapter.contentUpdatedAt);
  });

  it('провенанс плана пишется и без отметки шага', () => {
    const { chapterId } = openChapter();

    recordStageRunMeta(chapterId, stage('world', 'entityExtractor'), meta, 'external');

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.pendingRun?.stages[0].channel).toBe('external');
    expect(chapter.stageMarks).toBeUndefined();
  });
});
