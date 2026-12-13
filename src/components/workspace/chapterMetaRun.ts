/**
 * Паспорт главы: название, итог и идеи.
 *
 * Два входа, один писатель. В прогоне с «Миром» в API паспорт приезжает в ответе
 * Хранителя мира (`worldDeliversPassport`) — по финальному тексту после ревизии.
 * Во всех остальных случаях его собирает служебный агент `chapterMeta`
 * (`agents/runner/chapterMetaAgent.ts`): пайплайны без «Мира», внешний «Мир»,
 * ручное «Собрать паспорт». Записывает оба входа только
 * `applyOrQueueChapterMeta` — иначе две ветки разошлись бы при первой правке
 * схемы.
 *
 * Три правила этого модуля:
 * 1. Текст важнее паспорта: любой сбой запроса оставляет главу как есть.
 * 2. Канал не обходим молча: при внешнем канале паспорт не запрашивается, а
 *    автор получает промпт действием в тосте.
 * 3. Пишем в свежую книгу: пока шёл запрос, книгу могли сменить или править.
 */

import { useBookStore } from '../../stores/useBookStore';
import { pushRunEvent } from '../../stores/useRunStore';
import { getEditorPrefs } from '../../utils/uiPrefs';
import { runChapterMeta } from '../../agents/runner';
import { launchMetaChannel } from '../../utils/launchChannel';
import { resolveStageChannel, resolveWorldStage } from '../../utils/pipelineResolve';
import { emitAppCommand } from '../../utils/commandBus';
import { isModelDebugOn, probeModelLabel, queueProbe } from '../../utils/modelDebug';
import { showActionToast, showInfo } from '../../utils/toast';
import type { Book, GenerationChannel } from '../../types/book';

/** Включена ли настройка «Собирать название и итог главы после текста». */
export function metaAfterProseEnabled(): boolean {
  return getEditorPrefs().metaAfterProse;
}

/**
 * Придёт ли паспорт главы из задачи «Мира».
 *
 * «Мир» — последний этап пайплайна и видит **финальный** текст, поэтому в
 * прогоне паспорт из его ответа и есть правильный: отдельный запрос после прозы
 * описывал бы черновик до ревизии и стоил бы ещё одного вызова на главу.
 *
 * `false` — паспорт соберётся фолбэком (`collectChapterMeta`/пауза прогона):
 * настройка `metaAfterProse` выключена, этапа «Мир» нет («План и текст», «Я пишу
 * сам») или он идёт во внешнем чате. Сама настройка остаётся выключателем: она
 * гасит и фолбэк, и запрос паспорта в промпте «Мира».
 */
export function worldDeliversPassport(
  book: Book | null | undefined,
  runChannel?: GenerationChannel
): boolean {
  if (!metaAfterProseEnabled()) return false;
  const world = resolveWorldStage(book);
  if (!world) return false;
  return resolveStageChannel(world, book, runChannel) === 'api';
}

/** Паспорт главы в форме, которую пишет и API-ветка, и чат-ветка. */
interface ChapterMetaPatch {
  title: string;
  summary: string;
  suggestions: string[];
}

/**
 * Единственный писатель паспорта: и API, и чат, и прогон пишут одним вызовом.
 * Второй путь записи разошёлся бы с первым при первой же правке схемы.
 */
export function applyChapterMeta(chapterId: string, meta: ChapterMetaPatch): void {
  const freshBook = useBookStore.getState().currentBook;
  if (!freshBook?.chapters.some(ch => ch.id === chapterId)) return;
  useBookStore
    .getState()
    .updateChapterSummaryAndSuggestions(chapterId, meta.summary, meta.suggestions, meta.title);
}

/**
 * Записать паспорт или отложить его в пробу — одно решение на все входы.
 *
 * Возвращает `true`, если паспорт записан, и `false`, если он ждёт решения в
 * очереди проб. Так «применено» в журнале прогона и в тостах не врёт: режим
 * отладки меняет адрес результата, а не факт его существования.
 */
export function applyOrQueueChapterMeta(
  book: { id: string; chapters: { id: string; title?: string; summary?: string; suggestions?: string[] }[] },
  chapter: { id: string },
  meta: ChapterMetaPatch,
  chapterNumber: number
): boolean {
  if (!isModelDebugOn('chapterMeta')) {
    applyChapterMeta(chapter.id, meta);
    return true;
  }
  const live = useBookStore.getState().currentBook?.chapters.find(ch => ch.id === chapter.id) ?? chapter;
  const before = live as { title?: string; summary?: string; suggestions?: string[] };
  queueProbe({
    agentId: 'chapterMeta',
    agentName: 'Паспорт главы',
    bookId: book.id,
    target: `Глава ${chapterNumber}`,
    targetKey: `chapter-meta:${chapter.id}`,
    model: probeModelLabel('chapterMeta'),
    fields: [
      { label: 'Название', before: before.title || '—', after: meta.title || '—' },
      { label: 'Итог главы', before: before.summary || '—', after: meta.summary || '—' },
      {
        label: 'Идеи',
        before: (before.suggestions || []).join('\n') || '—',
        after: meta.suggestions.join('\n') || '—',
      },
    ],
    apply: () => applyChapterMeta(chapter.id, meta),
  });
  return false;
}

/**
 * Паспорт из ответа «Мира» в прогоне: тот же писатель плюс событие журнала.
 *
 * Прогон идёт без диалогов, поэтому «паспорт обновлён» должно быть видно в
 * журнале рядом с применением диффа: иначе автор не отличит паспорт из «Мира»
 * от собранного отдельным запросом.
 */
export function applyWorldPassport(
  book: Book,
  chapter: { id: string },
  meta: ChapterMetaPatch,
  chapterNumber: number
): boolean {
  const applied = applyOrQueueChapterMeta(book, chapter, meta, chapterNumber);
  pushRunEvent({
    kind: 'stage',
    text: applied
      ? `Паспорт главы ${chapterNumber} собран в «Мире»`
      : `Паспорт главы ${chapterNumber} не применён — проба в очереди`,
    chapterNumber,
    agentId: 'chapterMeta',
  });
  return applied;
}

/**
 * Собрать паспорт главы после записи прозы. Никогда не бросает: вызывающие
 * места — обработчики записи текста, где исключение потеряло бы саму запись.
 */
export async function collectChapterMeta(chapterId: string): Promise<void> {
  if (!metaAfterProseEnabled()) return;

  const book = useBookStore.getState().currentBook;
  const chapter = book?.chapters.find(ch => ch.id === chapterId);
  if (!book || !chapter || !chapter.content?.trim()) return;

  if (launchMetaChannel(book, 'chapterMeta') !== 'api') {
    // Внешний канал — решение пользователя, а не сбой: паспорт собирается в
    // чате. Промпт не «копируется вслепую»: диалог открывает его сам, а ответ
    // применяется тем же правилом, что и API-ветка.
    const request = { type: 'open-chapter-meta-chat' as const, chapterId };
    showActionToast('Паспорт главы не собран: канал — внешний чат', {
      description: 'Откройте чат-паспорт: скопируйте промпт, пришлите ответ и примените его.',
      actionLabel: 'Открыть',
      onAction: () => emitAppCommand(request),
    });
    return;
  }

  const meta = await runChapterMeta(book, chapter);
  if (!meta) {
    showInfo('Паспорт главы не собрался: название взято из текста, итог и идеи остались прежними');
    return;
  }

  // Режим отладки: паспорт не записывается, а ждёт решения в пробе. Глава
  // остаётся с прежним итогом — «применено» без записи было бы ложью.
  const index = book.chapters.findIndex(ch => ch.id === chapterId);
  applyOrQueueChapterMeta(book, chapter, meta, index + 1);
}
