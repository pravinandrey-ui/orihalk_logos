import { useMemo, useState } from 'react';
import { ExternalPromptDialog } from './ExternalPromptDialog';
import { getErrorMessage } from '../../utils/errors';
import { showSuccess } from '../../utils/toast';
import type { MetaChatTask } from '../../agents/runner';

/**
 * Почему закрылся чат служебного агента.
 *
 * `applied` — ответ применён, `skipped` — автор пропустил задачу, `dismissed` —
 * просто закрыл (крестик, `Esc`, «Отмена»). Различие важно паузе прогона:
 * закрытие диалога больше не означает «остановить прогон», а пропуск паспорта
 * не должен его обрывать.
 */
export type MetaChatCloseReason = 'applied' | 'skipped' | 'dismissed';

interface MetaChatDialogProps<T> {
  open: boolean;
  /** Причина закрытия: у служебных чатов по умолчанию `dismissed`. */
  onClose: (reason?: MetaChatCloseReason) => void;
  task: MetaChatTask<T>;
  /** Что напишем в тосте после применения — конкретно, а не «готово». */
  successMessage: string;
  onApply: (result: T) => void;
  defaultChatId?: string;
  notice?: string;
  /** Развёрнутая плашка сверху: пауза прогона объясняет, чего именно ждёт. */
  noticeNode?: React.ReactNode;
  /** Подпись кнопки применения: у паузы прогона — «Применить и продолжить». */
  applyLabel?: string;
  /**
   * Дополнительные действия слева от «Отмены»: у паузы прогона это «Пропустить»
   * и «Остановить прогон» — честные исходы вместо закрытия диалога.
   */
  extraActions?: React.ReactNode;
  /** `data-testid` модала: у финала, Библии и стиля он свой. */
  testId?: string;
}

/**
 * Общий чат-диалог служебного агента.
 *
 * Один компонент на пять задач (`finalizer`, `finaleAuditor`,
 * `bibleCompactor`, `styleSecretary`, `chapterMeta`): та же воронка, что у
 * внешнего этапа — «1 скопируйте промпт → 2 вставьте ответ», — но разбор и
 * применение идут парсером самой задачи. Поэтому чат и API не могут «понять»
 * ответ по-разному.
 *
 * Ошибка разбора показывается строкой состояния в шапке диалога; вставленный
 * ответ не теряется, кнопка применения гаснет до исправления.
 */
export function MetaChatDialog<T>({
  open,
  onClose,
  task,
  successMessage,
  onApply,
  defaultChatId,
  notice,
  noticeNode,
  applyLabel,
  extraActions,
  testId,
}: MetaChatDialogProps<T>) {
  const [parseError, setParseError] = useState<string | null>(null);

  const banner = useMemo(() => {
    if (!parseError) return notice;
    const reason = `Ответ не разобран: ${parseError}`;
    return notice ? `${notice}\n${reason}` : reason;
  }, [notice, parseError]);

  return (
    <ExternalPromptDialog
      open={open}
      onClose={() => {
        setParseError(null);
        onClose('dismissed');
      }}
      testId={testId ?? 'meta-chat-dialog'}
      agentName={task.agentName}
      agentId={task.agentId}
      systemPrompt={task.systemPrompt}
      userPrompt={task.userPrompt}
      responseFormat={task.responseFormat}
      defaultChatId={defaultChatId}
      notice={banner ?? undefined}
      noticeNode={noticeNode}
      applyLabel={applyLabel ?? 'Применить'}
      extraActions={extraActions}
      // Следующего этапа пайплайна у служебного агента нет: вторая CTA только
      // обещала бы продолжение, которого не будет.
      continueLabel={null}
      onApply={parsed => {
        const raw =
          parsed.text ?? (parsed.json !== undefined ? JSON.stringify(parsed.json) : '');
        try {
          const result = task.parse(raw);
          if (result === null) {
            setParseError('формат ответа не совпал со схемой агента');
            return;
          }
          onApply(result);
          setParseError(null);
          showSuccess(successMessage);
          onClose('applied');
        } catch (error) {
          // Только инлайн: диалог — слой ошибки, тост был бы дублем.
          setParseError(getErrorMessage(error) || 'неизвестная ошибка разбора');
        }
      }}
    />
  );
}
