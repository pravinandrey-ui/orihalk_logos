import { useEffect, useState } from 'react';
import { getEditorPrefs, subscribeEditorPrefs, type EditorPrefs } from '../utils/uiPrefs';

/**
 * Настройки редактора (режим показа, панель форматирования) с живой подпиской.
 *
 * Читаются из `utils/uiPrefs` при монтировании и обновляются, когда их меняют в
 * «Настройках»: переключение режима видно в рабочей зоне без перезагрузки.
 */
export function useEditorPrefs(): EditorPrefs {
  const [prefs, setPrefs] = useState<EditorPrefs>(() => getEditorPrefs());

  useEffect(() => subscribeEditorPrefs(setPrefs), []);

  return prefs;
}
