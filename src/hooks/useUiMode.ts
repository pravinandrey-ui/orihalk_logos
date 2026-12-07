import { useEffect } from 'react';
import { useUiModeStore } from '../stores/useUiModeStore';
import { applyUiMode, type UiMode } from '../utils/uiMode';

export interface UiModeState {
  mode: UiMode;
  /** `true` — простой режим: тонкости скрыты. */
  isSimple: boolean;
  /** `true` — экспертный режим: видны мастерская, свои агенты и технические блоки. */
  isExpert: boolean;
  setMode: (mode: UiMode) => void;
}

/**
 * Режим интерфейса для компонентов.
 *
 * Источник один (`utils/uiMode.ts`): хук только следит, чтобы `data-mode` на
 * `<html>` совпадал с выбранным режимом — после смены в настройках или иконкой
 * в строке действий рабочей зоны.
 */
export function useUiMode(): UiModeState {
  const mode = useUiModeStore(state => state.mode);
  const setMode = useUiModeStore(state => state.setMode);

  useEffect(() => {
    applyUiMode(mode);
  }, [mode]);

  return {
    mode,
    isSimple: mode === 'simple',
    isExpert: mode === 'expert',
    setMode,
  };
}
