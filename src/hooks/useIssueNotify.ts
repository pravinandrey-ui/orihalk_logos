import { useSyncExternalStore } from 'react';
import {
  getIssueNotifyPrefs,
  subscribeIssueNotify,
  type IssueNotifyPrefs,
} from '../utils/issueNotify';

/**
 * Живые предпочтения уведомлений: тумблер из меню «…», `✕` на бейдже и карточка
 * «Настроек» показывают одно и то же состояние без перезагрузки.
 *
 * `useSyncExternalStore` требует стабильной ссылки снапшота между вызовами —
 * за это отвечает `getIssueNotifyPrefs()` (кэш по сырой строке хранилища).
 * Не оборачивайте его в новый объект внутри хука: это вернёт бесконечный цикл.
 */
export function useIssueNotify(): IssueNotifyPrefs {
  return useSyncExternalStore(subscribeIssueNotify, getIssueNotifyPrefs, getIssueNotifyPrefs);
}
