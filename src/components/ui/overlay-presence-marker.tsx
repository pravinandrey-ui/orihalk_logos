import { useOverlayPresenceRegistration } from '../../utils/overlayPresence';

/**
 * Пустая деталь внутри содержимого попапа: Radix монтирует `Content` только
 * при открытии, поэтому маркер совпадает с фактическим показом меню.
 */
export const OverlayPresenceMarker = () => {
  useOverlayPresenceRegistration();
  return null;
};
