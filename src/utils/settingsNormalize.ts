/**
 * Нормализация того, что лежит в хранилище настроек.
 *
 * Вынесено из `useSettingsStore`, чтобы стору не приходилось держать всю
 * «санитарную» обвязку: значения из `localStorage` — это внешние данные, они
 * сужаются здесь, а не в бизнес-логике стора.
 */

import { LLMProvider, ProviderConfig } from '../types/api';
import { PROVIDER_ORDER } from '../data/providers';
import { asRecord } from './jsonValue';
import { getJSON } from './localStore';

/** Карта API-ключей по провайдерам. */
export type KeysMap = Partial<Record<LLMProvider, string>>;

const PROVIDERS: LLMProvider[] = PROVIDER_ORDER;

/** Чтение карты ключей: битый или не-объектный JSON считается отсутствием ключей. */
export function readKeys(key: string): KeysMap {
  const value = getJSON<KeysMap>(key);
  return value && typeof value === 'object' ? value : {};
}

/**
 * Настройки провайдера из хранилища: переносим только строковые поля, чтобы
 * битый или чужой ключ не ломал старт приложения.
 */
export function patchStoredProvider(value: unknown): Partial<ProviderConfig> {
  const stored = asRecord(value) ?? {};
  const patch: Partial<ProviderConfig> = {};
  for (const field of ['model', 'baseUrl', 'customEndpoint'] as const) {
    const fieldValue = stored[field];
    if (typeof fieldValue === 'string') patch[field] = fieldValue;
  }
  return patch;
}

/** Знакомый провайдер из хранилища; иначе — дефолт. */
export function pickStoredProvider(value: unknown, fallback: LLMProvider): LLMProvider {
  return typeof value === 'string' && PROVIDERS.includes(value as LLMProvider)
    ? (value as LLMProvider)
    : fallback;
}
