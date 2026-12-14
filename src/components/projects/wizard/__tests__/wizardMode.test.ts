import { describe, expect, it } from 'vitest';
import {
  FULL_STORY_STEPS,
  WIZARD_MODES,
  modeToSteps,
  stepsForKind,
  stepsToMode,
} from '../wizardMode';
import { orderWizardSteps } from '../../setupWizardConfig';

/** Стартовый состав этапов: полный контур «ИИ пишет» для всех новых проектов. */
describe('modeToSteps', () => {
  it('«ИИ пишет» даёт полный контур: план, текст, критика, ревизия, мир', () => {
    expect(modeToSteps('ai')).toEqual(['plan', 'text', 'critique', 'revision', 'world']);
  });

  it('«Мир» в полном контуре последний, от любого порядка входа', () => {
    const full = modeToSteps('ai');
    expect(full[full.length - 1]).toBe('world');
    expect(orderWizardSteps([...full].reverse())).toEqual(full);
  });

  it('возвращается копия: правка списка не меняет дефолт и плитку режима', () => {
    const steps = modeToSteps('ai');
    steps.pop();
    expect(FULL_STORY_STEPS).toEqual(['plan', 'text', 'critique', 'revision', 'world']);
    expect(WIZARD_MODES.find(mode => mode.id === 'ai')?.steps).toEqual(FULL_STORY_STEPS);
    expect(modeToSteps('ai')).toEqual(FULL_STORY_STEPS);
  });

  it('явные режимы «Помощники» и «Я пишу сам» не меняются', () => {
    expect(modeToSteps('assist')).toEqual(['plan', 'critique', 'revision', 'world']);
    expect(modeToSteps('self')).toEqual(['world']);
  });
});

/** Тип больше не задаёт короткий контур. */
describe('stepsForKind', () => {
  it('книга, рассказ и сборник в «ИИ пишет» стартуют с полного контура', () => {
    for (const kind of ['book', 'story', 'collection'] as const) {
      expect(stepsForKind(kind, 'ai')).toEqual(FULL_STORY_STEPS);
    }
  });

  it('режим сильнее типа: помощники и «я пишу сам» не получают прозу', () => {
    for (const kind of ['book', 'story', 'collection'] as const) {
      expect(stepsForKind(kind, 'assist')).toEqual(modeToSteps('assist'));
      expect(stepsForKind(kind, 'self')).toEqual(['world']);
    }
  });
});

describe('stepsToMode', () => {
  it('полный контур опознаётся как «ИИ пишет»', () => {
    expect(stepsToMode(FULL_STORY_STEPS)).toBe('ai');
  });

  it('старый контур из трёх этапов не выдаёт явный режим', () => {
    expect(stepsToMode(['plan', 'text', 'world'])).toBeNull();
  });
});
