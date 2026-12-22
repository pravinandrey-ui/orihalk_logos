import { describe, expect, it } from 'vitest';
import type { Dispatch, SetStateAction } from 'react';
import { applyDraftFields, toDraftFields, type WizardDraftSource } from '../wizardDraftState';
import { DEFAULT_CHAPTER_WORD_RANGE } from '../../../../utils/chapterVolume';
import type { AuthorStyleSelection, BookForm, BookKind, TargetAudience } from '../../../../types/book';

/**
 * Сборка и применение полей черновика — единственный шов этого решения.
 *
 * Тест держит главное свойство: `toDraftFields` → `applyDraftFields` возвращает
 * **то же** состояние. Если поле добавили только в одну половину, round-trip
 * перестаёт сходиться, и это видно здесь, а не после перезапуска вкладки.
 */
function source(overrides: Partial<WizardDraftSource> = {}): WizardDraftSource {
  return {
    title: 'Тихий город',
    synopsis: 'Детектив в провинции',
    kind: 'book',
    form: 'novel',
    audience: { age: 'adult' },
    selectedGenres: ['Детектив'],
    selectedAuthors: [{ authorName: 'Чехов', weight: 60 }],
    tone: 'сухо и точно',
    briefRaw: '## КОНФЛИКТ\nМесть',
    creativeBrief: null,
    targetChapterCount: 12,
    outlineMode: 'manual',
    storyCount: 3,
    chaptersPerStory: 2,
    chapterWordRange: { ...DEFAULT_CHAPTER_WORD_RANGE },
    limitChapterVolume: true,
    defaultProvider: 'deepseek',
    fallbackProvider: 'none',
    tempPreset: 'balanced',
    mode: 'ai',
    steps: ['plan', 'text', 'world'],
    pauseBetweenChapters: false,
    generateStructure: false,
    startNow: true,
    adaptPrompts: true,
    refineSeedWithAi: false,
    promptSetOverride: 'detective',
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
    stageModes: {
      plan: 'external',
      text: 'external',
      world: 'api',
      critique: 'api',
      revision: 'api',
    },
    stageModePreset: 'free',
    ...overrides,
  };
}

/** Приёмник полей: то, что мастер вернул бы в свои `useState`. */
interface Applied {
  title: string;
  synopsis: string;
  kind: BookKind;
  form: BookForm;
  audience: TargetAudience;
  style: {
    selectedGenres: string[];
    selectedAuthors: AuthorStyleSelection[];
    customToneInstructions: string;
  };
  briefRaw: string;
  targetChapterCount: number;
  outlineMode: WizardDraftSource['outlineMode'];
  storyCount: number;
  chaptersPerStory: number;
  chapterWordRange: WizardDraftSource['chapterWordRange'];
  limitChapterVolume: boolean;
  defaultProvider: WizardDraftSource['defaultProvider'];
  fallbackProvider: WizardDraftSource['fallbackProvider'];
  tempPreset: WizardDraftSource['tempPreset'];
  mode: WizardDraftSource['mode'];
  steps: WizardDraftSource['steps'];
  pauseBetweenChapters: boolean;
  startNow: boolean;
  adaptPrompts: boolean;
  refineSeedWithAi: boolean;
  promptSetOverride: WizardDraftSource['promptSetOverride'];
  customStages: WizardDraftSource['customStages'];
  stageModes: WizardDraftSource['stageModes'];
  stageModePreset: WizardDraftSource['stageModePreset'];
}

const EMPTY: Applied = {
  title: '',
  synopsis: '',
  kind: 'story',
  form: 'story',
  audience: {},
  style: { selectedGenres: [], selectedAuthors: [], customToneInstructions: '' },
  briefRaw: '',
  targetChapterCount: 1,
  outlineMode: 'agent',
  storyCount: 0,
  chaptersPerStory: 0,
  chapterWordRange: { ...DEFAULT_CHAPTER_WORD_RANGE },
  limitChapterVolume: false,
  defaultProvider: 'deepseek',
  fallbackProvider: 'none',
  tempPreset: 'genre',
  mode: 'self',
  steps: [],
  pauseBetweenChapters: true,
  startNow: false,
  adaptPrompts: false,
  refineSeedWithAi: true,
  promptSetOverride: null,
  customStages: [],
  stageModes: { plan: 'api', text: 'api', world: 'api', critique: 'api', revision: 'api' },
  stageModePreset: 'custom',
};

/** Сеттер в поле приёмника — та же семантика, что у `useState`. */
function setter<K extends keyof Applied>(
  applied: Applied,
  key: K
): Dispatch<SetStateAction<Applied[K]>> {
  return value => {
    const next =
      typeof value === 'function'
        ? (value as (prev: Applied[K]) => Applied[K])(applied[key])
        : value;
    applied[key] = next;
  };
}

describe('toDraftFields / applyDraftFields', () => {
  it('round-trip возвращает то же состояние, включая набор и своих агентов', () => {
    const state = source();
    const applied: Applied = { ...EMPTY };

    applyDraftFields(toDraftFields(state), {
      setTitle: setter(applied, 'title'),
      setSynopsis: setter(applied, 'synopsis'),
      setKind: setter(applied, 'kind'),
      setForm: setter(applied, 'form'),
      setAudience: setter(applied, 'audience'),
      setStyle: value => {
        applied.style = value;
      },
      setBriefRaw: setter(applied, 'briefRaw'),
      setCreativeBrief: () => {},
      setTargetChapterCount: setter(applied, 'targetChapterCount'),
      setOutlineMode: setter(applied, 'outlineMode'),
      setStoryCount: setter(applied, 'storyCount'),
      setChaptersPerStory: setter(applied, 'chaptersPerStory'),
      setChapterWordRange: setter(applied, 'chapterWordRange'),
      setLimitChapterVolume: setter(applied, 'limitChapterVolume'),
      setDefaultProvider: setter(applied, 'defaultProvider'),
      setFallbackProvider: setter(applied, 'fallbackProvider'),
      setTempPreset: setter(applied, 'tempPreset'),
      setMode: setter(applied, 'mode'),
      setSteps: setter(applied, 'steps'),
      setPauseBetweenChapters: setter(applied, 'pauseBetweenChapters'),
      setStartNow: setter(applied, 'startNow'),
      setAdaptPrompts: setter(applied, 'adaptPrompts'),
      setRefineSeedWithAi: setter(applied, 'refineSeedWithAi'),
      setPromptSetOverride: setter(applied, 'promptSetOverride'),
      setCustomStages: setter(applied, 'customStages'),
      setStageModes: setter(applied, 'stageModes'),
      setStageModePreset: setter(applied, 'stageModePreset'),
    });

    expect(applied.title).toBe(state.title);
    expect(applied.synopsis).toBe(state.synopsis);
    expect(applied.kind).toBe(state.kind);
    expect(applied.form).toBe(state.form);
    expect(applied.style.selectedGenres).toEqual(state.selectedGenres);
    expect(applied.style.selectedAuthors).toEqual(state.selectedAuthors);
    expect(applied.style.customToneInstructions).toBe(state.tone);
    expect(applied.promptSetOverride).toBe('detective');
    expect(applied.customStages.map(stage => stage.id)).toEqual(['custom:mine']);
    expect(applied.stageModes).toEqual(state.stageModes);
    expect(applied.stageModePreset).toBe('free');
    expect(applied.steps).toEqual(state.steps);
    expect(applied.startNow).toBe(true);
    expect(applied.adaptPrompts).toBe(true);
    expect(applied.refineSeedWithAi).toBe(false);
  });

  it('черновик без mode и с незнакомым составом получает «Я пишу сам»', () => {
    const state = source({ steps: ['plan', 'text', 'world'] });
    const draft = toDraftFields(state);
    delete draft.mode;
    const applied: Applied = { ...EMPTY, mode: 'ai', steps: [] };

    applyDraftFields(draft, {
      setTitle: setter(applied, 'title'),
      setSynopsis: setter(applied, 'synopsis'),
      setKind: setter(applied, 'kind'),
      setForm: setter(applied, 'form'),
      setAudience: setter(applied, 'audience'),
      setStyle: value => {
        applied.style = value;
      },
      setBriefRaw: setter(applied, 'briefRaw'),
      setCreativeBrief: () => {},
      setTargetChapterCount: setter(applied, 'targetChapterCount'),
      setOutlineMode: setter(applied, 'outlineMode'),
      setStoryCount: setter(applied, 'storyCount'),
      setChaptersPerStory: setter(applied, 'chaptersPerStory'),
      setChapterWordRange: setter(applied, 'chapterWordRange'),
      setLimitChapterVolume: setter(applied, 'limitChapterVolume'),
      setDefaultProvider: setter(applied, 'defaultProvider'),
      setFallbackProvider: setter(applied, 'fallbackProvider'),
      setTempPreset: setter(applied, 'tempPreset'),
      setMode: setter(applied, 'mode'),
      setSteps: setter(applied, 'steps'),
      setPauseBetweenChapters: setter(applied, 'pauseBetweenChapters'),
      setStartNow: setter(applied, 'startNow'),
      setAdaptPrompts: setter(applied, 'adaptPrompts'),
      setRefineSeedWithAi: setter(applied, 'refineSeedWithAi'),
      setPromptSetOverride: setter(applied, 'promptSetOverride'),
      setCustomStages: setter(applied, 'customStages'),
      setStageModes: setter(applied, 'stageModes'),
      setStageModePreset: setter(applied, 'stageModePreset'),
    });

    expect(applied.mode).toBe('self');
    expect(applied.steps).toEqual(['plan', 'text', 'world']);
  });
});
