/**
 * Пауза «план главы перед прозой».
 *
 * По умолчанию выключена: непрерывный прогон, который встаёт дважды на главу
 * (план + текст), перестаёт быть непрерывным. Включил — получаешь последнюю
 * точку, где план ещё стоит копейки, а правка меняет всю главу.
 *
 * Логика решения и запись правки живут здесь, а не в цикле прогона: цикл
 * остаётся циклом, пауза — паузой (как `continuousIdeas.ts`).
 */
import { useBookStore } from '../stores/useBookStore';
import type { PipelineStage } from '../types/pipeline';
import { ideasInWorkFor } from '../utils/chapterIdeas';
import { PendingPlan, PlanChoice, planStageMessage } from './continuousPauses';

interface AskPlanOptions {
  chapterNumber: number;
  /** Этапы прогона: без «Плана» пауза бессмысленна — плана не будет. */
  stages: PipelineStage[];
  /** Галочка книги «Показывать план главы перед текстом». */
  enabled: boolean;
  /** За эту главу уже спрашивали в этом прогоне — второй раз не встаём. */
  asked: boolean;
  /** Прогон остановили, пока пауза висела. */
  stopped: () => boolean;
  setPending: (info: PendingPlan | null) => void;
  setStatus: (message: string | null) => void;
  waitForChoice: () => Promise<PlanChoice | null>;
}

interface AskPlanOutcome {
  /** `false` — прогон остановлен на паузе. */
  proceed: boolean;
  /** Автор попросил пересобрать план (повтор этапа с расходом токенов). */
  regenerate: boolean;
}

/**
 * Спрашивает план перед прозой и записывает правку автора в книгу.
 *
 * Правка уходит через `updateChapterPlan` — тот же шов, которым план пишет
 * этап: второго пути записи плана не появляется. Пустое поле означает
 * «оставить прежний план», а не «написать без плана».
 */
export async function askPlanBeforeProse(options: AskPlanOptions): Promise<AskPlanOutcome> {
  const { stages, chapterNumber, enabled, asked, setPending, setStatus } = options;
  if (!enabled || asked) return { proceed: true, regenerate: false };
  if (!stages.some(stage => stage.kind === 'plan')) return { proceed: true, regenerate: false };

  const chapter = useBookStore
    .getState()
    .currentBook?.chapters.find(item => item.number === chapterNumber);
  const plan = chapter?.plan?.trim() || '';
  // Плана нет — паузить нечего: проза пойдёт по контексту, как раньше.
  if (!chapter || !plan) return { proceed: true, regenerate: false };

  const carried = ideasInWorkFor(useBookStore.getState().currentBook, chapterNumber);
  setPending({
    chapterNumber,
    plan,
    ideasCount: carried?.ideas.length ?? 0,
    ideasSourceChapter: carried?.sourceChapter.number,
  });
  setStatus(planStageMessage(chapterNumber));

  const choice = await options.waitForChoice();
  // «Стоп» снимает паузу пустым ответом: прогон гаснет, план не трогаем.
  if (!choice || options.stopped()) return { proceed: false, regenerate: false };

  setStatus(null);
  const edited = choice.plan.trim();
  if (edited && edited !== plan) {
    useBookStore.getState().updateChapterPlan(chapter.id, edited);
  }
  return { proceed: true, regenerate: choice.regenerate };
}
