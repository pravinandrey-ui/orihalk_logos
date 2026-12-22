import { describe, expect, it } from 'vitest';
import {
  STAGE_MODE_PRESETS,
  WIZARD_SELF_STEPS,
  WIZARD_STEPS,
  WIZARD_STEP_ORDER,
  wizardFlowSteps,
  applyStageModePreset,
  canFinishWizard,
  insertBeforeWorld,
  matchStageModePreset,
  mergeGenreStageHint,
  orderWizardSteps,
} from '../setupWizardConfig';
import { modeToSteps } from '../wizard/wizardMode';
import { contourForPromptSet } from '../../../data/genreSets';
import { BUILTIN_PIPELINES } from '../../../data/pipelines';
import type { GenerationStepId } from '../../../types/book';
import type { PipelineStageKind } from '../../../types/pipeline';

describe('шаги мастера', () => {
  it('четыре шага и никакого шага «Токены»', () => {
    expect(WIZARD_STEPS.map(step => step.id)).toEqual(['idea-style', 'scope', 'agents', 'launch']);
  });

  it('авторский режим — один короткий шаг «О книге»', () => {
    expect(WIZARD_SELF_STEPS.map(step => step.id)).toEqual(['about']);
    expect(wizardFlowSteps('self').map(step => step.id)).toEqual(['about']);
    expect(wizardFlowSteps('assist').map(step => step.id)).toEqual([
      'idea-style',
      'scope',
      'agents',
      'launch',
    ]);
    expect(wizardFlowSteps('ai').map(step => step.id)).toEqual([
      'idea-style',
      'scope',
      'agents',
      'launch',
    ]);
  });

  it('порядок этапов заканчивается «Миром»', () => {
    expect(WIZARD_STEP_ORDER[WIZARD_STEP_ORDER.length - 1]).toBe('world');
  });

  it('полный контур «ИИ пишет» уже упорядочен и заканчивается «Миром»', () => {
    const full = modeToSteps('ai');
    expect(full).toEqual(['plan', 'text', 'critique', 'revision', 'world']);
    expect(orderWizardSteps([...full].reverse())).toEqual(full);
    expect(full[full.length - 1]).toBe('world');
  });
});

describe('orderWizardSteps', () => {
  it('ставит «Мир» последним при любом порядке входа', () => {
    expect(orderWizardSteps(['world', 'plan', 'text'])).toEqual(['plan', 'text', 'world']);
    expect(orderWizardSteps(['text', 'world', 'plan'])).toEqual(['plan', 'text', 'world']);
  });

  it('держит встроенный порядок: план → текст → критика → ревизия → мир', () => {
    expect(orderWizardSteps(['revision', 'critique', 'text', 'plan', 'world'])).toEqual([
      'plan',
      'text',
      'critique',
      'revision',
      'world',
    ]);
  });

  it('«Мир» без других этапов не падает и остаётся один', () => {
    expect(orderWizardSteps(['world'])).toEqual(['world']);
    expect(orderWizardSteps([])).toEqual([]);
  });

  it('не теряет шаги и не дублирует их', () => {
    const result = orderWizardSteps(['plan', 'world', 'plan']);
    expect(result).toEqual(['plan', 'world']);
  });
});

describe('insertBeforeWorld', () => {
  const stage = (id: string, kind: PipelineStageKind) => ({ id, kind });

  it('новый этап встаёт перед «Миром», а не после него', () => {
    const list = [stage('plan', 'plan'), stage('world', 'world')];
    const next = insertBeforeWorld(list, stage('my-critic', 'analysis'));

    expect(next.map(item => item.id)).toEqual(['plan', 'my-critic', 'world']);
  });

  it('свои этапы не оказываются после «Мира»', () => {
    const list = [stage('plan', 'plan'), stage('world', 'world')];
    const first = insertBeforeWorld(list, stage('a', 'analysis'));
    const second = insertBeforeWorld(first, stage('b', 'revision'));

    expect(second.map(item => item.id)).toEqual(['plan', 'a', 'b', 'world']);
  });

  it('без «Мира» в списке этап встаёт в конец', () => {
    const list = [stage('plan', 'plan'), stage('text', 'prose')];
    expect(insertBeforeWorld(list, stage('a', 'analysis')).map(item => item.id)).toEqual([
      'plan',
      'text',
      'a',
    ]);
  });

  it('не мутирует исходный список', () => {
    const list = [stage('plan', 'plan'), stage('world', 'world')];
    insertBeforeWorld(list, stage('a', 'analysis'));
    expect(list.map(item => item.id)).toEqual(['plan', 'world']);
  });
});

describe('авторазбор замысла', () => {
  it('текст с метками даёт распознанные компоненты', async () => {
    const { parseCreativeBrief, countRecognizedComponents } = await import(
      '../../../types/creativeBrief'
    );
    const brief = parseCreativeBrief(
      '## КОНФЛИКТ\nМесть за отца\n\n## ФИНАЛ\nГерой прощает'
    );
    expect(countRecognizedComponents(brief)).toBeGreaterThanOrEqual(2);
  });

  it('текст без меток не даёт ни одного компонента — бриф не применяется', async () => {
    const { parseCreativeBrief, countRecognizedComponents } = await import(
      '../../../types/creativeBrief'
    );
    const brief = parseCreativeBrief('Просто поток мыслей без структуры.');
    expect(countRecognizedComponents(brief)).toBe(0);
  });
});

describe('типы шагов', () => {
  it('WIZARD_STEP_ORDER покрывает все шаги пайплайна главы', () => {
    const all: GenerationStepId[] = ['plan', 'text', 'critique', 'revision', 'world'];
    expect([...WIZARD_STEP_ORDER].sort()).toEqual([...all].sort());
  });
});

describe('mergeGenreStageHint', () => {
  const full = contourForPromptSet('detective');

  it('добавляет недостающие этапы и не дублирует уже выбранные', () => {
    const { steps, added } = mergeGenreStageHint(['plan', 'text'], full);
    expect(steps).toEqual(['plan', 'text', 'critique', 'revision', 'world']);
    expect(added).toEqual(['critique', 'revision', 'world']);
  });

  it('не стирает выбор автора: снятая «Критика» возвращается, свой набор остаётся', () => {
    const { steps, added } = mergeGenreStageHint(['plan', 'text', 'world'], full);
    // «Мир» уже был — он остаётся последним и не считается добавленным.
    expect(steps).toEqual(['plan', 'text', 'critique', 'revision', 'world']);
    expect(added).toEqual(['critique', 'revision']);
  });

  it('когда всё уже включено — правки нет и это видно по `added`', () => {
    const { steps, added } = mergeGenreStageHint(full, full);
    expect(added).toEqual([]);
    expect(steps[steps.length - 1]).toBe('world');
  });

  it('дополняет контуром конкретного набора, а не общим списком', () => {
    // У «Хоррора» в контуре нет «Критики»: кнопка дополняет, но не навязывает
    // этап, которого набор не рекомендует.
    const { steps, added } = mergeGenreStageHint(['plan', 'text', 'world'], contourForPromptSet('horror'));
    expect(added).toEqual(['revision']);
    expect(steps).toEqual(['plan', 'text', 'revision', 'world']);
  });
});

describe('matchStageModePreset', () => {
  const steps: GenerationStepId[] = ['plan', 'text', 'world'];

  it('все этапы в чате — «Внешний чат»', () => {
    const modes = applyStageModePreset('free', steps);
    expect(matchStageModePreset(modes, steps)).toBe('free');
  });

  it('все этапы через API — «Премиум»', () => {
    const modes = applyStageModePreset('premium', steps);
    expect(matchStageModePreset(modes, steps)).toBe('premium');
  });

  it('текстовые в чате, остальные через API — «Экономный»', () => {
    const modes = applyStageModePreset('economy', steps);
    expect(matchStageModePreset(modes, steps)).toBe('economy');
  });

  it('смесь не из пресета и пустой состав — «Свой»', () => {
    expect(matchStageModePreset({ ...applyStageModePreset('free', steps), plan: 'api' }, steps)).toBe(
      'custom'
    );
    expect(matchStageModePreset(applyStageModePreset('free', steps), [])).toBe('custom');
  });

  it('режим «Авто» угадывать нельзя — это «Свой»', () => {
    const modes = applyStageModePreset('free', steps);
    expect(matchStageModePreset({ ...modes, text: 'auto' }, steps)).toBe('custom');
  });

  it('подпись пресета free — «Внешний чат»', () => {
    expect(STAGE_MODE_PRESETS.find(preset => preset.id === 'free')?.label).toBe('Внешний чат');
  });

  it('подсказка «Экономного» совпадает с режимами шагов, а не спорит с ними', () => {
    const steps: GenerationStepId[] = ['plan', 'text', 'critique', 'revision', 'world'];
    const modes = applyStageModePreset('economy', steps);
    // «Экономный» уводит в чат именно правящие текст шаги, проверки остаются в API.
    expect(modes.plan).toBe('external');
    expect(modes.text).toBe('external');
    expect(modes.revision).toBe('external');
    expect(modes.critique).toBe('api');
    expect(modes.world).toBe('api');

    const hint = STAGE_MODE_PRESETS.find(preset => preset.id === 'economy')!.hint;
    expect(hint).toContain('План, текст и ревизия');
    expect(hint).toContain('через API');
  });

  it('подписи пресетов приходят из реестра, а подсказки говорят про контур мастера', () => {
    // Один пресет — одно имя: мастер книги и список «Пайплайнов» не могут
    // назвать один пресет по-разному.
    for (const id of ['economy', 'free', 'premium'] as const) {
      const preset = STAGE_MODE_PRESETS.find(item => item.id === id)!;
      const builtin = BUILTIN_PIPELINES.find(item => item.id === id)!;
      expect(preset.label).toBe(builtin.name);
      // Подсказка мастера не обещает «восемь этапов»: на шаге видно пять плюс
      // своих агентов, и описание реестра было бы ложью.
      expect(preset.hint.length).toBeGreaterThan(10);
      expect(preset.hint.toLowerCase()).not.toContain('восемь');
    }
    // «Своего» пресета в реестре нет — подпись остаётся литералом.
    expect(STAGE_MODE_PRESETS.find(preset => preset.id === 'custom')?.label).toBe('Свой');
  });
});

describe('canFinishWizard', () => {
  it('настройку можно завершить без названия и без выбранных этапов', () => {
    expect(canFinishWizard('Тихий город', ['text'])).toBe(true);
    expect(canFinishWizard('   ', ['text'])).toBe(true);
    expect(canFinishWizard('Тихий город', [])).toBe(true);
  });
});
