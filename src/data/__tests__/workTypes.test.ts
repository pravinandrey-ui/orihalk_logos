import { describe, it, expect } from 'vitest';
import {
  BOOK_FORMS,
  BOOK_FORM_LABELS,
  BOOK_KINDS,
  WORK_TYPE_PROFILES,
  bookForm,
  formToBookKind,
  hasBookFinale,
  isStoriesStructure,
  normalizeBookForm,
  normalizeBookKind,
  resolveEntityScope,
  resolvePromptSetId,
  workTypeProfile,
} from '../workTypes';
import {
  BUILTIN_PIPELINES,
  COLLECTION_PIPELINES,
  fallbackPipelineId,
  orderedPresetsForKind,
  pipelineFitsKind,
  presetsForKind,
} from '../pipelines';
import { PROMPT_SET_IDS } from '../../agents/prompts/sets/types';
import {
  COLLECTION_CHAPTERS_PER_STORY_MAX,
  COLLECTION_CHAPTERS_PER_STORY_MIN,
  COLLECTION_STORY_MAX,
  COLLECTION_STORY_MIN,
} from '../../utils/collectionLimits';

/**
 * Стражи реестра типов произведения: новый тип обязан принести профиль, набор
 * промптов и собственные пресеты — иначе он «унаследует» книжное поведение
 * молча, а это ровно тот класс ошибок, который реестр и должен исключить.
 */
describe('WORK_TYPE_PROFILES', () => {
  it('описывает каждый тип произведения', () => {
    expect(Object.keys(WORK_TYPE_PROFILES).sort()).toEqual([...BOOK_KINDS].sort());
  });

  it.each(BOOK_KINDS)('у %s есть набор промптов и существующие пресеты', kind => {
    const profile = WORK_TYPE_PROFILES[kind];
    expect(profile.id).toBe(kind);
    expect(PROMPT_SET_IDS).toContain(profile.promptSetId);
    expect(BUILTIN_PIPELINES.map(pipeline => pipeline.id)).toContain(profile.defaultPipelineId);
    for (const id of profile.pipelineIds) {
      expect(BUILTIN_PIPELINES.map(pipeline => pipeline.id)).toContain(id);
    }
    expect(profile.perKindLimits.maxChapters).toBeGreaterThan(0);
    expect(profile.defaults.unitCount).toBeGreaterThan(0);
    expect(profile.defaults.chaptersPerUnit).toBeGreaterThan(0);
  });

  it('держит пределы сборника в согласии с collectionLimits', () => {
    const collection = WORK_TYPE_PROFILES.collection;
    expect(collection.promptSetId).toBe('collection');
    expect(collection.structure).toBe('stories');
    expect(collection.entityScope).toBe('story');
    expect(collection.finale).toBe('prompt-closed');
    expect(collection.defaults.unitCount).toBeGreaterThanOrEqual(COLLECTION_STORY_MIN);
    expect(collection.defaults.unitCount).toBeLessThanOrEqual(COLLECTION_STORY_MAX);
    expect(collection.defaults.chaptersPerUnit).toBeGreaterThanOrEqual(
      COLLECTION_CHAPTERS_PER_STORY_MIN
    );
    expect(collection.defaults.chaptersPerUnit).toBeLessThanOrEqual(
      COLLECTION_CHAPTERS_PER_STORY_MAX
    );
    expect(collection.perKindLimits.maxChapters).toBeGreaterThanOrEqual(
      COLLECTION_STORY_MAX * COLLECTION_CHAPTERS_PER_STORY_MAX
    );
  });

  it.each(BOOK_KINDS)('у %s есть короткая подсказка типа, а не подпись названия', kind => {
    const profile = WORK_TYPE_PROFILES[kind];
    const hint = profile.wizard.kindHint.trim();
    expect(hint.length).toBeGreaterThan(0);
    // 3–4 слова: подсказка отвечает «чем этот тип отличается», а не абзацем.
    const words = hint.split(/\s+/);
    expect(words.length).toBeGreaterThanOrEqual(3);
    expect(words.length).toBeLessThanOrEqual(4);
    // Подсказка не повторяет подпись поля названия и метку типа.
    expect(hint).not.toBe(profile.wizard.titleLabel);
    expect(hint).not.toBe(profile.label);
    expect(hint.toLowerCase()).not.toContain(profile.wizard.titleLabel.toLowerCase());
  });

  it('подсказки типов различаются между собой', () => {
    const hints = BOOK_KINDS.map(kind => WORK_TYPE_PROFILES[kind].wizard.kindHint);
    expect(new Set(hints).size).toBe(hints.length);
  });

  it('не даёт сборнику книжный движок финала', () => {
    expect(hasBookFinale({ kind: 'collection' })).toBe(false);
    expect(hasBookFinale({ kind: 'book' })).toBe(true);
    expect(hasBookFinale({ kind: 'story' })).toBe(true);
    expect(hasBookFinale(null)).toBe(true);
  });
});

describe('авторский тип произведения BookForm', () => {
  it('знает пять типов и их подписи', () => {
    expect(BOOK_FORMS).toEqual(['novel', 'novella', 'story', 'collection', 'other']);
    expect(BOOK_FORMS.map(form => BOOK_FORM_LABELS[form])).toEqual([
      'Роман',
      'Повесть',
      'Рассказ',
      'Сборник',
      'Другое',
    ]);
  });

  it('переводит авторский тип в технический профиль без смены модели книги', () => {
    expect(formToBookKind('novel')).toBe('book');
    expect(formToBookKind('novella')).toBe('book');
    expect(formToBookKind('other')).toBe('book');
    expect(formToBookKind('story')).toBe('story');
    expect(formToBookKind('collection')).toBe('collection');
  });

  it('выводит тип старых книг из kind, а неизвестное значение считает романом', () => {
    expect(bookForm({ kind: 'book' })).toBe('novel');
    expect(bookForm({ kind: 'story' })).toBe('story');
    expect(bookForm({ kind: 'collection' })).toBe('collection');
    expect(bookForm({ kind: 'book', form: 'novella' })).toBe('novella');
    expect(bookForm(null)).toBe('novel');
    expect(normalizeBookForm('unknown')).toBe('novel');
  });
});

describe('normalizeBookKind', () => {
  it('терпит мусор и старые записи', () => {
    expect(normalizeBookKind(undefined)).toBe('book');
    expect(normalizeBookKind('')).toBe('book');
    expect(normalizeBookKind('novel')).toBe('book');
    expect(normalizeBookKind('story')).toBe('story');
    expect(normalizeBookKind('collection')).toBe('collection');
  });

  it('никогда не бросает из профиля', () => {
    expect(workTypeProfile('unknown').id).toBe('book');
    expect(isStoriesStructure({ kind: 'collection' })).toBe(true);
    expect(isStoriesStructure({ kind: 'story' })).toBe(false);
    expect(resolvePromptSetId({ kind: 'collection' })).toBe('collection');
    expect(resolvePromptSetId({ kind: 'story' })).toBe('base');
    expect(resolveEntityScope({ kind: 'collection' })).toBe('story');
    expect(resolveEntityScope({ kind: 'book' })).toBe('book');
  });
});

describe('пресеты пайплайнов по типу', () => {
  it('отдаёт сборнику только свои и универсальные пресеты', () => {
    const { own, universal } = presetsForKind(BUILTIN_PIPELINES, 'collection');
    expect(own.map(pipeline => pipeline.id)).toEqual(COLLECTION_PIPELINES.map(p => p.id));
    expect(universal.every(pipeline => !pipeline.workTypes)).toBe(true);
    expect(own.every(pipeline => pipelineFitsKind(pipeline, 'collection'))).toBe(true);
  });

  it('не показывает книге и рассказу пресеты сборника', () => {
    expect(presetsForKind(BUILTIN_PIPELINES, 'book').own).toHaveLength(0);
    expect(presetsForKind(BUILTIN_PIPELINES, 'story').own).toHaveLength(0);
    expect(
      orderedPresetsForKind(BUILTIN_PIPELINES, 'story').some(
        pipeline => pipeline.id === 'collection-full'
      )
    ).toBe(false);
  });

  it('ставит свои пресеты впереди универсальных', () => {
    const ordered = orderedPresetsForKind(BUILTIN_PIPELINES, 'collection');
    expect(ordered[0].workTypes).toEqual(['collection']);
    expect(fallbackPipelineId('collection')).toBe('collection-full');
    expect(fallbackPipelineId('book')).not.toBe('collection-full');
  });

  it('держит «Мир» последним в каждом пресете сборника', () => {
    for (const pipeline of COLLECTION_PIPELINES) {
      const last = pipeline.stages[pipeline.stages.length - 1];
      expect(last.agentId).toBe('entityExtractor');
      expect(last.kind).toBe('world');
    }
  });
});
