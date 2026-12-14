import { describe, expect, it } from 'vitest';
import { BUILTIN_PIPELINES, fullStages, presetFacts } from '../pipelines';
import { DEFAULT_PIPELINE } from '../../types/pipeline';

/**
 * Встроенные пресеты: состав, имя и описание.
 *
 * Два свойства держатся здесь. (1) «Глубокий» обязан быть полным: до 0.5.44 он
 * собирался из пятишагового `DEFAULT_PIPELINE` со включёнными этапами, и
 * «Экономный» был полнее «полного». (2) Имя и описание — человеческие: без
 * скобочных пояснений, без цепочки этапов (её печатают карточки) и не длиннее
 * 90 символов, иначе карточка списка перестаёт быть короткой строкой.
 */

const byId = (id: string) => BUILTIN_PIPELINES.find(pipeline => pipeline.id === id)!;

/** Ожидаемые имена и описания — таблица из плана, а не «как получилось». */
const EXPECTED: Record<string, { name: string; description: string }> = {
  default: {
    name: 'План, текст, критика, ревизия, мир',
    description: 'Проверка и правка текста до обновления Библии мира',
  },
  fast: {
    name: 'План и текст',
    description: 'Только основа главы: без проверок, правок и обновления Библии',
  },
  lean: {
    name: 'Лёгкий 20/80',
    description: 'План, текст, одна критика и точечные правки — без редактуры',
  },
  deep: {
    name: 'Глубокий',
    description: 'Все восемь этапов: три проверки, две правки и обновление Библии',
  },
  economy: {
    name: 'Экономный',
    description: 'Тексты — в бесплатном чате, проверки и обновление Библии через API',
  },
  free: {
    name: 'Бесплатный',
    description: 'Все восемь этапов вручную в бесплатном чате, ключ API не нужен',
  },
  premium: {
    name: 'Премиум',
    description: 'Все восемь этапов через API-провайдера, без ручных вставок',
  },
  assist: {
    name: 'Я пишу сам',
    description: 'Текст пишет автор, агенты советуют и обновляют Библию',
  },
  'collection-full': {
    name: 'Полный рассказ',
    description: 'План рассказа, текст, критика, ревизия и мир',
  },
  'collection-fast': {
    name: 'Быстрый рассказ',
    description: 'План рассказа, текст и мир — короткий контур рассказа',
  },
};

describe('встроенные пресеты', () => {
  it('«Глубокий» — это все восемь этапов', () => {
    const deep = byId('deep');
    expect(deep.stages.map(stage => stage.id)).toEqual(fullStages().map(stage => stage.id));
    expect(deep.stages.map(stage => stage.agentId)).toEqual(
      fullStages().map(stage => stage.agentId)
    );
    expect(deep.stages.every(stage => stage.enabled)).toBe(true);
  });

  it('«Мир» — последний этап «Глубокого»', () => {
    const stages = byId('deep').stages;
    expect(stages[stages.length - 1].agentId).toBe('entityExtractor');
  });

  it('«Лёгкий 20/80» — план, текст, критика, ревизия, мир', () => {
    const lean = byId('lean');
    expect(lean.stages.map(stage => stage.agentId)).toEqual([
      'outliner',
      'writer',
      'critic',
      'reviser',
      'entityExtractor',
    ]);
    // Полной регенерации и редактуры в контуре нет: экономия не в выключенных
    // галочках, а в отсутствии этапов, которые переписывают текст.
    expect(lean.stages.some(stage => stage.agentId === 'editor')).toBe(false);
  });

  it('«Экономный» и «Бесплатный» по-прежнему про восемь этапов', () => {
    for (const id of ['economy', 'free']) {
      expect(byId(id).stages).toHaveLength(fullStages().length);
    }
    // «Экономный» — текстовые этапы во внешнем чате, «бесплатный» — все.
    expect(byId('economy').stages.some(stage => stage.mode === 'external')).toBe(true);
    expect(byId('free').stages.every(stage => stage.mode === 'external')).toBe(true);
  });

  it('базовый и премиум-пресеты включают полный состав', () => {
    expect(byId('default').stages.every(stage => stage.enabled)).toBe(true);
    expect(byId('default').stages.map(stage => stage.id)).toEqual(
      DEFAULT_PIPELINE.stages.map(stage => stage.id)
    );
    expect(byId('premium').stages.map(stage => stage.id)).toEqual(
      fullStages().map(stage => stage.id)
    );
  });

  it('id встроенных пресетов не переименовывались', () => {
    expect(BUILTIN_PIPELINES.map(pipeline => pipeline.id)).toEqual([
      'default',
      'fast',
      'lean',
      'deep',
      'economy',
      'free',
      'premium',
      'assist',
      'collection-full',
      'collection-fast',
    ]);
  });
});

describe('имена и описания пресетов', () => {
  it('у каждого встроенного пресета есть имя и описание из таблицы', () => {
    for (const [id, expected] of Object.entries(EXPECTED)) {
      const preset = byId(id);
      expect(preset.name, `имя «${id}»`).toBe(expected.name);
      expect(preset.description, `описание «${id}»`).toBe(expected.description);
    }
  });

  it('описание короткое: не длиннее 90 символов', () => {
    for (const preset of BUILTIN_PIPELINES) {
      expect(preset.description?.trim().length ?? 0, `описание «${preset.id}»`).toBeGreaterThan(
        0
      );
      expect(
        preset.description!.length,
        `описание «${preset.id}» длиннее 90 символов`
      ).toBeLessThanOrEqual(90);
    }
  });

  it('имена уникальны и без скобочных пояснений', () => {
    const names = BUILTIN_PIPELINES.map(preset => preset.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(name, `«${name}» — скобочное пояснение в имени`).not.toMatch(/[()]/);
    }
  });

  it('описание «Глубокого» — не цепочка этапов', () => {
    expect(byId('deep').description).not.toContain('→');
  });
});

describe('presetFacts', () => {
  it('считает включённые, выключенные и внешние этапы', () => {
    expect(presetFacts(byId('fast'))).toEqual({ total: 5, enabled: 2, external: 0, disabled: 3 });
    expect(presetFacts(byId('free'))).toEqual({ total: 8, enabled: 8, external: 8, disabled: 0 });
    expect(presetFacts(byId('premium'))).toEqual({ total: 8, enabled: 8, external: 0, disabled: 0 });
    // «Экономный»: пять текстовых этапов в чате, три — через API.
    expect(presetFacts(byId('economy')).external).toBe(5);
  });

  it('внешний чат считается только у включённых этапов', () => {
    const preset = {
      id: 'custom',
      name: 'Свой',
      stages: [
        { id: 'a', agentId: 'writer', kind: 'prose' as const, label: 'Текст', icon: 'pen' as const, enabled: false, mode: 'external' as const },
        { id: 'b', agentId: 'editor', kind: 'revision' as const, label: 'Редактура', icon: 'wand' as const, enabled: true, mode: 'external' as const },
      ],
    };
    expect(presetFacts(preset)).toEqual({ total: 2, enabled: 1, external: 1, disabled: 1 });
  });
});
