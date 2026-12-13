import { useDialogPresenceRegistration } from '../../utils/dialogPresence';

/**
 * Маркер «модал сейчас показан» — пустая деталь, которая живёт **внутри**
 * `Primitive.Content` и регистрирует присутствие в `utils/dialogPresence.ts`.
 *
 * Почему отдельный компонент, а не хук в теле `DialogContent`/`SheetContent`:
 * Radix монтирует обёртку и при `open={false}` (внутри возвращая `null`),
 * поэтому хук в обёртке считал открытыми все диалоги дерева — в рабочей зоне их
 * 18, и `ApiActivityOverlay` не показывался никогда. Дети `Primitive.Content`
 * рендерятся только при `open`, значит маркер совпадает с фактическим показом.
 *
 * Отдельным файлом — потому что это компонент: правило
 * `react-refresh/only-export-components` не разрешает держать его рядом с
 * хранилищем и хуками.
 */
export const DialogPresenceMarker = ({ keepChatDock = false }: { keepChatDock?: boolean }) => {
  useDialogPresenceRegistration(keepChatDock);
  return null;
};
