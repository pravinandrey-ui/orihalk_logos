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
      applied: [],
      aborted: false,
      rawText: false,
      failed: [],
      truncated: false,
      calls: 1,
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
  vi.mocked(runCritic).mockReset();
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
   * Вызов был и токены потрачены, но текст остался прежним: шаг **не** отмечается
   * выполненным, иначе после перезагрузки автор видел бы «Ревизия выполнена» при
   * старом тексте. В журнале прогона — предупреждение с номером главы. «До/после»
   * в провенанс главы не пишется: диалог критика подписывает эту запись «Оценка по
   * итоговому тексту», а итоговый текст — прежний.
   */
  it('оценка «после» ниже: текст прежний, шаг открыт, отказ в журнале', async () => {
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
    // Шаг не закрыт: текст не изменён, «выполнено» было бы ложью.
    expect(chapter.stageMarks?.revision?.reviser).toBeUndefined();
    // Отказ виден автору в журнале прогона.
    const events = useRunStore.getState().events;
    expect(
      events.some(event => event.kind === 'warning' && event.text.includes('Ревизия отклонена'))
    ).toBe(true);
    // «До/после» не пишется, подсветка правок снята.
    expect(chapter.run?.revision).toBeUndefined();
    expect(useRunStore.getState().lastPatches).toBeNull();
  });

  /**
   * Перезагрузка чистит сессию (`useRunStore.chapterInsights` и состояние агентов),
   * но замечания уже сохранены в главе. Ревизия обязана собрать паспорт из
   * `analysisPayload`, иначе автор платил бы за повторный анализ.
   */
  it('после перезагрузки берёт critic/beta/continuity из payload главы', async () => {
    const { chapterId } = openBookWithDraft();
    const critic = JSON.stringify({
      weaknesses: ['Критик: провисает середина'],
      concreteSuggestions: ['Критик: сократить шторм'],
    });
    const beta = '1. Бета: Морган пока картонный.';
    const continuity = JSON.stringify({
      issues: [{ issue: 'Непрерывность: маяк погас дважды' }],
    });
    useBookStore.getState().setChapterAnalysisPayload(chapterId, {
      critic,
      beta,
      continuity,
      textUpdatedAt: useBookStore.getState().currentBook!.chapters[0].contentUpdatedAt,
    });
    // «Перезагрузка»: сессионные замечания пусты.
    useRunStore.setState({ chapterInsights: null });

    await runRevisionStage(reviserStage, deps(chapterId, { analysisResults: [] }));

    expect(runReviser).toHaveBeenCalledTimes(1);
    const summary = vi.mocked(runReviser).mock.calls[0][3];
    expect(summary).toContain('Критик: провисает середина');
    expect(summary).toContain('Критик: сократить шторм');
    expect(summary).toContain('Бета: Морган пока картонный');
    expect(summary).toContain('Непрерывность: маяк погас дважды');
  });

  it('в пресете 20/80 автоматический бриф фильтруется до P0/P1', async () => {
    const { chapterId } = openBookWithDraft();
    const current = useBookStore.getState().currentBook!;
    useBookStore.getState().updateGenerationConfig({
      steps: [],
      targetChapterCount: 1,
      pauseBetweenChapters: false,
      ...current.generationConfig,
      pipelineId: 'lean',
    });

    await runRevisionStage(
      reviserStage,
      deps(chapterId, {
        analysisResults: [
          {
            agentId: 'critic',
            text: JSON.stringify({
              weaknesses: ['Переход между сценами неясен', 'Темп провисает во второй трети'],
              concreteSuggestions: ['Усилить атмосферу сравнением'],
            }),
          },
        ],
      })
    );

    const summary = vi.mocked(runReviser).mock.calls[0][3];
    expect(summary).toContain('Переход между сценами неясен');
    expect(summary).not.toContain('Темп провисает');
    expect(summary).not.toContain('Усилить атмосферу');
  });

  it('авторский бриф в пресете 20/80 не фильтруется', async () => {
    const { chapterId } = openBookWithDraft();
    const current = useBookStore.getState().currentBook!;
    useBookStore.getState().updateGenerationConfig({
      steps: [],
      targetChapterCount: 1,
      pauseBetweenChapters: false,
      ...current.generationConfig,
      pipelineId: 'lean',
    });

    await runRevisionStage(
      reviserStage,
      deps(chapterId, {
        brief: {
          weaknesses: [],
          suggestions: ['Усилить атмосферу сравнением'],
          continuityIssues: [],
          planGaps: [],
          betaPoints: [],
          styleNotes: [],
        },
      })
    );

    const summary = vi.mocked(runReviser).mock.calls[0][3];
    expect(summary).toContain('Усилить атмосферу сравнением');
  });

  it('критик сказал «лучше», но проза стала хуже: headless не перезаписывает текст', async () => {
    const { chapterId } = openBookWithDraft();
    useSettingsStore.getState().setQualityGate(true);
    vi.mocked(runReviser).mockResolvedValueOnce({
      text: 'Она шла, как тень, и молчала, словно камень. '.repeat(20),
      applied: [],
      aborted: false,
      rawText: false,
      failed: [],
      truncated: false,
      calls: 1,
    });

    const critique = (score: number): CritiqueResult => ({
      pacingScore: score,
      dialogueScore: score,
      emotionalImpactScore: score,
      analysisSummary: '',
      strengths: [],
      weaknesses: [],
      concreteSuggestions: [],
    });
    vi.mocked(runCritic).mockResolvedValue(critique(9));

    await runRevisionStage(
      reviserStage,
      deps(chapterId, {
        analysisResults: [{ agentId: 'critic', text: JSON.stringify(critique(6)) }],
        requestQualityGate: async () => true,
      })
    );

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.content).toBe('Черновик главы.');
    const events = useRunStore.getState().events;
    expect(
      events.some(
        event => event.kind === 'warning' && event.text.includes('симптомы прозы ухудшились')
      )
    ).toBe(true);
  });

  it('свежие analysisResults важнее сохранённого payload', async () => {
    const { chapterId } = openBookWithDraft();
    useBookStore.getState().setChapterAnalysisPayload(chapterId, {
      critic: JSON.stringify({ weaknesses: ['Старое замечание из payload'] }),
    });

    await runRevisionStage(
      reviserStage,
      deps(chapterId, {
        analysisResults: [
          {
            agentId: 'critic',
            text: JSON.stringify({ weaknesses: ['Свежее замечание из сессии'] }),
          },
        ],
      })
    );

    const summary = vi.mocked(runReviser).mock.calls[0][3];
    expect(summary).toContain('Свежее замечание из сессии');
    expect(summary).not.toContain('Старое замечание из payload');
  });

  it('«Пропустить без ревизии» не вызывает ревизора и оставляет шаг открытым', async () => {
    const { chapterId } = openBookWithDraft();
    const outcome = await runRevisionStage(
      reviserStage,
      deps(chapterId, { skipRevision: true })
    );
    expect(outcome).toEqual({ stopped: false, skipped: true });
    expect(runReviser).not.toHaveBeenCalled();
    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.content).toBe('Черновик главы.');
    expect(chapter.stageMarks?.revision?.reviser).toBeUndefined();
  });

  it('полный текст вместо патчей показывается предложением, а не теряется', async () => {
    const { chapterId } = openBookWithDraft();
    vi.mocked(runReviser).mockResolvedValueOnce({
      text: 'Полный переписанный текст.',
      aborted: false,
      rawText: true,
      applied: [],
      failed: [],
      truncated: false,
      calls: 1,
    });
    const openTextProposal = vi.fn();

    const outcome = await runRevisionStage(
      reviserStage,
      deps(chapterId, { openTextProposal })
    );

    expect(outcome.stopped).toBe(false);
    expect(openTextProposal).toHaveBeenCalledTimes(1);
    expect(openTextProposal.mock.calls[0][0]).toMatchObject({
      proposedText: 'Полный переписанный текст.',
      chapterId,
      markStage: { kind: 'revision', agentId: 'reviser' },
    });
    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.content).toBe('Черновик главы.');
    expect(chapter.stageMarks?.revision?.reviser).toBeUndefined();
  });

  it('написанная до старта глава с незакрытой ревизией всё равно ревизуется', async () => {
    const { chapterId } = openBookWithDraft();
    await runRevisionStage(reviserStage, deps(chapterId, { hadContentAtStart: true }));

    expect(runReviser).toHaveBeenCalledTimes(1);
    expect(useBookStore.getState().currentBook!.chapters[0].content).toBe(
      'Отредактированный текст главы.'
    );
  });

  it('пустой ответ ревизии не заменяет готовый текст и оставляет этап открытым', async () => {
    const { chapterId } = openBookWithDraft();
    vi.mocked(runReviser).mockResolvedValueOnce({
      text: '   ',
      applied: [],
      aborted: false,
      rawText: false,
      failed: [],
      truncated: false,
      calls: 1,
    });

    const outcome = await runRevisionStage(reviserStage, deps(chapterId));

    expect(outcome.rejected).toBe(true);
    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.content).toBe('Черновик главы.');
    expect(chapter.stageMarks?.revision?.reviser).toBeUndefined();
    expect(chapter.contentHistory).toHaveLength(0);
  });

  it('оборванный посреди фразы ответ не заменяет готовый текст', async () => {
    const { chapterId } = openBookWithDraft();
    const original =
      'Тьма сгущалась над лесом, и фонарь погас. Виктор шагнул в темноту и услышал вой. Он остановился у старой сосны и прислушался. '.repeat(
        6
      ).trim();
    useBookStore.getState().updateChapterContent(chapterId, original);
    const truncated = original.slice(0, Math.floor(original.length * 0.8)).trimEnd();
    vi.mocked(runReviser).mockResolvedValueOnce({
      text: truncated,
      applied: [],
      aborted: false,
      rawText: false,
      failed: [],
      truncated: false,
      calls: 1,
    });

    const outcome = await runRevisionStage(reviserStage, deps(chapterId));

    expect(outcome.rejected).toBe(true);
    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.content).toBe(original);
    expect(chapter.stageMarks?.revision?.reviser).toBeUndefined();
    const events = useRunStore.getState().events;
    expect(
      events.some(event => event.kind === 'warning' && event.text.includes('оборвала'))
    ).toBe(true);
  });

  it('перед заменой сохраняет исходную версию в истории главы', async () => {
    const { chapterId } = openBookWithDraft();

    await runRevisionStage(reviserStage, deps(chapterId));

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.content).toBe('Отредактированный текст главы.');
    expect(chapter.contentHistory[0]?.content).toBe('Черновик главы.');
  });

  it('правка автора во время ревизии не затирается устаревшим ответом', async () => {
    const { chapterId } = openBookWithDraft();
    vi.mocked(runReviser).mockImplementationOnce(async () => {
      useBookStore.getState().updateChapterContent(chapterId, 'Авторская правка во время ревизии.');
      return {
        text: 'Отредактированный текст главы.',
        applied: [],
        aborted: false,
        rawText: false,
        failed: [],
        truncated: false,
        calls: 1,
      };
    });

    const outcome = await runRevisionStage(reviserStage, deps(chapterId));

    expect(outcome.stopped).toBe(false);
    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.content).toBe('Авторская правка во время ревизии.');
    expect(chapter.stageMarks?.revision?.reviser).toBeUndefined();
    const events = useRunStore.getState().events;
    expect(
      events.some(
        event => event.kind === 'warning' && event.text.includes('изменился во время ревизии')
      )
    ).toBe(true);
  });
});
