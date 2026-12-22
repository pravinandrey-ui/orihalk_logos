import { describe, it, expect } from 'vitest';
import {
  CONTEXT_SECTION_IDS,
  buildSectionSnapshots,
  visibleContextSections,
} from '../../data/contextSections';
import type { CreativeBrief } from '../../types/creativeBrief';
import type { PlotLine } from '../../types/entities';
import { emptyEntities, makeBook, makeChapter } from '../../test/factories';

/**
 * Состав правой полосы — реестр, а не разметка.
 *
 * Здесь проверяется то, что раньше жило в вёрстке: набор разделов и правило
 * «Замысла». Ошибка в перечне иначе всплывала бы только в e2e или, хуже, в
 * счётчиках: `buildSectionSnapshots`, `diffContextBadges` и `nextContextSeen`
 * ходят по `CONTEXT_SECTION_IDS`, поэтому новый или удалённый раздел обязан
 * появиться и исчезнуть сразу везде.
 */

/** Полностью распознанный замысел: все компоненты на месте. */
const FULL_BRIEF: CreativeBrief = {
  conflict: 'Смотритель боится собственного света.',
  mechanism: 'Свет маяка показывает чужую память.',
  rules: 'Нельзя смотреть в луч дважды.',
  cost: 'Каждый взгляд забирает год жизни.',
  game: 'Смотрители торгуются годами за доступ к лучу.',
  arc: 'От страха к принятию.',
  finale: 'Маяк гаснет навсегда.',
  turningPoints: ['Ночь без света'],
  hooks: ['Первый сигнал'],
  characters: ['Смотритель'],
  locations: ['Маяк'],
  raw: '## КОНФЛИКТ\nСмотритель боится света.',
};

describe('реестр разделов правой области', () => {
  it('семь разделов; POV живёт в плане, иллюстрации — в меню', () => {
    expect(CONTEXT_SECTION_IDS).toEqual([
      'brief',
      'scenes',
      'style',
      'plan',
      'notes',
      'ideas',
      'finale',
    ]);
  });

  it('снимок содержит ровно разделы реестра', () => {
    const book = makeBook();
    const snapshots = buildSectionSnapshots(book, book.chapters[0]);
    expect(Object.keys(snapshots).sort()).toEqual([...CONTEXT_SECTION_IDS].sort());
  });
});

/**
 * Отпечаток «Арк и финала».
 *
 * Раньше в сигнатуру попадал массив объектов и строки склеивались как
 * `[object Object]`: значок молчал, когда автор менял статус линии, главу
 * закрытия или «как закрыта». Правило раздела прежнее: `count` отвечает за
 * прирост числа линий, `fingerprint` — за правку без прироста.
 */
describe('отпечаток «Арк и финала»', () => {
  const LINE: PlotLine = {
    id: 'line-1',
    name: 'Тайна маяка',
    description: 'Что случилось с прежним смотрителем.',
    status: 'in_progress',
    resolutionChapter: 3,
    resolutionSummary: 'Смотритель признаётся в подмене журнала.',
    lastUpdatedByChapter: 2,
  };

  const bookWithLine = (line: PlotLine) =>
    makeBook({ entities: { ...emptyEntities(), plotLines: [line] } });

  const finale = (line: PlotLine) => {
    const book = bookWithLine(line);
    return buildSectionSnapshots(book, book.chapters[0]).finale;
  };

  it('смена статуса меняет отпечаток при том же count', () => {
    const before = finale(LINE);
    const after = finale({ ...LINE, status: 'resolved' });
    expect(after.count).toBe(before.count);
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });

  it('правка «как закрыта» меняет отпечаток', () => {
    const before = finale(LINE);
    const after = finale({ ...LINE, resolutionSummary: 'Линию закрывает шторм.' });
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });

  it('правка описания отпечаток не двигает: это содержимое Библии', () => {
    const before = finale(LINE);
    const after = finale({ ...LINE, description: 'Другое описание линии.' });
    expect(after.fingerprint).toBe(before.fingerprint);
  });

  it('добавление линии увеличивает count', () => {
    const one = bookWithLine(LINE);
    const two = makeBook({
      entities: { ...emptyEntities(), plotLines: [LINE, { ...LINE, id: 'line-2' }] },
    });
    expect(buildSectionSnapshots(one, one.chapters[0]).finale.count).toBe(1);
    expect(buildSectionSnapshots(two, two.chapters[0]).finale.count).toBe(2);
  });
});

describe('видимость «Замысла»', () => {
  it('без брифа значок есть у первой главы', () => {
    const book = makeBook();
    const ids = visibleContextSections(book, book.chapters[0]).map(section => section.id);
    expect(ids).toEqual([...CONTEXT_SECTION_IDS]);
  });

  it('у второй главы замысла нет: это свойство книги, а не главы', () => {
    const book = makeBook();
    const second = makeChapter({ number: 2 });
    expect(visibleContextSections(book, second).map(section => section.id)).toEqual([
      'scenes',
      'style',
      'plan',
      'notes',
      'ideas',
      'finale',
    ]);
  });

  it('применённая структура при полном брифе убирает значок', () => {
    const book = makeBook({ creativeBrief: FULL_BRIEF, briefSeedAppliedAt: 1 });
    const ids = visibleContextSections(book, book.chapters[0]).map(section => section.id);
    expect(ids).toEqual(['scenes', 'style', 'plan', 'notes', 'ideas', 'finale']);
  });

  it('неполный бриф оставляет значок даже после применения структуры', () => {
    const book = makeBook({
      creativeBrief: { conflict: 'Один конфликт без остального', raw: 'x' },
      briefSeedAppliedAt: 1,
    });
    const ids = visibleContextSections(book, book.chapters[0]).map(section => section.id);
    expect(ids).toContain('brief');
  });

  it('скрытый из чата замысел без книги не мигает значком', () => {
    const book = makeBook({ creativeBriefDismissed: true });
    const ids = visibleContextSections(book, book.chapters[0]).map(section => section.id);
    expect(ids).not.toContain('brief');
  });

  it('скрытый замысел с разобранным брифом не возвращается значком', () => {
    // «Скрыть» — решение автора, а не условие на содержимое: разобранный бриф
    // остаётся в книге, но значок больше не мигает. Вход — в меню книги.
    const book = makeBook({
      creativeBrief: { conflict: 'Один конфликт без остального', raw: 'x' },
      briefSeedAppliedAt: 1,
      creativeBriefDismissed: true,
    });
    const ids = visibleContextSections(book, book.chapters[0]).map(section => section.id);
    expect(ids).not.toContain('brief');
  });
});
