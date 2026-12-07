/**
 * Пауза «Идеи в работу»: какие идеи главы N берём в план главы N+1.
 *
 * Факт живёт в главе-источнике (`Chapter.ideasInWork`) — глава владеет своими
 * идеями и их судьбой, а блок `[ИДЕИ В РАБОТУ]` в промпте планировщика
 * производен от поля. Здесь только решение «спрашивать или нет» и запись выбора:
 * цикл прогона остаётся циклом, а не диалогом.
 */
import { useBookStore } from '../stores/useBookStore';
import type { PipelineStage } from '../types/pipeline';
import { ideasForWork } from '../utils/chapterIdeas';
import { IdeasChoice, ideasStageMessage, PendingIdeas } from './continuousPauses';

interface AskIdeasOptions {
  /** Глава, чей план получит выбранные идеи. */
  targetChapterNumber: number;
  /** Этапы прогона: без «Плана» идеям некуда попасть, и паузы нет. */
  stages: PipelineStage[];
  /** Режим «передавать в этой генерации все» на входе в главу. */
  passAll: boolean;
  /** Прогон остановили, пока пауза висела. */
  stopped: () => boolean;
  setPending: (info: PendingIdeas | null) => void;
  setStatus: (message: string | null) => void;
  waitForChoice: () => Promise<IdeasChoice | null>;
}

interface AskIdeasOutcome {
  /** `false` — прогон остановлен на паузе. */
  proceed: boolean;
  /** Режим «передавать все» после ответа: обещание до конца прогона. */
  passAll: boolean;
}

/**
 * Спрашивает, какие идеи главы-источника берём в работу, и запоминает выбор в
 * источнике. Паузы нет, если в прогоне нет «Плана», у источника нет идей или
 * включено «Передавать все» (тогда в источник сразу пишутся все идеи).
 */
export async function askIdeasForChapter(options: AskIdeasOptions): Promise<AskIdeasOutcome> {
  const { stages, targetChapterNumber, passAll, setPending, setStatus } = options;
  if (!stages.some(stage => stage.kind === 'plan')) return { proceed: true, passAll };

  const prepared = ideasForWork(useBookStore.getState().currentBook, targetChapterNumber);
  // Идеи не обновились (Writer не вернул мета-блок) — паузы нет, старый выбор не трогаем.
  if (!prepared) return { proceed: true, passAll };

  const sourceChapterId = prepared.sourceChapter.id;
  // Пауза и провенанс работают с текстом идей: происхождение (`author`)
  // показывается в разделе «Идеи», а `ideasInWork` — один факт без источников.
  const texts = prepared.ideas.map(idea => idea.text);
  if (passAll) {
    useBookStore.getState().recordIdeasInWork(sourceChapterId, texts);
    return { proceed: true, passAll };
  }

  setPending({
    sourceChapterNumber: prepared.sourceChapter.number,
    targetChapterNumber,
    ideas: texts,
  });
  setStatus(ideasStageMessage(targetChapterNumber));
  const choice = await options.waitForChoice();
  // «Стоп» снимает паузу пустым ответом: прогон гаснет, а не пишет «ничего не взято».
  if (!choice || options.stopped()) return { proceed: false, passAll };

  setStatus(null);
  useBookStore.getState().recordIdeasInWork(sourceChapterId, choice.ideas);
  return { proceed: true, passAll: passAll || choice.passAll };
}
