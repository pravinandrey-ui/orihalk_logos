import { useMediaQuery } from './useMediaQuery';
import { useUiDensity } from './useUiDensity';

/** Ширина, на которой правая колонка чата встаёт в раскладку. */
export const CHAT_DOCK_COLUMN_MEDIA_QUERY = '(min-width: 1100px)';

/** Ширина, на которой рядом с чатом ещё помещается колонка контекста. */
export const CHAT_DOCK_WIDE_MEDIA_QUERY = '(min-width: 1600px)';

/**
 * Раскладка встроенного чата: колонка или полноэкранная панель, и помещается
 * ли рядом контекст. Один источник ширины — как у `useSidePanelMode`.
 */
export function useChatDockLayout(): { docked: boolean; wide: boolean } {
  const { isCompact } = useUiDensity();
  const column = useMediaQuery(CHAT_DOCK_COLUMN_MEDIA_QUERY);
  const wide = useMediaQuery(CHAT_DOCK_WIDE_MEDIA_QUERY);
  return { docked: column && !isCompact, wide };
}
