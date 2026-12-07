/**
 * Настройки генерации, которые меняют **содержимое промпта**, а не вид экрана.
 *
 * Число идей продолжения живёт здесь, а не в `editorPrefs` (`utils/uiPrefs.ts`):
 * `editorPrefs` — привычка устройства и в бэкап не едет, а число идей влияет на
 * задание модели, то есть на результат книги. Поэтому у настройки свой ключ
 * (`generationPrefs`), который входит и в `KEEP_AS_IS_KEYS`, и в
 * `collectBackupKeys()`.
 *
 * Само число в system-промпт не попадает (правило «цифры в system-промпте»):
 * `chapterMeta` получает его user-блоком, а system говорит «столько, сколько
 * указано в задании (3–9)».
 */
import { getString, setString } from './localStore';
import { STORAGE_KEYS } from './storageKeys';

/** Нижняя граница числа идей продолжения. */
export const IDEAS_COUNT_MIN = 3;
/** Верхняя граница числа идей продолжения. */
export const IDEAS_COUNT_MAX = 9;
/** Рекомендуемое число идей: больше — больше шума в плане следующей главы. */
export const DEFAULT_IDEAS_COUNT = 3;

/** Варианты селекта «Сколько идей». */
export const IDEAS_COUNT_OPTIONS: readonly number[] = [3, 4, 5, 6, 7, 8, 9];

export interface GenerationPrefs {
  /** Сколько идей продолжения просить у модели за главу (3–9). */
  ideasCount: number;
}

const DEFAULT_GENERATION_PREFS: GenerationPrefs = { ideasCount: DEFAULT_IDEAS_COUNT };

/** Приводит произвольное значение к допустимому числу идей. Никогда не бросает. */
export function normalizeIdeasCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_IDEAS_COUNT;
  return Math.min(IDEAS_COUNT_MAX, Math.max(IDEAS_COUNT_MIN, Math.round(value)));
}

/** Настройки генерации из хранилища. Битое значение или нет хранилища — дефолт. */
export function getGenerationPrefs(): GenerationPrefs {
  const raw = getString(STORAGE_KEYS.generationPrefs);
  if (!raw) return { ...DEFAULT_GENERATION_PREFS };
  try {
    const parsed = JSON.parse(raw) as Partial<GenerationPrefs> | null;
    return { ideasCount: normalizeIdeasCount(parsed?.ideasCount) };
  } catch {
    return { ...DEFAULT_GENERATION_PREFS };
  }
}

type GenerationPrefsListener = (prefs: GenerationPrefs) => void;
const listeners = new Set<GenerationPrefsListener>();

/** Записать число идей и оповестить подписчиков (без перезагрузки экрана). */
export function setIdeasCount(value: number): GenerationPrefs {
  const next: GenerationPrefs = { ideasCount: normalizeIdeasCount(value) };
  setString(STORAGE_KEYS.generationPrefs, JSON.stringify(next));
  for (const listener of [...listeners]) listener(next);
  return next;
}

/** Подписка на изменения настроек генерации (одна на всё приложение). */
export function subscribeGenerationPrefs(listener: GenerationPrefsListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Сколько идей просить прямо сейчас — короткая форма для раннера. */
export function resolveIdeasCount(): number {
  return getGenerationPrefs().ideasCount;
}
