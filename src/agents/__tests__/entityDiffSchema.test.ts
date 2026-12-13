import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { z } from 'zod';
import { ExtractedEntityDiffSchema } from '../schemas';
import { enforceSourceQuotes } from '../runner';
import { filterEntityDiff, countDiffItems } from '../../types/revision';
import { appendLore, mergeCanonFacts } from '../../utils/entityFields';
import type { Character } from '../../types/entities';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ExtractedEntityDiffSchema: sourceQuote', () => {
  it('tolerates records without a quote and defaults it to an empty string', () => {
    const parsed = ExtractedEntityDiffSchema.parse({
      charactersToCreate: [{ name: 'Ирис' }],
      charactersToUpdate: [{ name: 'Виктор' }],
      locationsToCreate: [{ name: 'Маяк' }],
      locationsToUpdate: [{ name: 'Причал' }],
      itemsToCreate: [{ name: 'Компас' }],
      itemsToUpdate: [{ name: 'Хронометр' }],
      plotLinesToCreate: [{ name: 'Тайна маяка' }],
      plotLinesToUpdate: [{ name: 'Исчезновение' }],
    });

    expect(parsed.charactersToCreate[0].sourceQuote).toBe('');
    expect(parsed.charactersToUpdate[0].sourceQuote).toBe('');
    expect(parsed.locationsToCreate[0].sourceQuote).toBe('');
    expect(parsed.locationsToUpdate[0].sourceQuote).toBe('');
    expect(parsed.itemsToCreate[0].sourceQuote).toBe('');
    expect(parsed.itemsToUpdate[0].sourceQuote).toBe('');
    expect(parsed.plotLinesToCreate[0].sourceQuote).toBe('');
    expect(parsed.plotLinesToUpdate[0].sourceQuote).toBe('');
  });

  it('keeps the exact quote returned by the model', () => {
    const parsed = ExtractedEntityDiffSchema.parse({
      emotionalScore: -2,
      itemsToCreate: [{ name: 'Компас', sourceQuote: 'Он сжал компас в ладони и вышел.' }],
      charactersToUpdate: [
        { name: 'Виктор', status: 'deceased', sourceQuote: 'Виктор не поднялся.' },
      ],
    });

    expect(parsed.itemsToCreate[0].sourceQuote).toBe('Он сжал компас в ладони и вышел.');
    expect(parsed.charactersToUpdate[0].sourceQuote).toBe('Виктор не поднялся.');
  });

  it('still parses a diff that omits every optional array', () => {
    const parsed = ExtractedEntityDiffSchema.parse({});
    expect(countDiffItems(parsed)).toBe(0);
  });
});

describe('canon/lore fields in the extracted diff (§2)', () => {
  it('parses canonFacts and details and defaults them when omitted', () => {
    const parsed = ExtractedEntityDiffSchema.parse({
      charactersToCreate: [{ name: 'Ирис', canonFacts: ['не умеет плавать'], details: 'Полный лор' }],
      charactersToUpdate: [{ name: 'Виктор', canonFacts: ['дал обет'] }],
    });

    expect(parsed.charactersToCreate[0].canonFacts).toEqual(['не умеет плавать']);
    expect(parsed.charactersToCreate[0].details).toBe('Полный лор');
    expect(parsed.charactersToUpdate[0].canonFacts).toEqual(['дал обет']);

    const empty = ExtractedEntityDiffSchema.parse({ charactersToCreate: [{ name: 'Ирис' }] });
    expect(empty.charactersToCreate[0].canonFacts).toEqual([]);
    expect(empty.charactersToCreate[0].details).toBe('');
  });

  it('routes an update into canonFacts/details instead of growing description', () => {
    const diff = ExtractedEntityDiffSchema.parse({
      charactersToUpdate: [
        {
          name: 'Ария',
          descriptionUpdate: 'Нашла карту',
          canonFacts: ['не умеет плавать', 'не умеет плавать', 'боится огня'],
        },
      ],
    });
    const update = diff.charactersToUpdate[0];
    const char: Character = {
      id: 'c1',
      name: 'Ария',
      description: 'Короткая сводка',
      status: 'active',
      inventory: [],
      canonFacts: ['не умеет плавать'],
    };

    const canonFacts = mergeCanonFacts(char.canonFacts, update.canonFacts);
    const details = appendLore(char.details, update.descriptionUpdate, 7);

    // Сводка остаётся короткой: заметка больше не дописывается в `description`.
    expect(char.description).toBe('Короткая сводка');
    expect(char.description).not.toContain('Нашла карту');
    // Новый лор уходит в `details` с меткой главы.
    expect(details).toBe('[Гл. 7] Нашла карту');
    // Инварианты объединяются без дублей.
    expect(canonFacts).toEqual(['не умеет плавать', 'боится огня']);
  });

  it('appends a lore note to existing details without duplicating it', () => {
    expect(appendLore('Старый лор', 'Нашла карту', 7)).toBe('Старый лор\n[Гл. 7] Нашла карту');
    expect(appendLore('Старый лор\n[Гл. 7] Нашла карту', 'Нашла карту', 7)).toBe(
      'Старый лор\n[Гл. 7] Нашла карту'
    );
    expect(appendLore(undefined, '   ', 3)).toBeUndefined();
  });
});

describe('filterEntityDiff: sourceQuote survives selection', () => {
  const diff = ExtractedEntityDiffSchema.parse({
    summaryOfEvents: 'Итог главы',
    emotionalScore: 3,
    itemsToCreate: [
      { name: 'Компас', sourceQuote: 'Цитата про компас.' },
      { name: 'Фонарь', sourceQuote: 'Цитата про фонарь.' },
    ],
    charactersToCreate: [{ name: 'Ирис', sourceQuote: 'Ирис вошла.' }],
  });

  it('keeps only the selected records together with their quotes', () => {
    const filtered = filterEntityDiff(diff, new Set(['itemsToCreate:1']));

    expect(filtered.itemsToCreate).toHaveLength(1);
    expect(filtered.itemsToCreate[0].name).toBe('Фонарь');
    expect(filtered.itemsToCreate[0].sourceQuote).toBe('Цитата про фонарь.');
    expect(filtered.charactersToCreate).toHaveLength(0);
  });

  it('preserves quotes for every selected category', () => {
    const filtered = filterEntityDiff(
      diff,
      new Set(['itemsToCreate:0', 'charactersToCreate:0'])
    );

    expect(filtered.itemsToCreate[0].sourceQuote).toBe('Цитата про компас.');
    expect(filtered.charactersToCreate[0].sourceQuote).toBe('Ирис вошла.');
    expect(filtered.summaryOfEvents).toBe('Итог главы');
    expect(filtered.emotionalScore).toBe(3);
  });
});

describe('enforceSourceQuotes: цитата подтверждает запись (§8)', () => {
  const chapter =
    'Ирис выхватила кинжал, но Виктор уже лежал на камнях. Компас выпал из её руки.';

  it('оставляет запись с дословной цитатой', () => {
    const diff = ExtractedEntityDiffSchema.parse({
      charactersToUpdate: [{ name: 'Виктор', sourceQuote: 'Виктор уже лежал на камнях' }],
    });

    const { diff: kept, rejected } = enforceSourceQuotes(diff, chapter);

    expect(kept.charactersToUpdate).toHaveLength(1);
    expect(kept.charactersToUpdate[0].sourceQuote).toBe('Виктор уже лежал на камнях');
    expect(rejected).toEqual([]);
  });

  it('отбрасывает запись с выдуманной цитатой и объясняет причину', () => {
    const diff = ExtractedEntityDiffSchema.parse({
      itemsToUpdate: [
        {
          name: 'Компас',
          newOwnerName: 'Ирис',
          sourceQuote: 'Она приколола брошь к плащу и улыбнулась.',
        },
      ],
    });

    const { diff: kept, rejected } = enforceSourceQuotes(diff, chapter);

    // Нет цитаты — нет изменения: запись не остаётся в диффе.
    expect(kept.itemsToUpdate).toHaveLength(0);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].name).toBe('Компас');
    expect(rejected[0].category).toBe('itemsToUpdate');
    expect(rejected[0].reason).toBe('quote-not-found');
  });

  it('считает цитату найденной без учёта регистра и лишних пробелов', () => {
    const diff = ExtractedEntityDiffSchema.parse({
      itemsToUpdate: [{ name: 'Компас', sourceQuote: 'КОМПАС   выпал\nиз её руки' }],
    });

    const { diff: kept, rejected } = enforceSourceQuotes(diff, chapter);

    expect(kept.itemsToUpdate).toHaveLength(1);
    expect(rejected).toEqual([]);
  });

  it('запись без цитаты отбрасывается с причиной «цитата не указана»', () => {
    const diff = ExtractedEntityDiffSchema.parse({ charactersToCreate: [{ name: 'Ирис' }] });

    const { diff: kept, rejected } = enforceSourceQuotes(diff, chapter);

    expect(kept.charactersToCreate).toHaveLength(0);
    expect(rejected[0].reason).toBe('missing-quote');
  });

  it('закрытие арки без цитаты не применяется автоматически', () => {
    const diff = ExtractedEntityDiffSchema.parse({
      plotLinesToUpdate: [
        {
          name: 'Исчезновение',
          status: 'resolved',
          resolutionSummary: 'Линия закрыта.',
        },
      ],
    });

    const { diff: kept, rejected } = enforceSourceQuotes(diff, chapter);

    expect(kept.plotLinesToUpdate).toHaveLength(0);
    expect(rejected[0].category).toBe('plotLinesToUpdate');
    expect(countDiffItems(kept)).toBe(0);
  });

  it('проверяет все массивы создания и обновления', () => {
    const diff = ExtractedEntityDiffSchema.parse({
      charactersToCreate: [{ name: 'Ирис', sourceQuote: 'нет такой фразы' }],
      charactersToUpdate: [{ name: 'Виктор', sourceQuote: 'Виктор уже лежал на камнях' }],
      locationsToCreate: [{ name: 'Маяк', sourceQuote: 'нет такой фразы' }],
      locationsToUpdate: [{ name: 'Причал', sourceQuote: 'нет такой фразы' }],
      itemsToCreate: [{ name: 'Компас', sourceQuote: 'нет такой фразы' }],
      itemsToUpdate: [{ name: 'Хронометр', sourceQuote: 'нет такой фразы' }],
      plotLinesToCreate: [{ name: 'Тайна', sourceQuote: 'нет такой фразы' }],
      plotLinesToUpdate: [{ name: 'Исчезновение', sourceQuote: 'нет такой фразы' }],
    });

    const { diff: kept, rejected } = enforceSourceQuotes(diff, chapter);

    expect(kept.charactersToUpdate).toHaveLength(1);
    expect(countDiffItems(kept)).toBe(1);
    expect(rejected).toHaveLength(7);
  });

  it('пустой дифф — валидный успешный ответ', () => {
    const { diff: kept, rejected } = enforceSourceQuotes(ExtractedEntityDiffSchema.parse({}), chapter);

    expect(countDiffItems(kept)).toBe(0);
    expect(rejected).toEqual([]);
  });
});

/**
 * Страж полноты: список массивов диффа не может отстать от схемы.
 *
 * `enforceSourceQuotes` обходит `DIFF_RECORD_ARRAYS`; массивная ветка схемы,
 * которой в этом списке нет, **тихо** теряла бы проверку цитат — запись без
 * цитаты попадала бы в Библию. Поэтому массивы находятся по самой схеме (а не по
 * списку в коде), и каждая обязана отбрасываться при пустом тексте главы.
 */
describe('страж: каждый массив диффа проходит проверку цитат', () => {
  /**
   * Паспорт главы живёт в той же схеме, но записью диффа не является: у него нет
   * цитаты, его не выбирают в диалоге и не применяют в Библию. Поэтому страж его
   * исключает — иначе «идеи продолжения» требовали бы дословной цитаты.
   */
  const PASSPORT_ARRAY = 'continuationSuggestions';

  /** Массивные ветки схемы: `arrayOf(...)` — `ZodPipe` над `ZodArray`. */
  const arrayKeys = Object.entries(ExtractedEntityDiffSchema.shape)
    .filter(([, field]) => {
      let node = field as z.ZodTypeAny;
      // Обёртки не меняют смысл поля: `arrayOf(...)` в Zod 4 — `ZodPipe`
      // (`preprocess` → `ZodArray`), а необязательные паспортные поля — ещё и
      // `ZodOptional`.
      while (node instanceof z.ZodPipe || node instanceof z.ZodOptional) {
        node = (node instanceof z.ZodPipe ? node.out : node.unwrap()) as z.ZodTypeAny;
      }
      return node instanceof z.ZodArray;
    })
    .map(([key]) => key)
    .sort();

  it('массивы находятся по схеме, а не по списку в коде', () => {
    expect(arrayKeys).toEqual([
      'charactersToCreate',
      'charactersToUpdate',
      'continuationSuggestions',
      'itemsToCreate',
      'itemsToUpdate',
      'locationsToCreate',
      'locationsToUpdate',
      'plotLinesToCreate',
      'plotLinesToUpdate',
    ]);
  });

  it('новая массивная ветка без проверки цитат роняет тест с подсказкой', () => {
    const recordKeys = arrayKeys.filter(key => key !== PASSPORT_ARRAY);
    const raw: Record<string, unknown> = {};
    for (const key of recordKeys) {
      raw[key] = [{ name: 'Ирис', sourceQuote: 'нет такой фразы' }];
    }
    const diff = ExtractedEntityDiffSchema.parse(raw);
    // Пустой текст главы: единственная причина оставить запись — забытая ветка.
    const { diff: kept, rejected } = enforceSourceQuotes(diff, '');

    expect(
      rejected.map(item => item.category).sort(),
      'массивная ветка ExtractedEntityDiffSchema не проходит enforceSourceQuotes: ' +
        'добавьте её в DIFF_RECORD_ARRAYS (src/agents/runner/builtinAgents.ts)'
    ).toEqual(recordKeys);
    expect(countDiffItems(kept)).toBe(0);
  });
});

describe('importance default (§2d)', () => {
  it('defaults importance to minor and keeps main when provided', () => {
    const diff = ExtractedEntityDiffSchema.parse({
      charactersToCreate: [{ name: 'Ирис', importance: 'main' }],
      itemsToCreate: [{ name: 'Компас' }],
    });

    expect(diff.charactersToCreate[0].importance).toBe('main');
    expect(diff.itemsToCreate[0].importance).toBe('minor');
  });
});

describe('терпимый JSON Хранителя мира (реплей падения)', () => {
  it('читает inventory строкой, canonFacts строкой и запись объектом вместо массива', () => {
    // Реальный «плохой» ответ локальной модели: строка вместо массива,
    // одиночный объект вместо списка, числа и статусы строками.
    const raw = {
      summaryOfEvents: 'Ирис вошла в маяк.',
      emotionalScore: '3',
      charactersToCreate: {
        name: 'Ирис',
        description: 'Разведчица',
        status: 'Deceased',
        inventory: 'меч, плащ',
        canonFacts: 'не умеет плавать',
        importance: 'Главный',
        sourceQuote: 'Ирис вошла в маяк.',
      },
      itemsToCreate: [{ name: 'Компас', status: 'Потерян', sourceQuote: '' }],
      plotLinesToUpdate: [{ name: 'Тайна маяка', status: 'в процессе' }],
    };

    const diff = ExtractedEntityDiffSchema.parse(raw);

    expect(diff.emotionalScore).toBe(3);
    expect(diff.charactersToCreate).toHaveLength(1);
    const character = diff.charactersToCreate[0];
    expect(character.inventory).toEqual(['меч', 'плащ']);
    expect(character.canonFacts).toEqual(['не умеет плавать']);
    expect(character.status).toBe('deceased');
    expect(character.importance).toBe('main');
    expect(diff.itemsToCreate).toHaveLength(1);
    expect(diff.itemsToCreate[0].status).toBe('lost');
    expect(diff.plotLinesToUpdate[0].status).toBe('in_progress');
  });

  it('фильтрует не-строки в массивах и не падает на null', () => {
    const diff = ExtractedEntityDiffSchema.parse({
      charactersToCreate: [{ name: 'Ирис', canonFacts: ['правило', 7, null] }],
      charactersToUpdate: [{ name: 'Виктор', addedInventory: null, removedInventory: 'щит; шлем' }],
    });

    expect(diff.charactersToCreate[0].canonFacts).toEqual(['правило', '7']);
    expect(diff.charactersToUpdate[0].addedInventory).toEqual([]);
    expect(diff.charactersToUpdate[0].removedInventory).toEqual(['щит', 'шлем']);
    // Поле не задано — статус не меняется, а не сбрасывается в active.
    expect(diff.charactersToUpdate[0].status).toBeUndefined();
  });

  it('неподдерживаемый статус обновления не подменяется молча', () => {
    const diff = ExtractedEntityDiffSchema.parse({
      charactersToUpdate: [{ name: 'Виктор', status: 'что-то неведомое' }],
    });

    expect(diff.charactersToUpdate[0].status).toBeUndefined();
  });
});
