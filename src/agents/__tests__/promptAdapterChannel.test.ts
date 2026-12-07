import { describe, expect, it } from 'vitest';
import {
  buildPromptAdapterExternalPrompt,
  filterAdaptableAgents,
  parseAdaptedPromptsText,
  PROMPT_ADAPTER_BLOCKED_REASON,
} from '../runner';
import type { AgentConfig } from '../../types/agent';
import { makeAgentConfig, makeBook } from '../../test/factories';

/**
 * «Адаптер промптов» в режиме внешнего чата.
 *
 * Путь через чат — не второй алгоритм: тот же билдер промпта, та же схема
 * ответа и тот же фильтр усечённых промптов. Тест держит паритет и отбраковку:
 * короткий ответ модели не должен затирать рабочий `systemPromptOverride`.
 */
function agent(id: string, name: string, length = 200): AgentConfig {
  return makeAgentConfig({ id, name, systemPrompt: 'п'.repeat(length) });
}

// Книга без глав: адаптер собирает промпт из стиля и замысла, структура ему не нужна.
const book = makeBook({
  title: 'Тихий город',
  genre: 'Художественная литература',
  synopsis: 'Следователь возвращается в город, где вырос.',
  styleConfig: { selectedAuthors: [], selectedGenres: ['детектив'] },
  chapters: [],
  generationConfig: {
    steps: ['plan', 'text'],
    targetChapterCount: 3,
    pauseBetweenChapters: true,
  },
});

const writer = agent('writer', 'Писатель');
const outliner = agent('outliner', 'Архитектор книги');

describe('parseAdaptedPromptsText', () => {
  it('принимает полный ответ и оставляет промпты сопоставимой длины', () => {
    const result = parseAdaptedPromptsText(
      JSON.stringify({
        writer: { systemPrompt: 'т'.repeat(220) },
        outliner: { systemPrompt: 'а'.repeat(220) },
      }),
      [writer, outliner]
    );

    expect(Object.keys(result).sort()).toEqual(['outliner', 'writer']);
    expect(result.writer.systemPrompt).toHaveLength(220);
  });

  it('собирает промпт из правок в ответе чата', () => {
    const source =
      'Правило первое: держи тон. ' + 'Далее — требования к прозе и диалогам. '.repeat(8);
    const withSource = makeAgentConfig({ id: 'writer', name: 'Писатель', systemPrompt: source });

    const result = parseAdaptedPromptsText(
      JSON.stringify({
        writer: {
          edits: [
            {
              find: 'Правило первое: держи тон.',
              replace: 'Правило первое: держи сухой тон и не сентиментальничай.',
            },
          ],
        },
      }),
      [withSource]
    );

    expect(result.writer.mode).toBe('patched');
    expect(result.writer.systemPrompt).toContain('держи сухой тон');
  });

  it('отбрасывает усечённые промпты — иначе рабочий промпт затрётся', () => {
    const result = parseAdaptedPromptsText(
      JSON.stringify({ writer: { systemPrompt: 'обрыв' } }),
      [writer, outliner]
    );
    expect(result).toEqual({});
  });

  it('битый и пустой ответ — пустой результат, а не исключение', () => {
    expect(parseAdaptedPromptsText('', [writer])).toEqual({});
    expect(parseAdaptedPromptsText('не json', [writer])).toEqual({});
    expect(parseAdaptedPromptsText('{"writer":{}}', [writer])).toEqual({});
  });

  it('агенты со строгой схемой не адаптируются ни в одном канале', () => {
    const strict = agent('entityExtractor', 'Хранитель мира');
    const result = parseAdaptedPromptsText(
      JSON.stringify({ entityExtractor: { systemPrompt: 'х'.repeat(220) } }),
      [strict]
    );
    expect(result).toEqual({});
    expect(filterAdaptableAgents([strict])).toEqual([]);
  });
});

describe('buildPromptAdapterExternalPrompt', () => {
  it('собирает промпт из тех же агентов, что уходят в API', () => {
    const external = buildPromptAdapterExternalPrompt(book, [writer, outliner]);
    expect(external.agentId).toBe('promptAdapter');
    expect(external.userPrompt).toContain('Писатель');
    expect(external.userPrompt).toContain('Тихий город');
  });

  it('режим правок по умолчанию, полный текст — по выбору', () => {
    expect(buildPromptAdapterExternalPrompt(book, [writer]).userPrompt).toContain('"edits"');
    expect(
      buildPromptAdapterExternalPrompt(book, [writer], { patchMode: false }).userPrompt
    ).toContain('полный обновлённый systemPrompt');
  });

  it('причина запрета адаптации названа в одном месте', () => {
    expect(PROMPT_ADAPTER_BLOCKED_REASON).toContain('сборника');
  });
});
