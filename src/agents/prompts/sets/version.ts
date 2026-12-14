/**
 * Версии наборов промптов.
 *
 * `base` — версия существующих дефолтов (`DEFAULT_PROMPTS_VERSION`), она же
 * версия в README. У каждого набора своя версия: правка его текстов бампает
 * только её. Отпечатки наборов лежат отдельными файлами
 * (`promptFingerprint.baseline.json`, `promptSetFingerprint.<setId>.json`),
 * поэтому правка одного набора не «двигает» страж другого.
 *
 * Жанровые наборы стартуют с 1 — они появились целиком.
 */
import type { PromptSetId } from './types';
import { DEFAULT_PROMPTS_VERSION } from '../version';

export const PROMPT_SET_VERSIONS: Record<PromptSetId, number> = {
  base: DEFAULT_PROMPTS_VERSION,
  // 13 → 14: единая политика длины ревизора.
  collection: 14,
  // 3 → 4: единая сенсорная формулировка и язык вывода; версия поднимается у
  // всех наборов, потому что текст собирает общий composer.
  // 2 → 3 (итерация 177): критик всех жанровых наборов собирается одним
  // composer'ом (`sets/shared/genreCritic.ts` + `CRITIC_FORMAT_BLOCK`), поэтому
  // одна правка — поле `planCompliance` и упоминание блока «[ПЛАН ГЛАВЫ]» —
  // меняет текст сразу у всех наборов, и версии поднимаются вместе с ней.
  darkFantasy: 5,
  epicFantasy: 5,
  urbanFantasy: 5,
  hardSciFi: 5,
  spaceOpera: 5,
  cyberpunk: 5,
  postApocalypse: 5,
  litRPG: 5,
  detective: 5,
  thriller: 5,
  horror: 5,
  romance: 5,
  historical: 5,
  easternFantasy: 5,
  ya: 5,
  children: 2,
  military: 2,
  hopepunk: 2,
};
