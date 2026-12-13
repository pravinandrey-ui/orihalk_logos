/**
 * Карта текстов и температур жанровых наборов.
 *
 * У каждого жанрового набора свой комплект из трёх текстов: писатель,
 * контролёр непрерывности и критик. Остальные агенты (редактор, бета-читатель,
 * архитектор, ревизор и прочие) наследуют базовые тексты — это объявлено в
 * реестре наборов (`../index.ts`), а не «по умолчанию молча».
 *
 * Температуры — часть набора, а не записи в книге: набор уже полный комплект
 * конфигов, поэтому мастер ничего не пишет в конфиг пользователя, а «К
 * стандартным промптам» возвращает и жанровые температуры тоже.
 */
import type { AgentId } from '../../../../types/agent';
import type { GenrePromptSetId } from '../types';
import { darkFantasyWriterPrompt } from './darkFantasy/writer';
import { darkFantasyContinuityPrompt } from './darkFantasy/continuityChecker';
import { darkFantasyCriticPrompt } from './darkFantasy/critic';
import { epicFantasyWriterPrompt } from './epicFantasy/writer';
import { epicFantasyContinuityPrompt } from './epicFantasy/continuityChecker';
import { epicFantasyCriticPrompt } from './epicFantasy/critic';
import { urbanFantasyWriterPrompt } from './urbanFantasy/writer';
import { urbanFantasyContinuityPrompt } from './urbanFantasy/continuityChecker';
import { urbanFantasyCriticPrompt } from './urbanFantasy/critic';
import { hardSciFiWriterPrompt } from './hardSciFi/writer';
import { hardSciFiContinuityPrompt } from './hardSciFi/continuityChecker';
import { hardSciFiCriticPrompt } from './hardSciFi/critic';
import { spaceOperaWriterPrompt } from './spaceOpera/writer';
import { spaceOperaContinuityPrompt } from './spaceOpera/continuityChecker';
import { spaceOperaCriticPrompt } from './spaceOpera/critic';
import { cyberpunkWriterPrompt } from './cyberpunk/writer';
import { cyberpunkContinuityPrompt } from './cyberpunk/continuityChecker';
import { cyberpunkCriticPrompt } from './cyberpunk/critic';
import { postApocalypseWriterPrompt } from './postApocalypse/writer';
import { postApocalypseContinuityPrompt } from './postApocalypse/continuityChecker';
import { postApocalypseCriticPrompt } from './postApocalypse/critic';
import { litRPGWriterPrompt } from './litRPG/writer';
import { litRPGContinuityPrompt } from './litRPG/continuityChecker';
import { litRPGCriticPrompt } from './litRPG/critic';
import { detectiveWriterPrompt } from './detective/writer';
import { detectiveContinuityPrompt } from './detective/continuityChecker';
import { detectiveCriticPrompt } from './detective/critic';
import { thrillerWriterPrompt } from './thriller/writer';
import { thrillerContinuityPrompt } from './thriller/continuityChecker';
import { thrillerCriticPrompt } from './thriller/critic';
import { horrorWriterPrompt } from './horror/writer';
import { horrorContinuityPrompt } from './horror/continuityChecker';
import { horrorCriticPrompt } from './horror/critic';
import { romanceWriterPrompt } from './romance/writer';
import { romanceContinuityPrompt } from './romance/continuityChecker';
import { romanceCriticPrompt } from './romance/critic';
import { historicalWriterPrompt } from './historical/writer';
import { historicalContinuityPrompt } from './historical/continuityChecker';
import { historicalCriticPrompt } from './historical/critic';
import { easternFantasyWriterPrompt } from './easternFantasy/writer';
import { easternFantasyContinuityPrompt } from './easternFantasy/continuityChecker';
import { easternFantasyCriticPrompt } from './easternFantasy/critic';
import { childrenWriterPrompt } from './children/writer';
import { childrenContinuityPrompt } from './children/continuityChecker';
import { childrenCriticPrompt } from './children/critic';
import { militaryWriterPrompt } from './military/writer';
import { militaryContinuityPrompt } from './military/continuityChecker';
import { militaryCriticPrompt } from './military/critic';
import { hopepunkWriterPrompt } from './hopepunk/writer';
import { hopepunkContinuityPrompt } from './hopepunk/continuityChecker';
import { hopepunkCriticPrompt } from './hopepunk/critic';
import { yaWriterPrompt } from './ya/writer';
import { yaContinuityPrompt } from './ya/continuityChecker';
import { yaCriticPrompt } from './ya/critic';

/** Тексты жанрового набора по id агента (только реально отличающиеся). */
export const GENRE_SET_PROMPTS: Record<
  GenrePromptSetId,
  { writer: string; continuityChecker: string; critic: string }
> = {
  darkFantasy: {
    writer: darkFantasyWriterPrompt,
    continuityChecker: darkFantasyContinuityPrompt,
    critic: darkFantasyCriticPrompt,
  },
  epicFantasy: {
    writer: epicFantasyWriterPrompt,
    continuityChecker: epicFantasyContinuityPrompt,
    critic: epicFantasyCriticPrompt,
  },
  urbanFantasy: {
    writer: urbanFantasyWriterPrompt,
    continuityChecker: urbanFantasyContinuityPrompt,
    critic: urbanFantasyCriticPrompt,
  },
  hardSciFi: {
    writer: hardSciFiWriterPrompt,
    continuityChecker: hardSciFiContinuityPrompt,
    critic: hardSciFiCriticPrompt,
  },
  spaceOpera: {
    writer: spaceOperaWriterPrompt,
    continuityChecker: spaceOperaContinuityPrompt,
    critic: spaceOperaCriticPrompt,
  },
  cyberpunk: {
    writer: cyberpunkWriterPrompt,
    continuityChecker: cyberpunkContinuityPrompt,
    critic: cyberpunkCriticPrompt,
  },
  postApocalypse: {
    writer: postApocalypseWriterPrompt,
    continuityChecker: postApocalypseContinuityPrompt,
    critic: postApocalypseCriticPrompt,
  },
  litRPG: {
    writer: litRPGWriterPrompt,
    continuityChecker: litRPGContinuityPrompt,
    critic: litRPGCriticPrompt,
  },
  detective: {
    writer: detectiveWriterPrompt,
    continuityChecker: detectiveContinuityPrompt,
    critic: detectiveCriticPrompt,
  },
  thriller: {
    writer: thrillerWriterPrompt,
    continuityChecker: thrillerContinuityPrompt,
    critic: thrillerCriticPrompt,
  },
  horror: {
    writer: horrorWriterPrompt,
    continuityChecker: horrorContinuityPrompt,
    critic: horrorCriticPrompt,
  },
  romance: {
    writer: romanceWriterPrompt,
    continuityChecker: romanceContinuityPrompt,
    critic: romanceCriticPrompt,
  },
  historical: {
    writer: historicalWriterPrompt,
    continuityChecker: historicalContinuityPrompt,
    critic: historicalCriticPrompt,
  },
  easternFantasy: {
    writer: easternFantasyWriterPrompt,
    continuityChecker: easternFantasyContinuityPrompt,
    critic: easternFantasyCriticPrompt,
  },
  ya: {
    writer: yaWriterPrompt,
    continuityChecker: yaContinuityPrompt,
    critic: yaCriticPrompt,
  },
  children: {
    writer: childrenWriterPrompt,
    continuityChecker: childrenContinuityPrompt,
    critic: childrenCriticPrompt,
  },
  military: {
    writer: militaryWriterPrompt,
    continuityChecker: militaryContinuityPrompt,
    critic: militaryCriticPrompt,
  },
  hopepunk: {
    writer: hopepunkWriterPrompt,
    continuityChecker: hopepunkContinuityPrompt,
    critic: hopepunkCriticPrompt,
  },
};

/**
 * Дефолтные температуры жанровых наборов.
 *
 * Писатель получает температуру по жанру (хоррор и сонная мистика спокойнее,
 * космоопера и романтика живее), контролёр и критик остаются холодными: это
 * проверки, а не творчество.
 */
export const GENRE_SET_TEMPERATURES: Record<GenrePromptSetId, Partial<Record<AgentId, number>>> = {
  darkFantasy: { writer: 0.72, continuityChecker: 0.15, critic: 0.3 },
  epicFantasy: { writer: 0.8, continuityChecker: 0.2, critic: 0.3 },
  urbanFantasy: { writer: 0.78, continuityChecker: 0.2, critic: 0.3 },
  hardSciFi: { writer: 0.68, continuityChecker: 0.15, critic: 0.25 },
  spaceOpera: { writer: 0.82, continuityChecker: 0.2, critic: 0.3 },
  cyberpunk: { writer: 0.8, continuityChecker: 0.2, critic: 0.3 },
  postApocalypse: { writer: 0.75, continuityChecker: 0.2, critic: 0.3 },
  litRPG: { writer: 0.75, continuityChecker: 0.1, critic: 0.3 },
  detective: { writer: 0.7, continuityChecker: 0.1, critic: 0.25 },
  thriller: { writer: 0.72, continuityChecker: 0.15, critic: 0.3 },
  horror: { writer: 0.78, continuityChecker: 0.15, critic: 0.3 },
  romance: { writer: 0.8, continuityChecker: 0.2, critic: 0.3 },
  historical: { writer: 0.72, continuityChecker: 0.1, critic: 0.25 },
  easternFantasy: { writer: 0.8, continuityChecker: 0.15, critic: 0.3 },
  ya: { writer: 0.8, continuityChecker: 0.2, critic: 0.3 },
  children: { writer: 0.72, continuityChecker: 0.15, critic: 0.25 },
  military: { writer: 0.7, continuityChecker: 0.1, critic: 0.25 },
  hopepunk: { writer: 0.75, continuityChecker: 0.15, critic: 0.25 },
};
