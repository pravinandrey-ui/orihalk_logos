import type { LLMProvider, ProviderConfig } from '../types/api';

/**
 * Таймаут запроса к модели: одно правило на все провайдеры.
 *
 * Облако отвечает секундами, локальная модель на своей машине — минутами:
 * общий дефолт 5 минут для облака и 15 минут для локального провайдера.
 * Пользователь может задать своё значение (`ProviderConfig.timeoutMs`), а
 * замер скорости (`modelLatencyProbe`) подсказывает рекомендуемое.
 */

/** Облачный дефолт: 5 минут — как было до появления настройки. */
export const CLOUD_DEFAULT_TIMEOUT_MS = 5 * 60_000;

/** Локальный дефолт: 15 минут — модель считается на своей машине. */
export const LOCAL_DEFAULT_TIMEOUT_MS = 15 * 60_000;

/**
 * OpenCode Go — облако, но с длинными главами (до 2,4 тыс. слов) и
 * размышляющей моделью: пяти минут не хватает, живой прогон обрывался на
 * первой же главе. Пятнадцать — как у локальной модели: на многотысячной
 * главе десять минут тоже оказались тесны.
 */
export const GO_DEFAULT_TIMEOUT_MS = 15 * 60_000;

/** Ручная правка ограничена: 60 секунд … 30 минут. */
export const MIN_TIMEOUT_MS = 60_000;
export const MAX_TIMEOUT_MS = 30 * 60_000;

/** Рекомендация ниже трёх минут бессмысленна: глава не успеет дописаться. */
const MIN_SUGGESTED_MS = 3 * 60_000;

/**
 * Во сколько раз рабочая глава «дороже» пробного ответа (~8 токенов).
 * Калибровка по живым локальным моделям: 12,8 с пробы → ~15 минут на главу.
 */
const PROBE_TO_CHAPTER_RATIO = 70;

/** Приведение таймаута в допустимый коридор. */
export function clampTimeoutMs(value: number): number {
  if (!Number.isFinite(value)) return MIN_TIMEOUT_MS;
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(value)));
}

/** Дефолт провайдера: локальному серверу нужен более щедрый лимит. */
export function defaultTimeoutMs(provider: LLMProvider): number {
  if (provider === 'local') return LOCAL_DEFAULT_TIMEOUT_MS;
  if (provider === 'opencodeGo') return GO_DEFAULT_TIMEOUT_MS;
  return CLOUD_DEFAULT_TIMEOUT_MS;
}

/**
 * Действующий таймаут: явное значение из конфига важнее дефолта, но всегда
 * внутри коридора — «0 минут» из ручного ввода не должен отменять запрос.
 */
export function resolveProviderTimeoutMs(
  provider: LLMProvider,
  config?: Pick<ProviderConfig, 'timeoutMs'> | null
): number {
  const explicit = config?.timeoutMs;
  if (typeof explicit === 'number' && Number.isFinite(explicit) && explicit > 0) {
    return clampTimeoutMs(explicit);
  }
  return defaultTimeoutMs(provider);
}

/** Коридор idle-таймаута: меньше минуты рвёт размышляющие модели раньше ответа. */
const MIN_IDLE_TIMEOUT_MS = 60_000;
const MAX_IDLE_TIMEOUT_MS = 3 * 60_000;

/**
 * Idle-таймаут стрима: сколько транспорт ждёт **следующий кадр**, а не весь
 * ответ.
 *
 * Почему отдельное значение: общий лимит отвечает за всю генерацию главы, а
 * молчание посреди потока — за обрыв соединения. Если ждать кадр столько же,
 * сколько всю главу, зависшее соединение висело бы 15 минут; если минуту —
 * размышляющая модель обрывалась бы на «thinking». Поэтому четверть общего
 * лимита в коридоре 1–3 минут: кадры идут часто, и тишина дольше — уже сбой.
 *
 * **`null` — сторожа тишины нет.** Это локальный провайдер: его молчание после
 * `fetch` — не обрыв, а расчёт большого промпта на своей машине (до первого
 * кадра минуты — норма). Прежний сторож обрезал четверть общего лимита до трёх
 * минут и рвал запрос с выставленными 15; локальную модель теперь ограничивает
 * только общий лимит, а выйти из ожидания можно кнопкой «Прервать». У облака
 * тишина действительно означает обрыв, поэтому четверть общего лимита остаётся.
 */
export function resolveIdleTimeoutMs(
  provider: LLMProvider,
  config?: Pick<ProviderConfig, 'timeoutMs'> | null
): number | null {
  if (provider === 'local') return null;
  const idle = Math.ceil(resolveProviderTimeoutMs(provider, config) / 4);
  return Math.min(MAX_IDLE_TIMEOUT_MS, Math.max(MIN_IDLE_TIMEOUT_MS, idle));
}

/** Результат замера скорости локальной модели. */
export interface LatencyMeasurement {
  /** Время до первого кадра ответа; `null` — сервер отдал ответ целиком. */
  firstTokenMs: number | null;
  /** Полное время ответа на пробный запрос. */
  totalMs: number;
  /** Оценка скорости генерации, токенов в секунду. */
  approxTokensPerSec: number | null;
}

/**
 * Рекомендуемый таймаут по замеру: линейно растёт с измеренным временем и
 * упирается в максимум. Монотонность важна — более медленная модель не может
 * получить меньший лимит.
 */
export function suggestTimeoutMs(measurement: LatencyMeasurement): number {
  const total = Number.isFinite(measurement.totalMs) ? Math.max(0, measurement.totalMs) : 0;
  const first = measurement.firstTokenMs ?? 0;
  return clampTimeoutMs(Math.max(total * PROBE_TO_CHAPTER_RATIO + first, MIN_SUGGESTED_MS));
}

/** Минуты для поля ввода: `900000` → `15`. */
export function timeoutMsToMinutes(ms: number): number {
  return Math.max(1, Math.round(clampTimeoutMs(ms) / 60_000));
}

/** Минуты из поля ввода: `15` → `900000` (в пределах коридора). */
export function minutesToTimeoutMs(minutes: number): number {
  return clampTimeoutMs(minutes * 60_000);
}
