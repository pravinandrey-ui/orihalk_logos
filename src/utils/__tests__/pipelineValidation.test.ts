import { describe, it, expect } from 'vitest';
import { validatePipeline } from '../pipelineValidation';
import type { AgentConfig } from '../../types/agent';
import type { Book } from '../../types/book';
import type { PipelineStage } from '../../types/pipeline';

function stage(partial: Partial<PipelineStage> & { id: string; agentId: string }): PipelineStage {
  return {
    kind: 'prose',
    label: 'Этап',
    icon: 'pen',
    enabled: true,
    ...partial,
  } as PipelineStage;
}

function config(partial: Partial<AgentConfig> & { id: string }): AgentConfig {
  return {
    name: partial.id,
    role: 'Роль',
    description: '',
    responseFormat: 'text',
    systemPrompt: 'Ты полезный ассистент.',
    temperature: 0.7,
    builtIn: true,
    inputMode: 'context',
    ...partial,
  } as AgentConfig;
}

const configs: Record<string, AgentConfig> = {
  writer: config({ id: 'writer', responseFormat: 'text' }),
  outliner: config({ id: 'outliner', responseFormat: 'text' }),
  entityExtractor: config({ id: 'entityExtractor', responseFormat: 'json' }),
  critic: config({ id: 'critic', responseFormat: 'json' }),
  editor: config({ id: 'editor', responseFormat: 'text' }),
  reviser: config({ id: 'reviser', responseFormat: 'text' }),
  customText: config({ id: 'customText', builtIn: false, responseFormat: 'text' }),
  customJson: config({ id: 'customJson', builtIn: false, responseFormat: 'json' }),
  customJsonSchema: config({
    id: 'customJsonSchema',
    builtIn: false,
    responseFormat: 'json',
    schemaId: 'critique',
  }),
};

function codes(stages: PipelineStage[], book?: Book | null) {
  return validatePipeline(stages, configs, book).issues.map(issue => issue.code);
}

const healthy: PipelineStage[] = [
  stage({ id: 'p', agentId: 'outliner', kind: 'plan', label: 'План' }),
  stage({ id: 't', agentId: 'writer', kind: 'prose', label: 'Текст' }),
  stage({ id: 'w', agentId: 'entityExtractor', kind: 'world', label: 'Мир' }),
];

describe('validatePipeline', () => {
  it('accepts a coherent pipeline', () => {
    const health = validatePipeline(healthy, configs);
    expect(health.ok).toBe(true);
    expect(health.errors).toBe(0);
  });

  it('reports a deleted agent as an error, not a crash', () => {
    const health = validatePipeline(
      [...healthy, stage({ id: 'x', agentId: 'ghost', kind: 'analysis', label: 'Анализ' })],
      configs
    );
    expect(health.issues.map(i => i.code)).toContain('agent-missing');
    expect(health.errors).toBeGreaterThan(0);
  });

  it('rejects a text agent on the world stage', () => {
    expect(
      codes([...healthy.slice(0, 2), stage({ id: 'w', agentId: 'writer', kind: 'world', label: 'Мир' })])
    ).toContain('kind-format-mismatch');
  });

  it('rejects a JSON agent on prose and revision', () => {
    expect(codes([...healthy, stage({ id: 'r', agentId: 'critic', kind: 'revision', label: 'Рев.' })])).toContain(
      'kind-format-mismatch'
    );
  });

  it('warns when a custom analysis agent cannot see the chapter text', () => {
    const issue = validatePipeline(
      [...healthy, stage({ id: 'a', agentId: 'customText', kind: 'analysis', label: 'Анализ' })],
      configs
    ).issues.find(i => i.code === 'input-mode-gap');
    expect(issue?.severity).toBe('error');
  });

  it('flags a pipeline without a prose stage', () => {
    expect(codes([healthy[0]])).toContain('no-prose-stage');
  });

  it('rejects writing without a plan stage — the truncated series path', () => {
    const text = healthy.find(stage => stage.kind === 'prose')!;
    const world = healthy.find(stage => stage.kind === 'world')!;
    const issue = validatePipeline([text, world], configs).issues.find(
      item => item.code === 'no-plan-stage'
    );
    expect(issue?.severity).toBe('warning');
    // «Я пишу сам» без прозы остаётся легальным контуром помощников.
    const analysis = healthy.find(stage => stage.kind === 'analysis');
    expect(codes(analysis ? [analysis] : [])).not.toContain('no-plan-stage');
  });

  it('warns about plan after prose and world before the text-changing stage', () => {
    const issueCodes = codes([
      stage({ id: 't', agentId: 'writer', kind: 'prose', label: 'Текст' }),
      stage({ id: 'p', agentId: 'outliner', kind: 'plan', label: 'План' }),
      stage({ id: 'w', agentId: 'entityExtractor', kind: 'world', label: 'Мир' }),
      stage({ id: 'r', agentId: 'reviser', kind: 'revision', label: 'Ревизия' }),
    ]);
    expect(issueCodes).toContain('plan-after-prose');
    expect(issueCodes).toContain('world-before-revision');
  });

  // «Редактура» и «Ревизия» делят `kind: 'revision'`: проверка «первой ревизии»
  // путала их и требовала невозможного — совет совпадал с условием.
  it('measures the world stage against the last revision, not the first', () => {
    const worldBetween = codes([
      stage({ id: 't', agentId: 'writer', kind: 'prose', label: 'Текст' }),
      stage({ id: 'e', agentId: 'editor', kind: 'revision', label: 'Редактура' }),
      stage({ id: 'w', agentId: 'entityExtractor', kind: 'world', label: 'Мир' }),
      stage({ id: 'r', agentId: 'reviser', kind: 'revision', label: 'Ревизия' }),
    ]);
    expect(worldBetween).toContain('world-before-revision');

    const worldLast = codes([
      stage({ id: 't', agentId: 'writer', kind: 'prose', label: 'Текст' }),
      stage({ id: 'e', agentId: 'editor', kind: 'revision', label: 'Редактура' }),
      stage({ id: 'r', agentId: 'reviser', kind: 'revision', label: 'Ревизия' }),
      stage({ id: 'w', agentId: 'entityExtractor', kind: 'world', label: 'Мир' }),
    ]);
    expect(worldLast).not.toContain('world-before-revision');
  });

  // Редактура — чистовая полировка: если она раньше ревизии, правки по
  // замечаниям затирают её. Порядок встроенных пресетов — редактура последней.
  it('warns when the editor runs before the reviser', () => {
    const issueCodes = codes([
      stage({ id: 't', agentId: 'writer', kind: 'prose', label: 'Текст' }),
      stage({ id: 'e', agentId: 'editor', kind: 'revision', label: 'Редактура' }),
      stage({ id: 'r', agentId: 'reviser', kind: 'revision', label: 'Ревизия' }),
      stage({ id: 'w', agentId: 'entityExtractor', kind: 'world', label: 'Мир' }),
    ]);
    expect(issueCodes).toContain('editor-before-revision');

    const correctOrder = codes([
      stage({ id: 't', agentId: 'writer', kind: 'prose', label: 'Текст' }),
      stage({ id: 'r', agentId: 'reviser', kind: 'revision', label: 'Ревизия' }),
      stage({ id: 'e', agentId: 'editor', kind: 'revision', label: 'Редактура' }),
      stage({ id: 'w', agentId: 'entityExtractor', kind: 'world', label: 'Мир' }),
    ]);
    expect(correctOrder).not.toContain('editor-before-revision');
    expect(correctOrder).not.toContain('world-before-revision');
  });

  it('warns when the book keeps a legacy run channel that overrides stage modes', () => {
    const book = { generationConfig: { channel: 'external' } } as unknown as Book;
    const issue = validatePipeline(healthy, configs, book).issues.find(
      i => i.code === 'run-channel-overrides-stages'
    );
    expect(issue?.severity).toBe('warning');
    expect(issue?.message).toContain('Внешний чат');
  });

  it('warns when revision exists without the world stage', () => {
    expect(
      codes([...healthy.slice(0, 2), stage({ id: 'r', agentId: 'reviser', kind: 'revision', label: 'Рев.' })])
    ).toContain('world-disabled-revision');
  });

  it('warns about a duplicated agent', () => {
    expect(
      codes([...healthy, stage({ id: 't2', agentId: 'writer', kind: 'prose', label: 'Текст 2' })])
    ).toContain('duplicate-agent');
  });

  it('warns about unknown placeholders and empty prompts', () => {
    const withPrompt = validatePipeline(
      [
        stage({
          id: 't',
          agentId: 'customText',
          kind: 'prose',
          label: 'Текст',
          systemPromptOverride: 'Объём: {{chapterWords}} {{noSuchVariable}}',
        }),
      ],
      configs
    ).issues.map(i => i.code);
    expect(withPrompt).toContain('unknown-placeholder');
  });

  it('marks a custom JSON agent outside the world stage as info only', () => {
    const health = validatePipeline(
      [
        ...healthy,
        stage({ id: 'a', agentId: 'customJson', kind: 'analysis', label: 'Анализ', inputModeGap: true } as never),
      ],
      configs
    );
    const info = health.issues.find(i => i.code === 'custom-json-no-schema');
    expect(info?.severity).toBe('info');
  });

  it('молчит про схему, если она выбрана: подсказка — по факту данных', () => {
    const health = validatePipeline(
      [
        ...healthy,
        stage({ id: 'a', agentId: 'customJsonSchema', kind: 'analysis', label: 'Анализ' }),
      ],
      configs
    );
    expect(health.issues.map(i => i.code)).not.toContain('custom-json-no-schema');
  });

  it('предупреждает о схеме на ревизии: без текста правки этап остановится', () => {
    const health = validatePipeline(
      [
        stage({ id: 'p', agentId: 'outliner', kind: 'plan', label: 'План' }),
        stage({ id: 't', agentId: 'writer', kind: 'prose', label: 'Текст' }),
        stage({ id: 'r', agentId: 'customJsonSchema', kind: 'revision', label: 'Ревизия' }),
        stage({ id: 'w', agentId: 'entityExtractor', kind: 'world', label: 'Мир' }),
      ],
      configs
    );

    const info = health.issues.find(i => i.code === 'custom-schema-on-revision');
    expect(info?.severity).toBe('info');
    // Свой агент со схемой теперь может править текст: жёсткая ошибка формата
    // осталась только у встроенных JSON-агентов (см. соседний кейс с `critic`).
    expect(health.issues.map(i => i.code)).not.toContain('kind-format-mismatch');
  });

  it('never blocks: issues are returned without throwing', () => {
    const health = validatePipeline([], configs);
    expect(Array.isArray(health.issues)).toBe(true);
  });
});

describe('маршрут модели этапа', () => {
  const withRoute = (
    model?: PipelineStage['model'],
    fallbackModel?: PipelineStage['fallbackModel']
  ): PipelineStage =>
    stage({ id: 'w', agentId: 'entityExtractor', kind: 'world', label: 'Мир', model, fallbackModel });

  const pipeline = (model?: PipelineStage['model'], fallbackModel?: PipelineStage['fallbackModel']) => [
    healthy[0],
    healthy[1],
    withRoute(model, fallbackModel),
  ];

  it('предупреждает, что этап уйдёт в чат: локальная модель не указана', () => {
    const health = validatePipeline(pipeline({ provider: 'local' }), configs, null, undefined, {
      hasCredentials: () => false,
    });
    const issue = health.issues.find(i => i.code === 'stage-model-unavailable');
    expect(issue?.severity).toBe('warning');
    expect(issue?.message).toContain('локальной LLM');
    expect(issue?.message).toContain('уйдёт во внешний чат');
    expect(issue?.stageId).toBe('w');
  });

  it('предупреждает, что у провайдера нет ключа (в том числе для резерва)', () => {
    const health = validatePipeline(
      pipeline({ provider: 'deepseek', model: 'deepseek-chat' }, { provider: 'openrouter' }),
      configs,
      null,
      undefined,
      { hasCredentials: () => false }
    );
    const issues = health.issues.filter(i => i.code === 'stage-model-unavailable');
    expect(issues).toHaveLength(2);
    expect(issues.some(i => i.message.includes('нет ключа для резерва'))).toBe(true);
  });

  it('молчит, когда выбранная модель доступна', () => {
    const health = validatePipeline(
      pipeline({ provider: 'local', model: 'qwen2.5:7b' }, { provider: 'openrouter', model: 'x' }),
      configs,
      null,
      undefined,
      { hasCredentials: () => true }
    );
    expect(health.issues.map(i => i.code)).not.toContain('stage-model-unavailable');
  });

  it('предупреждает, когда резерв совпадает с основной моделью', () => {
    const health = validatePipeline(
      pipeline({ provider: 'local', model: 'qwen2.5:7b' }, { provider: 'local', model: 'qwen2.5:7b' }),
      configs,
      null,
      undefined,
      { hasCredentials: () => true }
    );
    const issue = health.issues.find(i => i.code === 'stage-model-same-as-fallback');
    expect(issue?.severity).toBe('warning');
    expect(issue?.message).toContain('резерв не сработает');
  });

  it('не предупреждает о совпадении, когда модели разные', () => {
    const health = validatePipeline(
      pipeline({ provider: 'local', model: 'qwen2.5:7b' }, { provider: 'openrouter', model: 'x' }),
      configs,
      null,
      undefined,
      { hasCredentials: () => true }
    );
    expect(health.issues.map(i => i.code)).not.toContain('stage-model-same-as-fallback');
  });

  it('ловит все выключенные этапы и два «Текста»', () => {
    expect(
      codes([
        stage({ id: 'p', agentId: 'outliner', kind: 'plan', label: 'План', enabled: false }),
        stage({ id: 't', agentId: 'writer', kind: 'prose', label: 'Текст', enabled: false }),
      ])
    ).toContain('all-stages-disabled');

    expect(
      codes([
        ...healthy,
        stage({ id: 't2', agentId: 'writer', kind: 'prose', label: 'Текст 2' }),
      ])
    ).toContain('multiple-prose-stages');
  });

  it('предупреждает о работе до текста', () => {
    expect(
      codes([
        stage({ id: 'a', agentId: 'critic', kind: 'analysis', label: 'Анализ' }),
        ...healthy,
      ])
    ).toContain('work-before-prose');
  });
});
