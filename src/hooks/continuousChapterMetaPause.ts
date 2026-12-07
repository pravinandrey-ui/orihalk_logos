/**
 * Паспорт главы внутри непрерывного прогона.
 *
 * Проза больше не несёт служебный блок: название, итог и идеи приходят отдельным
 * дешёвым запросом (`chapterMeta`). В прогоне этот запрос — не формальность:
 * итог нужен следующей главе как контекст. Поэтому прогон **встаёт** и
 * спрашивает автора, если тихо собрать паспорт нельзя (внешний канал или нет
 * ключа), а не «работает дальше» с пустым паспортом.
 *
 * Три честных исхода: применили в чате / пропустили (паспорт остаётся пустым,
 * следующие главы идут как обычно) / остановили прогон. Обещание «дальше в этом
 * прогоне — через API» — сессия, а не настройка книги (как `passAllIdeas`).
 */
import { useBookStore } from '../stores/useBookStore';
import { pushRunEvent } from '../stores/useRunStore';
import { runChapterMeta } from '../agents/runner';
import { applyOrQueueChapterMeta, metaAfterProseEnabled } from '../components/workspace/chapterMetaRun';
import { chapterMetaStageMessage, type ChapterMetaChoice, type PendingChapterMeta } from './continuousPauses';

interface ChapterMetaRunDeps {
  chapterId: string;
  chapterNumber: number;
  /** Тихий API-запрос разрешён: канал книги «api», ключ есть, сессия не против. */
  apiAllowed: boolean;
  /** Почему пауза, если API недоступен: `manual` — внешний канал, `no-key` — нет ключа. */
  reason: PendingChapterMeta['reason'];
  setPending: (info: PendingChapterMeta | null) => void;
  waitForChoice: () => Promise<ChapterMetaChoice | null>;
  setStatus: (message: string | null) => void;
  stopped: () => boolean;
  /** «Дальше в этом прогоне — собирать паспорт через API». */
  rememberApiForRun: () => void;
}

/**
 * Собирает паспорт главы в прогоне. Возвращает `stopped` — прогон остановили на
 * паузе (тогда цикл обязан выйти, не трогая следующие главы).
 */
export async function collectChapterMetaInRun(
  deps: ChapterMetaRunDeps
): Promise<{ stopped: boolean }> {
  if (!metaAfterProseEnabled()) return { stopped: false };

  const book = useBookStore.getState().currentBook;
  const chapter = book?.chapters.find(ch => ch.id === deps.chapterId);
  if (!book || !chapter || !chapter.content?.trim()) return { stopped: false };

  if (deps.apiAllowed) {
    const meta = await runChapterMeta(book, chapter);
    if (meta) {
      // Прогон не встаёт: отладка кладёт паспорт в очередь, итог главы прежний.
      const applied = applyOrQueueChapterMeta(book, chapter, meta, deps.chapterNumber);
      pushRunEvent({
        kind: 'stage',
        text: applied
          ? `Паспорт главы ${deps.chapterNumber} собран через API`
          : `Паспорт главы ${deps.chapterNumber} не применён — проба в очереди`,
        chapterNumber: deps.chapterNumber,
        agentId: 'chapterMeta',
      });
      return { stopped: false };
    }
    // Запрос не удался: текст важнее паспорта, глава остаётся как есть.
    pushRunEvent({
      kind: 'warning',
      text: `Паспорт главы ${deps.chapterNumber} не собрался — итог и идеи остались прежними`,
      chapterNumber: deps.chapterNumber,
      agentId: 'chapterMeta',
    });
    return { stopped: false };
  }

  deps.setPending({
    chapterId: deps.chapterId,
    chapterNumber: deps.chapterNumber,
    reason: deps.reason,
  });
  deps.setStatus(chapterMetaStageMessage(deps.chapterNumber));
  const choice = await deps.waitForChoice();
  deps.setPending(null);
  deps.setStatus(null);
  if (!choice || deps.stopped()) return { stopped: true };
  if (choice.apiForRun) deps.rememberApiForRun();

  // «Собрать через API и продолжить» — про эту же главу, а не только про
  // следующие: иначе паспорт текущей главы остался бы пустым при честной
  // подписи кнопки. Ошибка запроса не отменяет продолжение прогона.
  if (choice.apiForRun && !choice.applied) {
    const freshBook = useBookStore.getState().currentBook;
    const freshChapter = freshBook?.chapters.find(ch => ch.id === deps.chapterId);
    if (freshBook && freshChapter) {
      const meta = await runChapterMeta(freshBook, freshChapter);
      if (meta) {
        const applied = applyOrQueueChapterMeta(freshBook, freshChapter, meta, deps.chapterNumber);
        pushRunEvent({
          kind: 'stage',
          text: applied
            ? `Паспорт главы ${deps.chapterNumber} собран через API`
            : `Паспорт главы ${deps.chapterNumber} не применён — проба в очереди`,
          chapterNumber: deps.chapterNumber,
          agentId: 'chapterMeta',
        });
        return { stopped: false };
      }
    }
  }

  pushRunEvent({
    kind: 'resume',
    text: choice.applied
      ? `Паспорт главы ${deps.chapterNumber} применён из чата`
      : `Паспорт главы ${deps.chapterNumber} пропущен — следующие главы идут как обычно`,
    chapterNumber: deps.chapterNumber,
    agentId: 'chapterMeta',
  });
  return { stopped: false };
}
