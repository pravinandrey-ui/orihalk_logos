import type { PipelineCurrentStage } from './workspaceTypes';

/**
 * Подписи строки действий по текущему этапу.
 *
 * Проза сохраняет привычные «Написать текст / заново», остальные этапы называют
 * себя: «Запустить «Мир»». Когда все выполняемые этапы закрыты, главного
 * действия нет вообще — его место занимает статус «Глава завершена», и здесь же
 * живёт пояснение для `Cmd/Ctrl+Enter` (он в этом состоянии ничего не
 * запускает). Живёт отдельным `.ts` файлом: единственный носитель подписи —
 * чипс строки (`PipelineStepper`/`ChapterDoneChip`), а компонентный файл
 * экспортирует только компоненты (`react-refresh/only-export-components`).
 */
export function primaryStageLabel(
  currentStage: PipelineCurrentStage | null,
  hasContent: boolean
): string {
  if (!currentStage || currentStage.kind === 'prose') {
    return hasContent ? 'Написать заново' : 'Написать текст';
  }
  return `Запустить «${currentStage.label}»`;
}

/** Подпись статус-чипса: «Глава завершена · 5 из 5». */
export function chapterDoneLabel(done: number, total: number): string {
  return `Глава завершена · ${done} из ${total}`;
}

/**
 * Пояснение к состоянию «глава завершена»: строка действий говорит, почему
 * главной кнопки нет, и как всё-таки перезапустить закрытый этап.
 */
export function chapterDoneHint(): string {
  return 'Все этапы главы выполнены. Чтобы перезапустить этап, выберите его в строке этапов или в «▾» — запуск спросит подтверждение.';
}
