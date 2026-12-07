/**
 * Сторож расхода прогона в токенах: пороги и уровень, а не модалы.
 *
 * Порог — привычка устройства (`uiPrefs.runPrefs.warnTokens`), по умолчанию
 * 500 000 токенов за прогон. Проверка никогда не срабатывает «на нуле»: пустая
 * статистика (нет расхода) — это `ok`, а не тревога.
 *
 * Мягкий порог ничего не останавливает: прогон продолжается, а решение
 * продолжать принимает автор. Жёсткий лимит (`stopTokens`) проверяется тем же
 * модулем, но останавливает прогон существующим `continuous.stop()`.
 */
import { formatTokens } from './tokenFormat';
import { DEFAULT_WARN_TOKENS } from './uiPrefs';

type TokenLevel = 'ok' | 'warn' | 'over';

/** Порог из настроек: нечисло и ноль отбрасываются в пользу дефолта. */
export function resolveWarnTokens(value: number | undefined | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_WARN_TOKENS;
  }
  return value;
}

/**
 * Уровень расхода. `warn` — порог пересечён, `over` — превышен вдвое: подпись
 * в доке становится мягкой, но прогон не останавливается (решение — за автором).
 */
export function tokenLevel(spentTokens: number, thresholdTokens: number): TokenLevel {
  const threshold = resolveWarnTokens(thresholdTokens);
  if (!Number.isFinite(spentTokens) || spentTokens <= 0) return 'ok';
  if (spentTokens >= threshold * 2) return 'over';
  if (spentTokens >= threshold) return 'warn';
  return 'ok';
}

/**
 * Пересечение порога: тост показывается один раз на переход `ok → warn/over`,
 * а не на каждом обновлении расхода.
 */
export function crossedTokenThreshold(previous: TokenLevel, next: TokenLevel): boolean {
  return previous === 'ok' && next !== 'ok';
}

/**
 * Жёсткий лимит прогона: остановиться сам, когда расход дошёл до лимита.
 * Пустой/нечисловой лимит — «без лимита», ноль лимитом не считается (иначе
 * прогон встал бы на первом же вызове).
 */
export function hasHitTokenLimit(
  spentTokens: number,
  limitTokens: number | null | undefined
): boolean {
  if (typeof limitTokens !== 'number' || !Number.isFinite(limitTokens) || limitTokens <= 0) {
    return false;
  }
  if (!Number.isFinite(spentTokens)) return false;
  return spentTokens >= limitTokens;
}

/**
 * Лимит для следующего шага: сколько токенов ещё можно потратить. `null` —
 * лимита нет. Больше нуля всегда: прогон останавливает `hasHitTokenLimit`, а не
 * округление.
 */
export function remainingTokens(
  spentTokens: number,
  limitTokens: number | null | undefined
): number | null {
  if (typeof limitTokens !== 'number' || !Number.isFinite(limitTokens) || limitTokens <= 0) {
    return null;
  }
  const spent = Number.isFinite(spentTokens) ? Math.max(0, spentTokens) : 0;
  return Math.max(0, limitTokens - spent);
}

/** Подпись расхода в доке: `≈1.2 млн` (оценка по числу токенов вызовов). */
export function describeTokens(spentTokens: number): string {
  return `≈${formatTokens(spentTokens)}`;
}

/** Подпись порога: `500 тыс.`. */
export function formatTokenThreshold(tokens: number): string {
  return formatTokens(tokens);
}

/**
 * Статус «Остановлено по лимиту»: числа видны автору, а не спрятаны за словом
 * «лимит» — «1.05 млн из 1 млн · пройдено 4 главы».
 */
export function describeStopReason(
  spentTokens: number,
  limitTokens: number,
  chaptersDone: number
): string {
  const spent = `${formatTokens(spentTokens)} из ${formatTokens(limitTokens)}`;
  const chapters = chaptersDone > 0 ? ` · пройдено ${chaptersDone} гл.` : '';
  return `Остановлено по лимиту: ${spent}${chapters}`;
}
