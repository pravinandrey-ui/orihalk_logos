import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WIZARD_MODE,
  FULL_STORY_STEPS,
  WIZARD_MODES,
  availableWizardModes,
  modeToSteps,
  stepsForKind,
  stepsToMode,
} from '../wizardMode';
import { orderWizardSteps } from '../../setupWizardConfig';

/** Авторский режим — дефолт мастера, полный контур остаётся явным выбором. */
describe('режимы мастера', () => {
  it('по умолчанию выбран авторский режим «Я пишу сам»', () => {
    expect(DEFAULT_WIZARD_MODE).toBe('self');
    expect(modeToSteps('self')).toEqual(['world']);
  });

  it('три режима названы по плану, рекомендован авторский', () => {
    expect(WIZARD_MODES.map(mode => mode.label)).toEqual([
      'Я пишу сам',
      'Мне помогает ИИ',
      'ИИ пишет',
    ]);
    expect(WIZARD_MODES.find(mode => mode.id === 'self')?.recommended).toBe(true);
    expect(WIZARD_MODES.filter(mode => mode.recommended)).toHaveLength(1);
  });

  it('подсказки объясняют роль ИИ и совпадают с формулировками плана', () => {
    const hints = Object.fromEntries(WIZARD_MODES.map(mode => [mode.id, mode.hint]));
    expect(hints.self).toContain('Пишите своим голосом');
    expect(hints.self).toContain('Используйте ИИ, когда нужен взгляд со стороны');
    expect(hints.self).toContain('Решения и текст остаются за вами');
    expect(hints.assist).toContain('ИИ помогает разработать план');
    expect(hints.assist).toContain('Вы выбираете, какие изменения принять');
    expect(hints.ai).toContain('ИИ создаёт черновик по вашим материалам');
    expect(hints.ai).toContain('требует авторской проверки и редактирования');
  });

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

  it('явные режимы «Мне помогает ИИ» и «Я пишу сам» не меняются', () => {
    expect(modeToSteps('assist')).toEqual(['plan', 'critique', 'revision', 'world']);
    expect(modeToSteps('self')).toEqual(['world']);
  });
});

/** Тип не задаёт контур: режим одинаков для книги, рассказа и сборника. */
describe('stepsForKind', () => {
  it('книга, рассказ и сборник по умолчанию стартуют в «Я пишу сам»', () => {
    for (const kind of ['book', 'story', 'collection'] as const) {
      expect(stepsForKind(kind, DEFAULT_WIZARD_MODE)).toEqual(['world']);
    }
  });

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

describe('availableWizardModes', () => {
  it('с ИИ предлагает все три режима, без ИИ — только авторский', () => {
    expect(availableWizardModes(true)).toEqual(WIZARD_MODES);
    expect(availableWizardModes(false).map(mode => mode.id)).toEqual([DEFAULT_WIZARD_MODE]);
  });

  it('не меняет полный реестр режимов', () => {
    availableWizardModes(false);
    expect(WIZARD_MODES).toHaveLength(3);
  });
});

describe('stepsToMode', () => {
  it('полный контур опознаётся как «ИИ пишет»', () => {
    expect(stepsToMode(FULL_STORY_STEPS)).toBe('ai');
  });

  it('авторский контур опознаётся как «Я пишу сам»', () => {
    expect(stepsToMode(['world'])).toBe('self');
  });

  it('старый контур из трёх этапов не выдаёт явный режим', () => {
    expect(stepsToMode(['plan', 'text', 'world'])).toBeNull();
  });
});
