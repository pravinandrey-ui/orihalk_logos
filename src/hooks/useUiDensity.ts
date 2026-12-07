import { useEffect } from 'react';
import { useMediaQuery } from './useMediaQuery';
import { useUiDensityStore } from '../stores/useUiDensityStore';
import {
  COMPACT_MEDIA_QUERY,
  applyUiDensity,
  resolveDensity,
  type DensityPreference,
  type UiDensity,
} from '../utils/uiDensity';

export interface UiDensityState {
  density: UiDensity;
  /** `true` — телефон: мобильный слой (нижние вкладки, листы, компактная шапка). */
  isCompact: boolean;
  preference: DensityPreference;
  setPreference: (preference: DensityPreference) => void;
}

/**
 * Плотность интерфейса для компонентов.
 *
 * Источник один (`utils/uiDensity.ts`): хук только подписывается на media query
 * и следит, чтобы `data-density` на `<html>` совпадал с вычисленной плотностью —
 * после поворота экрана или смены предпочтения в настройках.
 */
export function useUiDensity(): UiDensityState {
  const preference = useUiDensityStore(state => state.preference);
  const setPreference = useUiDensityStore(state => state.setPreference);
  const compactMatches = useMediaQuery(COMPACT_MEDIA_QUERY);
  const density = resolveDensity(preference, compactMatches);

  useEffect(() => {
    applyUiDensity(density);
  }, [density]);

  return { density, isCompact: density === 'compact', preference, setPreference };
}
