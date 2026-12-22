/**
 * Исполнение анализа импортированной книги.
 *
 * Здесь живёт вся последовательность (пачки → метаданные) для трёх каналов, но без
 * React: мастер только рисует состояние из `useBookImportStore`, а запуск, отмена и
 * вставка ответа внешнего чата приходят сюда. Так UI не держит в себе правила
 * «что дальше» и не расходится с тем, что реально происходит.
 *
 * Последовательность, а не параллель: один запрос в полёте — не ловим rate limit и
 * переиспользуем существующий контур отмены (`useApiStatsStore.abortActiveRequest`).
 */
import type { Book } from '../../types/book';
import type { ImportWindow, ImportWindowResult, ImportedBookMeta } from '../../types/bookImport';
import { useBookImportStore } from '../../stores/useBookImportStore';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useBackgroundTasksStore } from '../../stores/useBackgroundTasksStore';
import { openBackgroundTask } from '../backgroundTasks';
import { showActionToast } from '../toast';
import { PROVIDER_LABELS } from '../../data/providers';
import { BOOK_IMPORT_MESSAGES } from '../../data/errorMessages';
import { reportError } from '../errorReporter';
import { buildDraftBook, mergeImportedDiffs } from './apply';
import { planImportWindows } from './plan';
import { batchChapters, buildEntityDigest, fallbackMeta, planMetaBatches } from './prompts';
import { runHeuristicAnalysis } from './heuristics';
import { clampText } from './text';
import {
  buildImportAnalystRequest,
  buildImportMetaRequest,
  runImportAnalyst,
  runImportBookMeta,
} from '../../agents/runner/importAgents';
import type { ImportAgentRequest } from '../../agents/runner/importAgents';
import { parseImportAnalystResponse, parseImportMetaResponse } from './parse';
import { collectSummaries, diffsFromResults } from './payload';

const SCOPE = 'book-import';

type ImportState = ReturnType<typeof useBookImportStore.getState>;

/** Срез состояния, от которого зависит сборка внешнего промпта. */
export type BookImportPromptState = Pick<
  ImportState,
  | 'channel'
  | 'windows'
  | 'results'
  | 'meta'
  | 'chapters'
  | 'mode'
  | 'manuscript'
  | 'activeWindow'
>;

/** Флаг отмены: живёт вне React, сбрасывается в начале каждого прогона. */
let cancelled = false;

/**
 * Задача фонового разбора. Мастер можно закрыть: прогон пишет в стор импорта,
 * а индикатор в шапке показывает прогресс. Задача — не прогон, а его витрина,
 * поэтому её отсутствие ничего не ломает (черновик восстанавливает состояние).
 */
let runTaskId: string | null = null;

function startRunTask(): void {
  if (runTaskId) return;
  const state = useBookImportStore.getState();
  runTaskId = useBackgroundTasksStore.getState().start({
    kind: 'book-import',
    title: 'Импорт книги',
    // Книги ещё нет: провенанс появится только после записи.
    bookId: null,
    progress: { done: state.results.length, total: state.windows.length, label: 'наборов' },
  });
}

function progressRunTask(): void {
  if (!runTaskId) return;
  const state = useBookImportStore.getState();
  useBackgroundTasksStore.getState().progress(runTaskId, {
    done: state.results.length,
    total: state.windows.length,
    label: 'наборов',
  });
}

function finishRunTask(summary: string, failed = false): void {
  if (!runTaskId) return;
  const id = runTaskId;
  runTaskId = null;
  const tasks = useBackgroundTasksStore.getState();
  if (failed) tasks.fail(id, summary);
  else tasks.finish(id, { summary });
}

/** Модель текущего провайдера — попадает в провенанс импорта. */
export function currentModelLabel(): string | undefined {
  const settings = useSettingsStore.getState();
  const { provider, config } = settings.getActiveConfig();
  if (!settings.hasKeyForProvider(provider)) return undefined;
  const label = PROVIDER_LABELS[provider];
  return config.model ? `${label} · ${config.model}` : label;
}

/** Черновик книги для сборки промптов (книги ещё нет, но конфиг требует книгу). */
function draftBook(state: BookImportPromptState = useBookImportStore.getState()): Book {
  const { manuscript, chapters } = state;
  return buildDraftBook({
    title: manuscript?.suggestedTitle ?? 'Импортируемая книга',
    genre: '',
    chapterCount: chapters.length,
  });
}

/** Уже разобранные пачки. */
function doneIndexes(state: BookImportPromptState = useBookImportStore.getState()): Set<number> {
  return new Set(state.results.map(result => result.index));
}

/** Следующая неразобранная пачка. */
export function pendingWindow(
  state: BookImportPromptState = useBookImportStore.getState()
): ImportWindow | null {
  const { windows } = state;
  const done = doneIndexes(state);
  return windows.find(window => !done.has(window.index)) ?? null;
}

/** Имена уже найденных сущностей: модель не должна создавать их заново. */
function knownNames(state: BookImportPromptState = useBookImportStore.getState()) {
  const { results, chapters } = state;
  const merged = mergeImportedDiffs(diffsFromResults(results), chapters.length);
  return {
    characters: merged.entities.characters.map(item => item.name),
    locations: merged.entities.locations.map(item => item.name),
    items: merged.entities.items.map(item => item.name),
    plotLines: merged.entities.plotLines.map(item => item.name),
  };
}

/** Запрос аналитика для конкретной пачки (API и внешний чат — один сборщик). */
function analystRequestFor(
  window: ImportWindow,
  state: BookImportPromptState = useBookImportStore.getState()
) {
  return buildImportAnalystRequest({
    draft: draftBook(state),
    title: state.manuscript?.suggestedTitle ?? '',
    genre: '',
    chapters: batchChapters(state.chapters, window.chapterNumbers, state.mode),
    known: knownNames(state),
  });
}

/** Запрос метаданных (после всех пачек). */
function metaRequestFor(state: BookImportPromptState = useBookImportStore.getState()) {
  const summaries = collectSummaries(state.results);
  const merged = mergeImportedDiffs(diffsFromResults(state.results), state.chapters.length);
  return {
    request: buildImportMetaRequest({
      draft: draftBook(state),
      titleGuess: state.manuscript?.suggestedTitle ?? '',
      summaries,
      digest: buildEntityDigest(merged.entities),
    }),
    summaries,
  };
}

/** Промпт для внешнего чата: один текст, который копируется целиком. */
interface ExternalPrompt {
  /** `window` — разбор пачки глав, `meta` — название/жанр/синопсис. */
  stage: 'window' | 'meta';
  text: string;
}

function composeExternalPrompt(request: ImportAgentRequest): string {
  return `${request.systemPrompt}\n\n---\n\n${request.userPrompt}`;
}

/**
 * Промпт внешнего чата для текущего состояния: набор, метаданные или ничего.
 *
 * Склейка системной и пользовательской частей живёт здесь, а не в компоненте:
 * внешний чат обязан получать ровно те же инструкции, что ушли бы в API.
 */
export function externalPromptForStage(
  state: BookImportPromptState = useBookImportStore.getState()
): ExternalPrompt | null {
  if (state.channel !== 'external') return null;
  const window = pendingWindow(state);
  if (window) {
    return { stage: 'window', text: composeExternalPrompt(analystRequestFor(window, state)) };
  }
  if (!state.meta) {
    return { stage: 'meta', text: composeExternalPrompt(metaRequestFor(state).request) };
  }
  return null;
}

/**
 * Промпт конкретного набора — для просмотра уже разобранного.
 *
 * Сборщик тот же, что у запроса в API: «прочитанный промпт» не может отличаться
 * от того, что автор скопировал в чат. Кнопки запуска у такого набора нет —
 * второй вход в то же действие не появляется.
 */
export function promptForWindow(window: ImportWindow): string {
  return composeExternalPrompt(analystRequestFor(window));
}

/** Сообщение об ошибке набора — инлайн, по-русски, из общего реестра текстов. */
function failWith(error: unknown): void {
  const appError = reportError(error, SCOPE, { silent: true });
  if (appError.code === 'aborted') {
    // Отмена — не сбой: наборы остаются, а текст нейтральный (`dialogGuard`).
    useBookImportStore.getState().setStatus('idle', null);
    useBookImportStore.getState().setNote(BOOK_IMPORT_MESSAGES.cancelled);
    finishRunTask('остановлено');
    return;
  }
  useBookImportStore.getState().setStatus('error', appError.userMessage);
  finishRunTask(appError.userMessage, true);
}

/** Пустой дифф: набор без сущностей — валидный результат. */
function emptyDiff(): ImportWindowResult['diff'] {
  return {
    summaryOfEvents: '',
    emotionalScore: 0,
    charactersToCreate: [],
    charactersToUpdate: [],
    locationsToCreate: [],
    locationsToUpdate: [],
    itemsToCreate: [],
    itemsToUpdate: [],
    plotLinesToCreate: [],
    plotLinesToUpdate: [],
  };
}

/**
 * Оффлайн-разбор: мгновенный, без сети и без ключа.
 *
 * Результаты ставятся по **фактическим** наборам (`state.windows`), а не одной
 * записью на всю книгу: иначе список показывал бы «ждёт» у наборов, которые уже
 * разобраны, — мастер выглядел бы незаконченным.
 */
function runHeuristicImport(): void {
  const state = useBookImportStore.getState();
  const windows = state.windows.length > 0 ? state.windows : planImportWindows(state.chapters, state.mode).windows;
  const result = runHeuristicAnalysis({
    chapters: state.chapters,
    titleGuess: state.manuscript?.suggestedTitle ?? '',
  });
  const lastIndex = windows.length - 1;
  state.setResults(
    windows.map(window => ({
      index: window.index,
      chapterNumbers: window.chapterNumbers,
      summaries: result.summaries.filter(item => window.chapterNumbers.includes(item.number)),
      // Дифф относится к последней главе книги, как у Хранителя мира: сущность
      // «известна по главу N», а не по каждому набору отдельно.
      diff: window.index === lastIndex ? result.diff : emptyDiff(),
    }))
  );
  state.setMeta(result.meta);
  state.setStatus('idle', null);
  state.setStep('review');
}

/** Метаданные через API; при пустых саммари — честный фолбэк без запроса. */
async function runMetaApi(): Promise<void> {
  const state = useBookImportStore.getState();
  const titleGuess = state.manuscript?.suggestedTitle ?? '';
  const fallback = fallbackMeta(titleGuess);
  const summaries = collectSummaries(state.results);
  if (summaries.length === 0) {
    state.setMeta(fallback);
    state.setStep('review');
    state.setStatus('idle', null);
    finishRunTask('разбор не требовал запросов');
    return;
  }

  state.setStatus('running', null);
  const digest = buildEntityDigest(
    mergeImportedDiffs(diffsFromResults(state.results), state.chapters.length).entities
  );
  try {
    const batches = planMetaBatches(summaries);
    let meta = fallback;
    if (batches.length === 1) {
      meta = await runImportBookMeta(
        { draft: draftBook(), titleGuess, summaries: batches[0], digest },
        fallback
      );
    } else {
      // Длинная книга: сначала метаданные по каждой пачке саммари, затем сводящий
      // запрос. Один запрос на 500 глав не влез бы в контекст, а урезать саммари
      // значило бы потерять конец книги.
      const partials: ImportedBookMeta[] = [];
      for (const batch of batches) {
        if (cancelled) return;
        partials.push(
          await runImportBookMeta(
            { draft: draftBook(), titleGuess, summaries: batch, digest },
            fallback
          )
        );
      }
      const condensed = partials.map((item, index) => ({
        number: index + 1,
        summary: clampText(`${item.title}. ${item.genre}. ${item.synopsis}`, 400),
      }));
      meta = await runImportBookMeta(
        { draft: draftBook(), titleGuess, summaries: condensed, digest },
        fallback
      );
    }
    state.setMeta(meta);
    state.setStep('review');
    state.setStatus('idle', null);
    const done = useBookImportStore.getState().results.length;
    finishRunTask(`разобрано наборов: ${done}`);
    // Мастер могли свернуть: возврат — по тосту, а не догадкой «где результат».
    if (!useBookImportStore.getState().open) {
      showActionToast(`Импорт книги: разобрано наборов ${done}`, {
        actionLabel: 'Открыть',
        onAction: () => openBackgroundTask({ kind: 'book-import' }),
      });
    }
  } catch (error: unknown) {
    failWith(error);
  }
}

/** Пачка через API. `true` — пачка разобрана. */
async function runWindowApi(window: ImportWindow): Promise<boolean> {
  const state = useBookImportStore.getState();
  try {
    const parsed = await runImportAnalyst({
      draft: draftBook(),
      title: state.manuscript?.suggestedTitle ?? '',
      genre: '',
      chapters: batchChapters(state.chapters, window.chapterNumbers, state.mode),
      known: knownNames(),
    });
    state.addResult({
      index: window.index,
      chapterNumbers: window.chapterNumbers,
      summaries: parsed.summaries,
      diff: parsed.diff,
      issues: parsed.issues,
      ...(parsed.missingChapters.length > 0 ? { missingChapters: parsed.missingChapters } : {}),
    });
    progressRunTask();
    return true;
  } catch (error: unknown) {
    failWith(error);
    return false;
  }
}

/** Пачки подряд, затем метаданные. Отмена проверяется после каждой пачки. */
async function runApiLoop(): Promise<void> {
  cancelled = false;
  for (;;) {
    if (cancelled) return;
    const window = pendingWindow();
    if (!window) break;
    const ok = await runWindowApi(window);
    if (!ok) return;
    // Даём браузеру кадр: полоса прогресса должна двигаться между пачками.
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  if (cancelled) return;
  await runMetaApi();
}

/**
 * Старт анализа выбранным каналом.
 *
 * Планировщик кладёт пачки в стор (`startAnalysis`), поэтому «Отменить» и
 * «Повторить пачку» работают одинаково во всех каналах.
 */
export async function startImportAnalysis(): Promise<void> {
  const state = useBookImportStore.getState();
  const plan = planImportWindows(state.chapters, state.mode);
  state.startAnalysis(plan.windows);

  if (state.channel === 'heuristic') {
    runHeuristicImport();
    return;
  }
  if (state.channel === 'external') {
    // Внешний чат ведёт пользователь: ждём вставки ответа первой пачки. Это не
    // фоновая работа — в шапке нечего показывать.
    state.setStatus('paused', null);
    return;
  }
  // Разбор в API идёт сам: он и есть фоновая операция.
  startRunTask();
  await runApiLoop();
}

/** Повторить текущую пачку (после ошибки) — тем же каналом. */
export async function retryCurrentWindow(): Promise<void> {
  const window = pendingWindow();
  if (!window) return;
  const state = useBookImportStore.getState();
  state.setStatus('running', null);
  if (state.channel === 'external') {
    state.setStatus('paused', null);
    return;
  }
  const ok = await runWindowApi(window);
  if (!ok) return;
  if (pendingWindow()) {
    await runApiLoop();
    return;
  }
  await runMetaApi();
}

/** Пропустить набор: сделанное не обнуляется, провенанс честно покажет неполноту. */
export function skipCurrentWindow(): void {
  const window = pendingWindow();
  if (!window) return;
  const state = useBookImportStore.getState();
  const result: ImportWindowResult = {
    index: window.index,
    chapterNumbers: window.chapterNumbers,
    summaries: [],
    diff: emptyDiff(),
    skipped: true,
  };
  state.addResult(result);
  state.setNote(null);
  if (!pendingWindow() && state.channel !== 'external') void runMetaApi();
}

/** Отмена: гасим текущий запрос, результаты наборов остаются. */
export function cancelImport(): void {
  cancelled = true;
  useApiStatsStore.getState().abortActiveRequest();
  useBookImportStore.getState().setStatus('idle', null);
  useBookImportStore.getState().setNote(BOOK_IMPORT_MESSAGES.cancelled);
  finishRunTask('остановлено');
}

/**
 * Разбор ответа внешнего чата для текущего набора.
 *
 * Ответ — недоверенный ввод: `parseImportAnalystResponse` чистит JSON, проверяет
 * адресата и валидирует схему, поэтому чужие поля в Библию не попадут. Замечания
 * и недостающие главы сохраняются в результате: автор видит, что именно принято.
 */
export function submitExternalWindow(raw: string): boolean {
  const state = useBookImportStore.getState();
  const window = pendingWindow();
  if (!window) return false;
  try {
    const parsed = parseImportAnalystResponse(raw, window.chapterNumbers, {
      windows: state.windows,
    });
    state.addResult({
      index: window.index,
      chapterNumbers: window.chapterNumbers,
      summaries: parsed.summaries,
      diff: parsed.diff,
      issues: parsed.issues,
      ...(parsed.missingChapters.length > 0 ? { missingChapters: parsed.missingChapters } : {}),
    });
    state.setStatus('paused', null);
    state.setNote(null);
    return true;
  } catch (error: unknown) {
    failWith(error);
    return false;
  }
}

/** Разбор ответа внешнего чата для метаданных: последний шаг прогона. */
export function submitExternalMeta(raw: string): boolean {
  const state = useBookImportStore.getState();
  const titleGuess = state.manuscript?.suggestedTitle ?? '';
  try {
    const meta = parseImportMetaResponse(raw, fallbackMeta(titleGuess));
    state.setMeta(meta);
    state.setStatus('idle', null);
    state.setNote(null);
    state.setStep('review');
    return true;
  } catch (error: unknown) {
    failWith(error);
    return false;
  }
}
