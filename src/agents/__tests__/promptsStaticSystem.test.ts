import { describe, it, expect } from 'vitest';
import { PROMPT_SET_IDS, getPromptSetDefaults, promptSetHasOverride } from '../prompts/sets';
import type { AgentId } from '../../types/agent';

/**
 * Страж «system-промпт статичен».
 *
 * Кэш промптов держится на неизменном префиксе запроса. Пока в system жили
 * `{{chapterWords}}` / `{{chaptersToFinale}}`, каждый прогон главы начинался с
 * нового текста: попаданий в кэш не было, а `contextSession` ещё и заводил новую
 * ветку чата после каждой главы.
 *
 * Правило: дефолтные тексты (`prompts/builtin|meta|sets`) не содержат
 * плейсхолдеров. Всё, что зависит от книги и главы, приезжает блоками задания
 * (`[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]`, `[ДВИЖЕНИЕ К ФИНАЛУ]`, `[ФАКТ КНИГИ]`).
 *
 * Подстановка `{{…}}` осталась для `systemPromptOverride` книги и своих агентов —
 * там автор вправе писать плейсхолдеры сам (`utils/promptVariables.ts`).
 */
describe('дефолтные system-промпты статичны', () => {
  it.each(PROMPT_SET_IDS)('набор «%s» не содержит плейсхолдеров', setId => {
    const defaults = getPromptSetDefaults(setId) as Record<string, { systemPrompt: string }>;
    const offenders = Object.entries(defaults)
      .filter(([, config]) => /\{\{\w+\}\}/.test(config.systemPrompt || ''))
      .map(([agentId]) => agentId);

    expect(offenders, `${setId}: плейсхолдеры в system ломают кэш префикса`).toEqual([]);
  });

  it('набор сборника действительно отличается от базового хотя бы у одного агента', () => {
    const overridden = (Object.keys(getPromptSetDefaults('collection')) as AgentId[]).filter(agentId =>
      promptSetHasOverride('collection', agentId)
    );

    // Без этого стража предыдущий тест однажды «проверит» копию базового набора.
    expect(overridden.length).toBeGreaterThan(0);
  });
});
