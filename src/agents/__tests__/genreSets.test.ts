import { describe, it, expect } from 'vitest';
import { GENRE_SET_IDS } from '../prompts/sets/types';
import { GENRE_SET_PROMPTS, GENRE_SET_TEMPERATURES } from '../prompts/sets/genres';
import { getPromptSetDefaults, promptSetHasOverride } from '../prompts/sets';
import { PROMPT_SET_VERSIONS } from '../prompts/sets/version';
import {
  CRITIC_FORMAT_BLOCK,
  CONTINUITY_FORMAT_BLOCK,
} from '../prompts/sets/shared/rules';
import { demandsSensoryQuota } from '../../utils/sensoryPolicy';

/**
 * Страж восемнадцати жанровых наборов.
 *
 * Жанровый набор — это данные, а не код: тексты писателя, контролёра канона и
 * критика лежат по файлу на агента. Поэтому проверяем не формулировки, а
 * **состав**: жанровая часть на месте, общий хвост (сенсорика, реальное время,
 * анти-утечка, разметка) доехал из composer'а, а JSON-контракты остались
 * дословно базовыми — схема ответа не зависит от жанра.
 */
const AGENTS = ['writer', 'continuityChecker', 'critic'] as const;

describe('жанровые наборы промптов', () => {
  it('версия есть у каждого набора', () => {
    expect(GENRE_SET_IDS.length).toBeGreaterThanOrEqual(15);
    for (const setId of GENRE_SET_IDS) {
      expect(PROMPT_SET_VERSIONS[setId]).toBeGreaterThanOrEqual(1);
    }
  });

  it.each(GENRE_SET_IDS)('«%s»: три текста и три температуры', setId => {
    const texts = GENRE_SET_PROMPTS[setId];
    const temps = GENRE_SET_TEMPERATURES[setId];
    for (const agentId of AGENTS) {
      expect(texts[agentId].trim().length).toBeGreaterThan(200);
      expect(temps[agentId]).toBeGreaterThanOrEqual(0);
      expect(temps[agentId]).toBeLessThanOrEqual(1);
      // Набор считается «своим» только если реестр действительно подменил текст.
      expect(promptSetHasOverride(setId, agentId)).toBe(true);
      expect(getPromptSetDefaults(setId)[agentId].systemPrompt).toBe(texts[agentId]);
    }
  });

  it.each(GENRE_SET_IDS)('«%s»: каркас разделов на месте', setId => {
    for (const agentId of AGENTS) {
      const text = GENRE_SET_PROMPTS[setId][agentId];
      expect(text, `${setId}/${agentId}: нет роли`).toContain('[РОЛЬ]');
      expect(text, `${setId}/${agentId}: нет правил`).toContain('[ЖЁСТКИЕ ПРАВИЛА]');
      expect(text, `${setId}/${agentId}: нет формата`).toContain('[ФОРМАТ ВЫВОДА]');
    }
  });

  it.each(GENRE_SET_IDS)('«%s»: system статичен — без плейсхолдеров', setId => {
    for (const agentId of AGENTS) {
      expect(GENRE_SET_PROMPTS[setId][agentId]).not.toContain('{{');
    }
  });

  it.each(GENRE_SET_IDS)('«%s»: писатель получил общий хвост ядра', setId => {
    const writer = GENRE_SET_PROMPTS[setId].writer;
    // Сенсорная деталь и правило реального времени — из ядра, не из жанра.
    // Квоты «не меньше двух ощущений» быть не должно: деталь — критерий.
    expect(writer).toContain('Сенсорная деталь');
    expect(demandsSensoryQuota(writer)).toBe(false);
    expect(writer).toContain('ретроспективный пересказ');
    // Анти-утечка из few-shot примеров.
    expect(writer).toContain('не переноси из него слова, имена и факты');
    // Разметка автора и объём — тоже общие.
    expect(writer).toContain('Авторская разметка');
    expect(writer).toContain('ЦЕЛЕВЫЕ ОРИЕНТИРЫ');
  });

  it.each(GENRE_SET_IDS)('«%s»: JSON-контракты дословно базовые', setId => {
    const { continuityChecker, critic } = GENRE_SET_PROMPTS[setId];
    // Контракт схемы не зависит от жанра: жанр меняет фокус, а не ключи.
    expect(continuityChecker).toContain(CONTINUITY_FORMAT_BLOCK);
    expect(critic).toContain(CRITIC_FORMAT_BLOCK);
  });

  /**
   * План главы в критике жанрового набора — тот же контракт, что в базе.
   *
   * Без него все наборы получали блок `[ПЛАН ГЛАВЫ]` в задании (он общий
   * для всех: `requiredBlocks` контракта агента) и не имели поля, куда записать
   * невыполненное обязательство, — план-дыры молча не доезжали до паспорта правок.
   */
  it.each(GENRE_SET_IDS)('«%s»: критик сверяет текст с планом главы', setId => {
    const critic = GENRE_SET_PROMPTS[setId].critic;

    expect(critic).toContain('[ПЛАН ГЛАВЫ]');
    expect(critic).toContain('planCompliance');
  });

  it.each(GENRE_SET_IDS)('«%s»: объём идёт после формата вывода', setId => {
    const { continuityChecker, critic } = GENRE_SET_PROMPTS[setId];
    for (const text of [continuityChecker, critic]) {
      expect(text.indexOf('[ОБЪЁМ]')).toBeGreaterThan(text.indexOf('[ФОРМАТ ВЫВОДА]'));
    }
  });

  it.each(GENRE_SET_IDS)('«%s»: жанровый текст отличается от базового', setId => {
    const base = getPromptSetDefaults('base');
    expect(GENRE_SET_PROMPTS[setId].writer).not.toBe(base.writer.systemPrompt);
    expect(GENRE_SET_PROMPTS[setId].critic).not.toBe(base.critic.systemPrompt);
  });

  it.each(GENRE_SET_IDS)('«%s»: остальные агенты наследуют базовые тексты', setId => {
    const base = getPromptSetDefaults('base');
    const set = getPromptSetDefaults(setId);
    for (const agentId of ['editor', 'outliner', 'reviser', 'entityExtractor'] as const) {
      expect(set[agentId].systemPrompt).toBe(base[agentId].systemPrompt);
      expect(promptSetHasOverride(setId, agentId)).toBe(false);
    }
  });
});
