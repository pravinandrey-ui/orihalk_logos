import { getString, setString } from './localStore';
import { STORAGE_KEYS } from './storageKeys';

/** Масштаб интерфейса: 100% по умолчанию, 130% для комфортного чтения. */
export const INTERFACE_SCALES = [0.9, 1, 1.15, 1.3] as const;
export type InterfaceScale = (typeof INTERFACE_SCALES)[number];

function isScale(value: unknown): value is InterfaceScale {
  return typeof value === 'number' && (INTERFACE_SCALES as readonly number[]).includes(value);
}

export function readInterfaceScale(): InterfaceScale {
  const raw = Number(getString(STORAGE_KEYS.interfaceScale));
  return isScale(raw) ? raw : 1;
}

export function applyInterfaceScale(scale: InterfaceScale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.setProperty('--ui-scale', String(scale));
}

export function saveInterfaceScale(scale: InterfaceScale): void {
  applyInterfaceScale(scale);
  setString(STORAGE_KEYS.interfaceScale, String(scale));
}

export function applyBootInterfaceScale(): void {
  applyInterfaceScale(readInterfaceScale());
}
