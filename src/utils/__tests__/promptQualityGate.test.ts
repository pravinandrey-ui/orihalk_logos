import { describe, it, expect } from 'vitest';
import { auditPromptQuality, findPlaceholderAgents } from '../promptQualityGate';
import { getPromptSetDefaults } from '../../agents/prompts/sets';
import type { AgentConfig, AgentId } from '../../types/agent';

/**
 * Quality Gate промптов.
 *
 * Каждый пункт обязан ловить **свою** регрессию: подменённый промпт без
 * анти-утечки, чужой формат патчей, плейсхолдер в дефолтном наборе. Проверки
 * ничего не блокируют, поэтому проверяем именно «что подсветилось», а не факт
 * исключения.
 */
const base = getPromptSetDefaults('base');

function withPrompt(agentId: AgentId, systemPrompt: string): Record<AgentId, AgentConfig> {
  return { ...base, [agentId]: { ...base[agentId], systemPrompt } };
}

function status(configs: Record<AgentId, AgentConfig>, id: string): boolean {
  const issue = auditPromptQuality(configs, null).find(item => item.id === id);
  expect(issue, `пункт ${id} отсутствует`).toBeDefined();
  return issue!.ok;
}

describe('auditPromptQuality', () => {
  it('на дефолтном наборе все пункты в порядке', () => {
    const issues = auditPromptQuality(base, null);
    expect(issues).toHaveLength(7);
    for (const issue of issues) {
      expect(issue.label.trim().length).toBeGreaterThan(0);
      expect(issue.hint.trim().length).toBeGreaterThan(0);
      expect(issue.ok, `${issue.id}: ${issue.hint}`).toBe(true);
    }
  });

  it('подменённый текст писателя без сенсорики ловится', () => {
    const configs = withPrompt('writer', 'Ты — писатель. Пиши красиво и ровно по плану.');
    expect(status(configs, 'sensory-anchors')).toBe(false);
    expect(status(configs, 'real-time')).toBe(false);
    expect(status(configs, 'markup-preserved')).toBe(false);
  });

  it('квота в тексте писателя — провал, а не успех', () => {
    // Старое правило «не меньше двух» — это норма, которую модель добирает.
    const configs = withPrompt(
      'writer',
      `${base.writer.systemPrompt}\nВ каждой ключевой сцене — не меньше двух невизуальных ощущений (звук, запах).`
    );
    expect(status(configs, 'sensory-anchors')).toBe(false);
  });

  it('правка автора, вернувшая квоту, подсвечивается с советом', () => {
    // Старая книга: в правке автора осталось требование минимума. Дефолты
    // новые, а сохранённая правка честно подсвечена — молчаливой порчи нет.
    const configs = withPrompt(
      'writer',
      base.writer.systemPrompt.replace(
        'Сенсорная деталь — инструмент, а не квота.',
        'Сенсорные якоря: не меньше двух невизуальных ощущений на сцену.'
      )
    );
    const issue = auditPromptQuality(configs, null).find(item => item.id === 'sensory-anchors');
    expect(issue?.ok).toBe(false);
    expect(issue?.hint).toContain('Уберите требование минимума');
  });

  it('требование «добавь невизуальные ощущения» в редакторе — тоже провал', () => {
    const configs = withPrompt(
      'editor',
      `${base.editor.systemPrompt}\nГде сцена идёт в реальном времени, добавь невизуальные ощущения (звук, запах).`
    );
    expect(status(configs, 'sensory-anchors')).toBe(false);
  });

  it('патчи в чужом формате SEARCH/REPLACE ловятся', () => {
    const configs = withPrompt(
      'reviser',
      'Правь главу блоками:\n<<<<<<< SEARCH\nстарый текст\n=======\nновый текст\n>>>>>>> REPLACE'
    );
    expect(status(configs, 'reviser-patches')).toBe(false);
  });

  it('пропавшая анти-утечка из примеров ловится', () => {
    // Образец задаёт приём: без правила слова примера переезжают в главу.
    const configs = withPrompt('reviser', `${base.reviser.systemPrompt}\nПравь по смыслу.`);
    expect(status(configs, 'example-leak')).toBe(true);

    const leaked = withPrompt('reviser', 'Правь главу: переписывай фразы, сохраняя смысл.');
    expect(status(leaked, 'example-leak')).toBe(false);
  });

  it('контракт схемы без sourceQuote ловится', () => {
    const configs = withPrompt(
      'entityExtractor',
      'Верни JSON: {"characters": [{"name": "Имя"}]}'
    );
    expect(status(configs, 'json-contracts')).toBe(false);
  });

  it('плейсхолдер в дефолтном наборе — ошибка, в правке автора — нет', () => {
    expect(findPlaceholderAgents(base)).toEqual([]);
    expect(
      findPlaceholderAgents({ writer: { systemPrompt: 'Объём: {{chapterWords}} слов.' } })
    ).toEqual(['writer']);

    // Своя правка с плейсхолдером: рендерер их подставляет, пункт не падает.
    const overridden = withPrompt('writer', `${base.writer.systemPrompt}\nГлава: {{chapterTitle}}.`);
    expect(status(overridden, 'static-system')).toBe(true);
  });

  it('набор книги берётся из книги, а не из дефолта', () => {
    const book = { kind: 'collection' as const };
    const collection = getPromptSetDefaults('collection');
    const issues = auditPromptQuality(collection, book);
    expect(issues.every(issue => issue.ok)).toBe(true);
  });

  it('подсказка каждого пункта уводит к агенту', () => {
    const agentIds = auditPromptQuality(base, null).map(issue => issue.agentId);
    for (const agentId of agentIds) {
      expect(base[agentId], `агент ${agentId} есть в наборе`).toBeDefined();
    }
  });
});
