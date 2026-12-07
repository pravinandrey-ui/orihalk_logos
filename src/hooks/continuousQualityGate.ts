/**
 * Пауза «оценивать ли ревизию» в непрерывном прогоне.
 *
 * «До/после» — это вызовы Критика, то есть расход ключа. В headless-прогоне
 * спросить некого, кроме автора: поэтому прогон **встаёт на паузу** (как на
 * замечаниях), а не решает за него. Память сессии (`gateConsent`) снимает вопрос
 * на «всегда»/«никогда»; отказ не отменяет ревизию — она применяется без дельты.
 *
 * Подсистема самодостаточна: цикл прогона только спрашивает и отвечает, поэтому
 * обе половины паузы — фабрики, а не ветки `useContinuousGeneration`.
 */
import { getGateConsent, resolveGateConsent } from '../utils/gateConsent';
import type { PendingQualityGate } from './continuousPauses';

interface ContinuousQualityGate {
  /**
   * Спросить согласие на `calls` вызовов Критика. `false` — оценки не будет;
   * `null` от паузы (прогон остановили) тоже означает «без оценки».
   */
  request: (chapterNumber: number, calls: number) => Promise<boolean>;
}

/** Часть пауз прогона, которая нужна вопросу об оценке. */
interface RequestDeps {
  setPendingQualityGate: (info: PendingQualityGate | null) => void;
  waitForQualityGate: () => Promise<boolean | null>;
}

/** Часть пауз прогона, которая нужна ответу автора. */
interface ResumeDeps {
  setPendingQualityGate: (info: PendingQualityGate | null) => void;
  releaseQualityGate: (assess: boolean | null) => void;
}

/**
 * Вопрос «оценивать ревизию главы?»: память сессии отвечает без паузы, иначе
 * прогон ждёт выбора автора. `never` не отменяет ревизию — только оценку.
 */
export function createRequestQualityGate(
  { setPendingQualityGate, waitForQualityGate }: RequestDeps,
  setStatus: (text: string | null) => void
): ContinuousQualityGate {
  const request = async (chapterNumber: number, calls: number): Promise<boolean> => {
    const consent = getGateConsent();
    if (consent === 'never') return false;
    if (consent === 'always') return true;

    setPendingQualityGate({ chapterNumber, calls });
    setStatus(
      `Оценка ревизии главы ${chapterNumber}: ${calls} ${
        calls === 1 ? 'вызов' : 'вызова'
      } Критика. Оценить или пропустить?`
    );
    const decision = await waitForQualityGate();
    setPendingQualityGate(null);
    setStatus(null);
    return decision === true;
  };

  return { request };
}

/**
 * Ответ автора на паузу оценки: `remember` пишет память сессии здесь, а не в UI —
 * иначе вопрос вернулся бы после перезагрузки компонента монитора.
 */
export function createResumeQualityGate(
  { setPendingQualityGate, releaseQualityGate }: ResumeDeps,
  setStatus: (text: string | null) => void
): (assess: boolean, remember?: boolean) => void {
  return (assess, remember = false) => {
    resolveGateConsent(assess ? 'assess' : 'skip', remember);
    setPendingQualityGate(null);
    setStatus(null);
    releaseQualityGate(assess);
  };
}
