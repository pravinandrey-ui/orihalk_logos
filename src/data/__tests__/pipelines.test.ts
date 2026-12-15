import { describe, expect, it } from 'vitest';
import {
  ARCHIVED_PIPELINE_IDS,
  BUILTIN_PIPELINES,
  PIPELINE_IDS,
  fullStages,
  isArchivedPipeline,
  orderedPresetsForKind,
  presetFacts,
  presetsForKind,
} from '../pipelines';
import { DEFAULT_PIPELINE } from '../../types/pipeline';

/**
 * Встроенные пресеты: состав, имя и описание.
 *
 * Целевая структура (план, этап 3): режим работы живёт в мастере, пайплайн —
 * здесь, канал — свойство этапа. Поэтому у «Глубокого» и «Премиум» больше нет
 * двух разных имён с одним составом, а «Лёгкий 20/80» не притворяется отдельным
 * контуром: он совпадал с «Полным» и ушёл в архив.
 *
 * Имя и описание — человеческие: без скобочных пояснений, без цепочки этапов
 * (её печатают карточки) и не длиннее 90 символов.
 */

const byId = (id: string) => BUILTIN_PIPELINES.find(pipeline => pipeline.id === id)!;

/** Ожидаемые имена и описания — таблица из плана, а не «как получилось». */
const EXPECTED: Record<string, { name: string; description: string }> = {
  default: {
    name: 'Полный',
    description: 'План, текст, критика, ревизия и мир — готовый текст с обновлённой Библией',
  },
  fast: {
    name: 'Черновик',
    description: 'План и текст: без проверок, правок и обновления Библии',
  },
  deep: {
    name: 'Расширенный',
    description: 'Все восемь этапов: проверки, правки и обновление Библии',
  },
  economy: {
    name: 'Смешанный канал',
    description: 'Текст — во внешнем чате, проверки и Библия — через API',
  },
  free: {
    name: 'Внешний чат',
    description: 'Все этапы вручную в чате, ключ API не нужен',
  },
  assist: {
    name: 'Авторский',
    description: 'План, проверки и Библия: текст пишет автор',
  },
  review: {
    name: 'Проверка рукописи',
    description: 'Непрерывность, бета-отзыв и критика — без перезаписи текста',
  },
  'world-check': {
    name: 'Проверка мира',
    description: 'Сверка канона и предложения изменений Библии по главе',
  },
  'collection-full': {
    name: 'Полный рассказ',
    description: 'План рассказа, текст, критика, ревизия и мир',
  },
  'collection-fast': {
    name: 'Черновик рассказа',
    description: 'План рассказа, текст и мир — без проверки и правки',
  },
};

const VISIBLE = BUILTIN_PIPELINES.filter(preset => !isArchivedPipeline(preset));

describe('встроенные пресеты', () => {
  it('«Расширенный» — это все восемь этапов', () => {
    const extended = byId('deep');
    expect(extended.stages.map(stage => stage.id)).toEqual(fullStages().map(stage => stage.id));
    expect(extended.stages.map(stage => stage.agentId)).toEqual(
      fullStages().map(stage => stage.agentId)
    );
    expect(extended.stages.every(stage => stage.enabled)).toBe(true);
  });

  it('«Мир» — последний этап «Расширенного»', () => {
    const stages = byId('deep').stages;
    expect(stages[stages.length - 1].agentId).toBe('entityExtractor');
  });

  it('«Полный» — план, текст, критика, ревизия, мир', () => {
    expect(byId('default').stages.map(stage => stage.agentId)).toEqual([
      'outliner',
      'writer',
      'critic',
      'reviser',
      'entityExtractor',
    ]);
    expect(byId('default').stages.every(stage => stage.enabled)).toBe(true);
    expect(byId('default').stages.map(stage => stage.id)).toEqual(
      DEFAULT_PIPELINE.stages.map(stage => stage.id)
    );
  });

  it('«Проверка рукописи» — три читателя и ни одного этапа, правящего текст', () => {
    const review = byId('review');
    expect(review.stages.map(stage => stage.agentId)).toEqual([
      'continuityChecker',
      'betaReader',
      'critic',
    ]);
    expect(review.stages.some(stage => stage.kind === 'prose' || stage.kind === 'revision')).toBe(
      false
    );
  });

  it('«Проверка мира» — только Хранитель мира', () => {
    expect(byId('world-check').stages.map(stage => stage.agentId)).toEqual(['entityExtractor']);
  });

  it('«Авторский» не перезаписывает текст главы', () => {
    const authoring = byId('assist');
    expect(authoring.stages.some(stage => stage.kind === 'prose')).toBe(false);
    expect(authoring.stages.some(stage => stage.kind === 'revision')).toBe(false);
    expect(authoring.stages[authoring.stages.length - 1].kind).toBe('world');
  });

  it('«Черновик» выполняет только план и текст', () => {
    const facts = presetFacts(byId('fast'));
    expect(facts.enabled).toBe(2);
    expect(byId('fast').stages.filter(stage => stage.enabled).map(stage => stage.id)).toEqual([
      'plan',
      'text',
    ]);
  });

  it('каналы задаются режимами этапов, а не качеством пресета', () => {
    // Смешанный: тексты в чате, проверки и Библия через API.
    expect(byId('economy').stages.filter(stage => stage.mode === 'external').map(s => s.agentId)).toEqual([
      'outliner',
      'writer',
      'betaReader',
      'reviser',
      'editor',
    ]);
    // Ручной: все этапы внешние, ключ API не нужен.
    expect(byId('free').stages.every(stage => stage.mode === 'external' && stage.enabled)).toBe(true);
    // Расширенный: всё через API и без ручных вставок.
    expect(byId('deep').stages.every(stage => stage.mode === 'api')).toBe(true);
  });

  it('архивные синонимы скрыты из списка, но остаются встроенными', () => {
    expect(ARCHIVED_PIPELINE_IDS).toEqual(['lean', 'premium']);
    for (const id of ARCHIVED_PIPELINE_IDS) {
      expect(isArchivedPipeline(byId(id))).toBe(true);
      expect(BUILTIN_PIPELINES.some(preset => preset.id === id)).toBe(true);
    }
    // У архивных синонимов тот же состав, что у канонических пресетов.
    expect(byId('lean').stages.map(s => s.agentId)).toEqual(
      byId('default').stages.map(s => s.agentId)
    );
    expect(byId('premium').stages.map(s => s.agentId)).toEqual(
      byId('deep').stages.map(s => s.agentId)
    );
    expect(
      VISIBLE.some(preset => (ARCHIVED_PIPELINE_IDS as readonly string[]).includes(preset.id))
    ).toBe(false);
  });

  it('id встроенных пресетов не переименовывались', () => {
    expect(BUILTIN_PIPELINES.map(pipeline => pipeline.id)).toEqual([
      'default',
      'fast',
      'deep',
      'economy',
      'free',
      'assist',
      'review',
      'world-check',
      'lean',
      'premium',
      'collection-full',
      'collection-fast',
    ]);
  });
});

describe('имена и описания пресетов', () => {
  it('у каждого видимого пресета есть имя и описание из таблицы', () => {
    for (const [id, expected] of Object.entries(EXPECTED)) {
      const preset = byId(id);
      expect(preset.name, `имя «${id}»`).toBe(expected.name);
      expect(preset.description, `описание «${id}»`).toBe(expected.description);
    }
  });

  it('описание короткое: не длиннее 90 символов', () => {
    for (const preset of VISIBLE) {
      expect(preset.description?.trim().length ?? 0, `описание «${preset.id}»`).toBeGreaterThan(0);
      expect(
        preset.description!.length,
        `описание «${preset.id}» длиннее 90 символов`
      ).toBeLessThanOrEqual(90);
    }
  });

  it('имена видимых пресетов уникальны и без скобочных пояснений', () => {
    const names = VISIBLE.map(preset => preset.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(name, `«${name}» — скобочное пояснение в имени`).not.toMatch(/[()]/);
    }
  });

  it('описание не цепочка этапов', () => {
    for (const preset of VISIBLE) {
      expect(preset.description, `описание «${preset.id}»`).not.toContain('→');
    }
  });
});

describe('presetsForKind', () => {
  it('не показывает архивные синонимы ни в одной группе', () => {
    const groups = presetsForKind(BUILTIN_PIPELINES, 'book');
    expect(groups.own).toEqual([]);
    expect(groups.universal.map(preset => preset.id)).toEqual(
      VISIBLE.filter(preset => !preset.workTypes).map(preset => preset.id)
    );
  });

  it('сборник получает свои пресеты и универсальные', () => {
    const ordered = orderedPresetsForKind(BUILTIN_PIPELINES, 'collection');
    expect(ordered.slice(0, 2).map(preset => preset.id)).toEqual([
      'collection-full',
      'collection-fast',
    ]);
    expect(ordered.some(preset => preset.id === 'lean')).toBe(false);
  });
});

describe('presetFacts', () => {
  it('считает включённые, выключенные и внешние этапы', () => {
    expect(presetFacts(byId('fast'))).toEqual({ total: 5, enabled: 2, external: 0, disabled: 3 });
    expect(presetFacts(byId('free'))).toEqual({ total: 8, enabled: 8, external: 8, disabled: 0 });
    expect(presetFacts(byId('deep'))).toEqual({ total: 8, enabled: 8, external: 0, disabled: 0 });
    // «Смешанный канал»: пять текстовых этапов в чате, три — через API.
    expect(presetFacts(byId('economy')).external).toBe(5);
    expect(presetFacts(byId('world-check'))).toEqual({ total: 1, enabled: 1, external: 0, disabled: 0 });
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

  it('канонические id совпадают с реальными пресетами', () => {
    for (const id of Object.values(PIPELINE_IDS)) {
      expect(BUILTIN_PIPELINES.some(preset => preset.id === id)).toBe(true);
    }
  });
});
