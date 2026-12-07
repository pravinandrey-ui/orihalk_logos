/**
 * Согласие автора на оценку ревизии («гейт качества»).
 *
 * Оценка «до/после» — это два вызова Критика, то есть расход ключа за спиной
 * автора. Поэтому без согласия Критик не вызывается: выбор живёт в памяти
 * сессии, а не в книге (решение «на этот прогон», как пауза замечаний).
 *
 * Режимы:
 *  - `ask` — спрашиваем каждый раз (по умолчанию);
 *  - `always` — «больше не спрашивать», оценивать всегда;
 *  - `never` — «больше не спрашивать», не оценивать.
 */
type GateConsentMode = 'ask' | 'always' | 'never';

let mode: GateConsentMode = 'ask';

/** Текущий режим согласия. */
export function getGateConsent(): GateConsentMode {
  return mode;
}

/** Нужно ли спрашивать автора перед оценкой ревизии. */
export function shouldAskGateConsent(): boolean {
  return mode === 'ask';
}

/** Нужна ли оценка вообще: `never` — нет, остальные — да (с вопросом или без). */
export function gateConsentAllowsAssessment(): boolean {
  return mode !== 'never';
}

/**
 * Ответ автора на вопрос: «Оценить» / «Без оценки» + «больше не спрашивать».
 * Возвращает `true`, если оценку разрешили.
 */
export function resolveGateConsent(
  decision: 'assess' | 'skip',
  remember = false
): boolean {
  if (remember) mode = decision === 'assess' ? 'always' : 'never';
  return decision === 'assess';
}

/** Сброс памяти сессии (тесты и «сбросить подсказки»). */
export function resetGateConsent(): void {
  mode = 'ask';
}
