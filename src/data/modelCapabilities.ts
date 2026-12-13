import { LLMProvider } from '../types/api';

type ModelKind = 'chat' | 'reasoner';

interface ModelCapabilities {
  /** Тип модели: обычная диалоговая или reasoning-модель */
  kind: ModelKind;
  /** Поддерживает ли модель режим response_format: json_object */
  supportsJsonMode: boolean;
  /** Учитывает ли модель параметр temperature */
  supportsTemperature: boolean;
}

const DEFAULT_CAPABILITIES: ModelCapabilities = {
  kind: 'chat',
  supportsJsonMode: true,
  supportsTemperature: true,
};

/**
 * Правила возможностей моделей. Первое совпадение выигрывает.
 * Reasoning-модели (DeepSeek-R1, OpenAI o1/o3) не поддерживают JSON-режим
 * и игнорируют temperature, поэтому для них нужен «мягкий» режим.
 */
const CAPABILITY_RULES: Array<{
  match: (provider: LLMProvider, model: string) => boolean;
  capabilities: ModelCapabilities;
}> = [
  {
    // DeepSeek-R1 (deepseek-reasoner): нет response_format и temperature
    match: (provider, model) => provider === 'deepseek' && model.includes('reasoner'),
    capabilities: { kind: 'reasoner', supportsJsonMode: false, supportsTemperature: false },
  },
  {
    // OpenAI o1 / o3 / o4-mini и производные
    match: (_provider, model) => /(^|[/-])(o1|o3|o4)(-|$|\/)/.test(model) || model.includes('o1-') || model.includes('o3-'),
    capabilities: { kind: 'reasoner', supportsJsonMode: false, supportsTemperature: false },
  },
  {
    // Общие reasoner-варианты в каталогах (например, deepseek/deepseek-r1:free)
    match: (_provider, model) => /(^|[/:-])(r1|reasoner|reasoning)([:/-]|$)/.test(model),
    capabilities: { kind: 'reasoner', supportsJsonMode: false, supportsTemperature: false },
  },
];

export function getModelCapabilities(provider: LLMProvider, model: string): ModelCapabilities {
  const target = (model || '').toLowerCase();
  for (const rule of CAPABILITY_RULES) {
    if (rule.match(provider, target)) {
      return { ...rule.capabilities };
    }
  }
  return { ...DEFAULT_CAPABILITIES };
}

export function isReasonerModel(provider: LLMProvider, model: string): boolean {
  return getModelCapabilities(provider, model).kind === 'reasoner';
}
