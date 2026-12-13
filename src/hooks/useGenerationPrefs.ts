import { useEffect, useState } from 'react';
import {
  getGenerationPrefs,
  subscribeGenerationPrefs,
  type GenerationPrefs,
} from '../utils/generationPrefs';

/**
 * Настройки генерации (число идей продолжения) с живой подпиской: переключение в
 * «Настройках» видно сразу, перезагрузка не нужна.
 */
export function useGenerationPrefs(): GenerationPrefs {
  const [prefs, setPrefs] = useState<GenerationPrefs>(() => getGenerationPrefs());

  useEffect(() => subscribeGenerationPrefs(setPrefs), []);

  return prefs;
}
