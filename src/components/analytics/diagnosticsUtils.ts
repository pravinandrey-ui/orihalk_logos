import { emitAppCommand } from '../../utils/commandBus';
import type { IssueAction } from '../../utils/bookIssue';

/**
 * Единственное место «причина → лечение»: действие превращается в команду шины.
 *
 * Вынесено из `DiagnosticsList.tsx`: компонентный файл экспортирует только
 * компоненты, а эта функция нужна ещё и карточке «Следующий шаг».
 */
export function runIssueAction(action: IssueAction): void {
  switch (action.kind) {
    case 'open-agent-tab':
      emitAppCommand({ type: 'open-agent-tab', tab: action.tab ?? 'pipelines' });
      return;
    case 'open-volume-settings':
      emitAppCommand({ type: 'open-volume-settings' });
      return;
    case 'open-finale':
      emitAppCommand({ type: 'open-finale', step: action.step ?? 'audit' });
      return;
    case 'open-style-selector':
      emitAppCommand({ type: 'open-style-selector' });
      return;
    case 'switch-chapter':
      if (action.chapterId) {
        emitAppCommand({ type: 'switch-chapter', chapterId: action.chapterId });
      }
      return;
    default:
      return;
  }
}
