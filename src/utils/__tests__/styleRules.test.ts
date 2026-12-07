import { describe, it, expect } from 'vitest';
import {
  STYLE_AVOID_MAX,
  STYLE_RULES_MAX,
  STYLE_RULE_MAX,
  STYLE_VARIANCE_IDS,
} from '../../types/styleFeedback';
import {
  hasStyleRule,
  mergeStyleRule,
  mergeStyleRules,
  normalizeStyleRule,
  normalizeStyleRules,
  normalizeStyleVariance,
  renderStyleRulesBlock,
  styleRuleKey,
  styleVarianceInstruction,
} from '../styleRules';

describe('normalizeStyleRule', () => {
  it('снимает маркеры списка и схлопывает пробелы', () => {
    expect(normalizeStyleRule('  -   держи   темп  ')).toBe('держи темп');
    expect(normalizeStyleRule('1. Держи темп')).toBe('Держи темп');
  });

  it('обрезает длинный пункт по слову с многоточием', () => {
    const rule = normalizeStyleRule('слово '.repeat(100));
    expect(rule.length).toBeLessThanOrEqual(STYLE_RULE_MAX);
    expect(rule.endsWith('…')).toBe(true);
  });

  it('пустой пункт не превращается в правило', () => {
    expect(normalizeStyleRule('   -  ')).toBe('');
  });
});

describe('mergeStyleRule', () => {
  it('дедупит по нормализованному ключу: регистр и пунктуация не важны', () => {
    const merged = mergeStyleRule(['Держи темп сцены'], 'держи темп сцены!');
    expect(merged).toEqual(['Держи темп сцены']);
    expect(styleRuleKey('Держи темп сцены!')).toBe(styleRuleKey('держи  темп сцены'));
  });

  it('держит потолок правил книги', () => {
    const existing = Array.from({ length: STYLE_RULES_MAX }, (_, i) => `правило ${i}`);
    expect(mergeStyleRule(existing, 'тринадцатое правило')).toHaveLength(STYLE_RULES_MAX);
    expect(mergeStyleRule(existing, 'тринадцатое правило')).not.toContain('тринадцатое правило');
  });

  it('держит потолок «избегать» отдельно', () => {
    const existing = Array.from({ length: STYLE_AVOID_MAX }, (_, i) => `штамп ${i}`);
    expect(mergeStyleRules(existing, ['новый штамп'], STYLE_AVOID_MAX)).toHaveLength(STYLE_AVOID_MAX);
  });

  it('набор применяется одной записью, без повторов между старым и новым', () => {
    const merged = mergeStyleRules(['Держи темп'], ['держи темп', 'Меньше пафоса'], STYLE_RULES_MAX);
    expect(merged).toEqual(['Держи темп', 'Меньше пафоса']);
  });

  it('hasStyleRule узнаёт уже записанное правило', () => {
    expect(hasStyleRule(['Держи темп'], 'держи   темп!')).toBe(true);
    expect(hasStyleRule(['Держи темп'], 'Меньше пафоса')).toBe(false);
  });

  it('normalizeStyleRules выкидывает пустые пункты', () => {
    expect(normalizeStyleRules(['', '  ', 'Держи темп'], STYLE_RULES_MAX)).toEqual(['Держи темп']);
  });
});

describe('renderStyleRulesBlock', () => {
  it('без правил не появляется вовсе', () => {
    expect(renderStyleRulesBlock(undefined)).toBe('');
    expect(renderStyleRulesBlock({ styleRules: [], styleAvoid: [] })).toBe('');
  });

  it('рендерит оба раздела с заголовками', () => {
    const block = renderStyleRulesBlock({
      styleRules: ['Напряжение через действие'],
      styleAvoid: ['Финал сценой «тьма сгущалась»'],
    });

    expect(block).toContain('[ПРАВИЛА СТИЛЯ КНИГИ]');
    expect(block).toContain('1. Напряжение через действие');
    expect(block).toContain('[ИЗБЕГАТЬ В ЭТОЙ КНИГЕ]');
    expect(block).toContain('- Финал сценой «тьма сгущалась»');
  });

  it('раздел «избегать» не появляется без пунктов', () => {
    const block = renderStyleRulesBlock({ styleRules: ['Держи темп'] });
    expect(block).toContain('[ПРАВИЛА СТИЛЯ КНИГИ]');
    expect(block).not.toContain('[ИЗБЕГАТЬ В ЭТОЙ КНИГЕ]');
  });
});

describe('styleVarianceInstruction', () => {
  it('undefined читается как «сбалансированно»', () => {
    expect(normalizeStyleVariance(undefined)).toBe('balanced');
    expect(styleVarianceInstruction(undefined)).toContain('Сбалансированно');
  });

  it('каждый режим назван и объяснён', () => {
    for (const mode of STYLE_VARIANCE_IDS) {
      const instruction = styleVarianceInstruction(mode);
      expect(instruction).toContain('Гибкость манеры:');
      expect(instruction).toContain(
        mode === 'strict' ? 'буквально' : mode === 'balanced' ? 'ориентир' : 'вкус'
      );
    }
  });

  it('во всех режимах запрещает менять точку зрения и тональность', () => {
    for (const mode of STYLE_VARIANCE_IDS) {
      const instruction = styleVarianceInstruction(mode);
      expect(instruction).toContain('Точку зрения и тональность не меняй');
    }
  });

  it('неизвестный режим не ломает промпт', () => {
    expect(normalizeStyleVariance('как-нибудь')).toBe('balanced');
  });
});
