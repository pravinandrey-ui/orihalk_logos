import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runRevisionStage, type RevisionStageDeps } from '../continuousRevisionStage';
import { useBookStore } from '../../stores/useBookStore';
import { runReviser, runCritic } from '../../agents/runner';
import { useRunStore } from '../../stores/useRunStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeStage } from '../../test/factories';
import type { CritiqueResult } from '../../types/agent';

vi.mock('../../agents/runner', async importOriginal => {
  const actual = await importOriginal<typeof import('../../agents/runner')>();
  return {
    ...actual,
    runReviser: vi.fn(async () => ({
      text: 'Отредактированный текст главы.',
      aborted: false,
      rawText: false,
      failed: false,
      truncated: false,
    })),
    runCritic: vi.fn(),
  };
});

const reviserStage = makeStage({
  id: 'revision',
  agentId: 'reviser',
  kind: 'revision',
  label: 'Ревизия',
});

beforeEach(() => {
  stubWebStorage();
  vi.mocked(runReviser).mockClear();
});

/** Книга с одной главой, у которой уже есть текст: ревизии есть что править. */
function openBookWithDraft(): { chapterId: string; bookId: string } {
  const book = useBookStore.getState().createNewBook('Ревизия', 'Фэнтези', 'Идея');
  const chapterId = book.chapters[0].id;
  useBookStore.getState().updateChapterContent(chapterId, 'Черновик главы.');
  return { chapterId, bookId: book.id };
}

/**
 * Ревизия в непрерывном прогоне.
 *
 * Главный инвариант: книга читается **в момент вызова**, а не берётся снимком на
 * старте прогона. Между началом главы и ревизией могут пройти минуты паузы
 * «замечания → ревизия», за которые автор правит план и Библию; снимок увёл бы
 * ревизора на устаревший канон.
 */
describe('runRevisionStage', () => {
  const deps = (
    chapterId: string,
    overrides: Partial<RevisionStageDeps> = {}
  ): RevisionStageDeps => ({
    readBook: () => useBookStore.getState().currentBook,
    chapter: useBookStore.getState().currentBook!.chapters.find(item => item.id === chapterId)!,
    chapterNumber: 1,
    analysisResults: [],
    append: () => {},
    setStep: () => {},
    stopRef: { current: false },
    hadContentAtStart: false,
    isExternalForRun: () => false,
    waitForManualStage: async () => false,
    runStageHere: async () => null,
    rerunWorldIfApplied: async () => {},
    skipRevisionWhenClean: false,
    setStatus: () => {},
    requestQualityGate: async () => false,
    ...overrides,
  });

  it('передаёт ревизору книгу в момент вызова, а не снимок старта', async () => {
    const { chapterId } = openBookWithDraft();
    const stageDeps = deps(chapterId);

    // Автор поправил план уже во время прогона: снимок в `deps.chapter` старый.
    useBookStore.getState().updateChapterPlan(chapterId, 'Свежий план после паузы');

    await runRevisionStage(reviserStage, stageDeps);

    expect(runReviser).toHaveBeenCalledTimes(1);
    const [book, chapterNumber] = vi.mocked(runReviser).mock.calls[0];
    expect(book.chapters[0].plan).toBe('Свежий план после паузы');
    // Номер главы — часть промпта (`[ТОЧКА ЗРЕНИЯ]`, `[ВЕТКА]`): он не должен
    // подменяться содержимым текста при изменении сигнатуры раннера.
    expect(chapterNumber).toBe(1);
    expect(useBookStore.getState().currentBook!.chapters[0].content).toBe(
      'Отредактированный текст главы.'
    );
  });

  /**
   * Пауза «замечания → ревизия» может длиться минуты, и автор за это время правит
   * текст. Снимок `chapter` (аргумент хука) в этот момент устарел: ревизор должен
   * получить ту версию, которая лежит в книге **сейчас**, иначе авторская правка
   * молча уедет в «до/после» и в дифф правок.
   */
  it('видит текст, поправленный после снимка аргументов', async () => {
    const { chapterId } = openBookWithDraft();
    const stageDeps = deps(chapterId);
    expect(stageDeps.chapter.content).toBe('Черновик главы.');

    useBookStore.getState().updateChapterContent(chapterId, 'Свежий текст после паузы.');

    await runRevisionStage(reviserStage, stageDeps);

    expect(runReviser).toHaveBeenCalledTimes(1);
    const [, , content] = vi.mocked(runReviser).mock.calls[0];
    expect(content).toBe('Свежий текст после паузы.');
    // Запись идёт поверх свежего текста: ревизор правил именно его.
    expect(useBookStore.getState().currentBook!.chapters[0].content).toBe(
      'Отредактированный текст главы.'
    );
  });

  it('внешний канал ставит паузу и не трогает API', async () => {
    const { chapterId } = openBookWithDraft();
    let paused = false;

    const outcome = await runRevisionStage(
      reviserStage,
      deps(chapterId, {
        isExternalForRun: () => true,
        waitForManualStage: async () => {
          paused = true;
          return false;
        },
      })
    );

    expect(paused).toBe(true);
    expect(outcome.stopped).toBe(false);
    expect(runReviser).not.toHaveBeenCalled();
  });

  /**
   * Отказ ревизии — это факт прогона, а не тишина.
   *
   * Вызов был и токены потрачены: шаг отмечается выполненным (иначе чипс приглашал
   * бы повторить расход), текст остаётся прежним, а в журнале прогона появляется
   * предупреждение с номером главы. «До/после» в провенанс главы не пишется:
   * диалог критика подписывает эту запись «Оценка по итоговому тексту», а итоговый
   * текст — прежний.
   */
  it('оценка «после» ниже: текст прежний, шаг отмечен, отказ в журнале', async () => {
    const { chapterId } = openBookWithDraft();
    useSettingsStore.getState().setQualityGate(true);

    const critique = (score: number): CritiqueResult => ({
      pacingScore: score,
      dialogueScore: score,
      emotionalImpactScore: score,
      analysisSummary: '',
      strengths: [],
      weaknesses: [],
      concreteSuggestions: [],
    });
    // «До» — оценка Критика из анализа этой главы, «после» — хуже на всю шкалу.
    vi.mocked(runCritic).mockResolvedValueOnce(critique(4));

    const outcome = await runRevisionStage(
      reviserStage,
      deps(chapterId, {
        analysisResults: [{ agentId: 'critic', text: JSON.stringify(critique(8)) }],
        requestQualityGate: async () => true,
      })
    );

    expect(outcome.stopped).toBe(false);
    const chapter = useBookStore.getState().currentBook!.chapters[0];
    // Текст не тронут: правка отклонена.
    expect(chapter.content).toBe('Черновик главы.');
    // Шаг выполнен — ревизия действительно шла.
    expect(chapter.stageMarks?.revision?.reviser).toBeTypeOf('number');
    // Отказ виден автору в журнале прогона.
    const events = useRunStore.getState().events;
    expect(
      events.some(event => event.kind === 'warning' && event.text.includes('Ревизия отклонена'))
    ).toBe(true);
    // «До/после» не пишется, подсветка правок снята.
    expect(chapter.run?.revision).toBeUndefined();
    expect(useRunStore.getState().lastPatches).toBeNull();
  });
});
