import { describe, expect, it } from 'vitest';
import {
  clampDraftStep,
  fromWizardDraft,
  isWizardDraftMeaningful,
  toWizardDraft,
  wizardDecisionSignature,
  wizardTypedSignature,
} from '../wizardDraft';
import { modeToSteps } from '../wizardMode';
import { DEFAULT_CHAPTER_WORD_RANGE } from '../../../../utils/chapterVolume';
import type { WizardDraft, WizardDraftFields } from '../../../../types/wizardDraft';

/**
 * Правила черновика мастера — чистые, поэтому проверяются без React.
 *
 * Главное здесь — «значимость»: пустая форма не должна создавать книгу-черновик
 * (иначе список книг засоряется), а любой осознанный выбор автора — должен.
 * Второе — версия схемы: черновик v3 читается, запись прежней версии — нет.
 */
function fields(overrides: Partial<WizardDraftFields> = {}): WizardDraftFields {
  return {
    title: '',
    synopsis: '',
    kind: 'book',
    audience: {},
    style: { selectedGenres: [], selectedAuthors: [], customToneInstructions: '' },
    briefRaw: '',
    creativeBrief: null,
    targetChapterCount: 5,
    outlineMode: 'agent',
    storyCount: 3,
    chaptersPerStory: 2,
    chapterWordRange: { ...DEFAULT_CHAPTER_WORD_RANGE },
    defaultProvider: 'deepseek',
    fallbackProvider: 'none',
    tempPreset: 'balanced',
    mode: 'self',
    steps: modeToSteps('self'),
    pauseBetweenChapters: true,
    generateStructure: true,
    startNow: false,
    adaptPrompts: false,
    refineSeedWithAi: false,
    promptSetOverride: null,
    customStages: [],
    stageModes: { plan: 'api', text: 'api', world: 'api', critique: 'api', revision: 'api' },
    stageModePreset: 'custom',
    ...overrides,
  };
}

describe('isWizardDraftMeaningful', () => {
  it('пустая форма черновик не создаёт', () => {
    expect(isWizardDraftMeaningful(fields())).toBe(false);
    expect(isWizardDraftMeaningful(null)).toBe(false);
  });

  it('название, синопсис или замысел — уже значимый ввод', () => {
    expect(isWizardDraftMeaningful(fields({ title: 'Тихий город' }))).toBe(true);
    expect(isWizardDraftMeaningful(fields({ synopsis: 'О чём книга' }))).toBe(true);
    expect(isWizardDraftMeaningful(fields({ briefRaw: '## Конфликт\nЧто-то' }))).toBe(true);
  });

  it('выбранный стиль и сдвиг объёма тоже значимы', () => {
    expect(
      isWizardDraftMeaningful(
        fields({ style: { selectedGenres: ['детектив'], selectedAuthors: [], customToneInstructions: '' } })
      )
    ).toBe(true);
    expect(
      isWizardDraftMeaningful(
        fields({ chapterWordRange: { min: 1000, max: DEFAULT_CHAPTER_WORD_RANGE.max } })
      )
    ).toBe(true);
  });
});

describe('toWizardDraft / fromWizardDraft', () => {
  it('черновик читается тем же составом полей', () => {
    const restored = fromWizardDraft(toWizardDraft(fields({ title: 'Тихий город' }), 3, 42));
    expect(restored?.title).toBe('Тихий город');
    expect(restored?.mode).toBe('self');
    expect(restored?.steps).toEqual(modeToSteps('self'));
  });

  it('запись без поля steps получает авторский дефолт: «Я пишу сам» и только «Мир»', () => {
    const partial = {
      version: 3,
      step: 0,
      savedAt: 0,
      fields: { ...fields(), mode: undefined, steps: undefined },
    } as unknown as WizardDraft;
    const restored = fromWizardDraft(partial);
    expect(restored?.mode).toBe('self');
    expect(restored?.steps).toEqual(['world']);
  });

  it('явно сохранённый режим черновика не переписывается молча', () => {
    const old = {
      version: 3,
      step: 2,
      savedAt: 0,
      fields: fields({ mode: 'ai', steps: modeToSteps('ai') }),
    } as WizardDraft;
    const restored = fromWizardDraft(old);
    expect(restored?.mode).toBe('ai');
    expect(restored?.steps).toEqual(modeToSteps('ai'));
  });

  it('старый черновик с тремя этапами не переписывается новым дефолтом', () => {
    const old = {
      version: 3,
      step: 2,
      savedAt: 0,
      fields: fields({ mode: undefined, steps: ['plan', 'text', 'world'] }),
    } as WizardDraft;
    const restored = fromWizardDraft(old);
    expect(restored?.steps).toEqual(['plan', 'text', 'world']);
    // Незнакомый состав без явного mode — авторский дефолт, а не «ИИ пишет».
    expect(restored?.mode).toBe('self');
  });

  it('версия схемы — 3, и набор промптов со своими агентами переживает round-trip', () => {
    const source = fields({
      title: 'Тихий город',
      promptSetOverride: 'darkFantasy',
      customStages: [
        {
          id: 'custom:mine',
          agentId: 'mine',
          kind: 'analysis',
          label: 'Мой агент',
          icon: 'message',
          enabled: true,
          mode: 'external',
        },
      ],
      stageModes: { plan: 'external', text: 'external', world: 'api', critique: 'api', revision: 'api' },
      stageModePreset: 'economy',
    });
    const draft = toWizardDraft(source, 2, 1);
    expect(draft.version).toBe(3);

    const restored = fromWizardDraft(draft);
    expect(restored?.promptSetOverride).toBe('darkFantasy');
    expect(restored?.customStages.map(stage => stage.id)).toEqual(['custom:mine']);
    expect(restored?.stageModes.plan).toBe('external');
    expect(restored?.stageModePreset).toBe('economy');
  });

  it('черновик другой версии схемы не восстанавливается', () => {
    // Запись прежней версии схемы: восстанавливать её нельзя — поля могли
    // переехать, а «почти правильно» здесь хуже, чем пустая форма.
    const old = { version: 2, step: 0, savedAt: 0, fields: fields() } as unknown as WizardDraft;
    expect(fromWizardDraft(old)).toBeNull();
    expect(fromWizardDraft(undefined)).toBeNull();
  });

  it('недостающие поля не роняют чтение черновика v3', () => {
    // Терпимость к неполной записи — не миграция: поля v3 просто получают
    // нейтральные значения, а не «полувосстановленный» мастер.
    const partial = {
      version: 3,
      step: 0,
      savedAt: 0,
      fields: { ...fields(), promptSetOverride: undefined, customStages: undefined },
    } as unknown as WizardDraft;
    const restored = fromWizardDraft(partial);
    expect(restored?.promptSetOverride).toBeNull();
    expect(restored?.customStages).toEqual([]);
    expect(restored?.stageModes.plan).toBeTruthy();
  });
});

describe('подписи автосохранения', () => {
  it('смена шага — дискретное решение, а не набор текста', () => {
    const base = fields({ title: 'Тихий город' });
    expect(wizardDecisionSignature(base, 2)).not.toBe(wizardDecisionSignature(base, 3));
    expect(wizardTypedSignature(base)).toBe(wizardTypedSignature(base));
  });

  it('смена этапов и канала — дискретное решение', () => {
    const base = fields();
    const changed = fields({
      steps: ['plan', 'text', 'critique', 'revision', 'world'],
      stageModePreset: 'premium',
      stageModes: {
        plan: 'api',
        text: 'api',
        world: 'api',
        critique: 'api',
        revision: 'api',
      },
    });
    expect(wizardDecisionSignature(changed, 2)).not.toBe(wizardDecisionSignature(base, 2));
  });

  it('набор текста меняет только текстовую подпись: для него остаётся дебаунс', () => {
    const base = fields({ title: 'Тихий город' });
    const typed = fields({ title: 'Тихий город и море' });
    expect(wizardTypedSignature(typed)).not.toBe(wizardTypedSignature(base));
    expect(wizardDecisionSignature(typed, 2)).toBe(wizardDecisionSignature(base, 2));
  });
});

describe('clampDraftStep', () => {
  it('не выходит за пределы мастера при испорченном шаге', () => {
    expect(clampDraftStep(0, 5)).toBe(0);
    expect(clampDraftStep(4, 5)).toBe(4);
    expect(clampDraftStep(99, 5)).toBe(4);
    expect(clampDraftStep(-3, 5)).toBe(0);
    expect(clampDraftStep(Number.NaN, 5)).toBe(0);
  });
});
