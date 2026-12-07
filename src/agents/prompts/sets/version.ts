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
  collection: 11,
  // 2 → 3 (итерация 177): критик всех пятнадцати наборов собирается одним
  // composer'ом (`sets/shared/genreCritic.ts` + `CRITIC_FORMAT_BLOCK`), поэтому
  // одна правка — поле `planCompliance` и упоминание блока «[ПЛАН ГЛАВЫ]» —
  // меняет текст сразу у пятнадцати наборов, и версии поднимаются вместе с ней.
  darkFantasy: 3,
  epicFantasy: 3,
  urbanFantasy: 3,
  hardSciFi: 3,
  spaceOpera: 3,
  cyberpunk: 3,
  postApocalypse: 3,
  litRPG: 3,
  detective: 3,
  thriller: 3,
  horror: 3,
  romance: 3,
  historical: 3,
  easternFantasy: 3,
  ya: 3,
};
