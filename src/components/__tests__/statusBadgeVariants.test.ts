import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CHARACTER_STATUSES,
  ITEM_STATUSES,
  LOCATION_STATUSES,
  PLOT_LINE_STATUSES,
} from '../../types/entities';
import { EntityStatusBadge } from '../bible/bibleEntityBlocks';
import { ENTITY_STATUS_BADGES, type EntityStatusKind } from '../bible/entityStatusBadges';

/**
 * Страж бейджа статуса Библии.
 *
 * `lint:design` видит ручные `bg-*` в `className`, но **не** видит `hover`,
 * который приезжает из варианта `default`: именно так статус получал
 * `hover:bg-primary/90`, а его текст оставался `text-success`/`text-danger` —
 * зелёное на фиолетовом. Здесь проверяется разметка, а не классы по месту:
 * в бейдже нет `hover:`, у каждого статуса есть подпись, а реестр покрывает
 * весь набор статусов домена (иначе бейдж и форма разъедутся молча).
 *
 * Без jsdom — `renderToStaticMarkup`, как в `chromeTokens.test.ts` и
 * `styleProfileView.test.tsx`.
 */

/** Вид сущности → набор статусов домена, который обязан быть в реестре. */
const KIND_STATUSES: Record<EntityStatusKind, readonly string[]> = {
  characters: CHARACTER_STATUSES,
  locations: LOCATION_STATUSES,
  items: ITEM_STATUSES,
  plotLines: PLOT_LINE_STATUSES,
};

const render = (kind: EntityStatusKind, status: string): string =>
  renderToStaticMarkup(React.createElement(EntityStatusBadge, { kind, status }));

const pairs: Array<[EntityStatusKind, string]> = (
  Object.keys(KIND_STATUSES) as EntityStatusKind[]
).flatMap(kind => KIND_STATUSES[kind].map(status => [kind, status] as [EntityStatusKind, string]));

describe('EntityStatusBadge', () => {
  it('реестр покрывает все статусы всех четырёх видов', () => {
    for (const [kind, status] of pairs) {
      expect(ENTITY_STATUS_BADGES[kind][status], `${kind}: нет статуса ${status}`).toBeDefined();
    }
  });

  it('каждый бейдж несёт подпись, а не пустой чип', () => {
    for (const [kind, status] of pairs) {
      const spec = ENTITY_STATUS_BADGES[kind][status];
      expect(spec.label.trim().length, `${kind}.${status}: пустая подпись`).toBeGreaterThan(0);
      expect(render(kind, status), `${kind}.${status}: подпись не напечатана`).toContain(spec.label);
    }
  });

  it('ни один статус не перекрашивается на hover', () => {
    for (const [kind, status] of pairs) {
      expect(render(kind, status), `${kind}.${status}: hover в бейдже статуса`).not.toContain('hover:');
    }
  });

  it('чужой статус из старой книги печатается как есть и тоже без hover', () => {
    const markup = render('locations', 'legacy-status');
    expect(markup).toContain('legacy-status');
    expect(markup).not.toContain('hover:');
  });
});
