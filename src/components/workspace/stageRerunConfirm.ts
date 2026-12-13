import type { PipelineStage } from '../../types/pipeline';
import type { ConfirmRequest } from '../../utils/confirmAction';
import { isBuiltInAgentId } from '../../types/agent';

/**
 * Подтверждение повторного запуска закрытого этапа.
 *
 * Одно правило на все входы ручного запуска (главная кнопка, чипс, «▾», пункт
 * меню «…»): выполненный этап не перезапускается молча, потому что почти каждый
 * перезапуск что-то перезаписывает. Тексты живут здесь, а не в обработчике:
 * иначе такое же решение пришлось бы повторять в каждом вызывающем месте.
 *
 * Свой агент распознаётся по `agentId`, а не по `kind`: свои агенты ставятся на
 * те же пять видов этапа, что и встроенные, поэтому «этап» им ничего не говорит
 * и в заголовке нужно имя агента.
 *
 * Ответы:
 *  - `ConfirmRequest` — спросить и без «да» не запускать;
 *  - `'info'` — запускать без диалога, но сказать словами, что произойдёт
 *    (анализ текст не правит, громоздкий диалог тут был бы шумом);
 *  - `null` — ни диалога, ни тоста: этап не выполнен, либо его результат и так
 *    приходит предложением (проза — `TextProposalDialog`).
 *
 * Прогон, автопродолжение и «Да, обновить Библию» это правило **не** трогают:
 * там решение уже принято выше (`skipConfirm`).
 */
type StageRerunDecision = ConfirmRequest | 'info' | null;

export function stageRerunConfirm(
  stage: PipelineStage,
  options: { done: boolean }
): StageRerunDecision {
  if (!options.done) return null;

  // Свой агент: имя в заголовке, потому что «этап» ему ничего не говорит.
  if (!isBuiltInAgentId(stage.agentId)) {
    return {
      title: `Запустить «${stage.label}» заново?`,
      description: 'Результат прошлого запуска будет перезаписан новым ответом агента.',
      confirmLabel: 'Запустить',
    };
  }

  switch (stage.kind) {
    case 'prose':
      // Текст уже приходит предложением: автор решает в диалоге, а не здесь.
      return null;
    case 'analysis':
      return 'info';
    case 'plan':
      return {
        title: `Перезапустить «${stage.label}»?`,
        description:
          'План будет перезаписан ответом модели, ручные заметки могут не сохраниться.',
        confirmLabel: 'Перезапустить',
      };
    case 'world':
      return {
        title: `Перезапустить «${stage.label}»?`,
        description:
          'Дифф применится повторно: новые сущности создадутся заново, в истории появятся дубли.',
        confirmLabel: 'Перезапустить',
      };
    case 'revision':
      return {
        title: `Перезапустить «${stage.label}»?`,
        description: 'Текст будет заменён, прошлая правка останется в истории версий.',
        confirmLabel: 'Перезапустить',
      };
  }
}
