/**
 * Раскладка графа сюжета: чистые функции, ни DOM, ни React.
 *
 * Слоистая (layered) схема без внешних зависимостей: слой = «сколько шагов от
 * начала», внутри слоя — порядок чтения. Этого достаточно, чтобы автор увидел
 * форму истории: прямая линия — колонка, развилка — ветка вниз, слияние —
 * глава, к которой сходятся две стрелки.
 *
 * Раскладка обязана быть детерминированной: граф — это ещё и карта, по которой
 * автор узнаёт книгу, и она не должна «прыгать» между открытиями.
 */
import type { NarrativeEdge, NarrativeNode } from '../../../utils/narrativeGraph';

/** Размер узла: название в одну строку и номер. */
const NODE_WIDTH = 168;
const NODE_HEIGHT = 56;
const COLUMN_GAP = 76;
const ROW_GAP = 16;
const PADDING = 20;

type NarrativeEdgeKind = 'mainline' | 'branch' | 'merge';

export interface NarrativeNodeBox {
  id: string;
  node: NarrativeNode;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Слой (колонка) — расстояние от начала истории. */
  layer: number;
}

interface NarrativeEdgeBox {
  from: NarrativeNodeBox;
  to: NarrativeNodeBox;
  kind: NarrativeEdgeKind;
}

interface NarrativeLayout {
  nodes: NarrativeNodeBox[];
  edges: NarrativeEdgeBox[];
  width: number;
  height: number;
}

/**
 * Слой каждого узла: на единицу больше самого глубокого предка.
 *
 * Цикл не ломает раскладку: предок, до которого ещё не дошли, просто не даёт
 * глубины, и узел встаёт в начало. Ошибку показывает `validateGraph`, а карта
 * обязана остаться рисуемой — иначе один цикл скрыл бы всю книгу.
 */
export function layoutNarrative(nodes: NarrativeNode[], edges: NarrativeEdge[]): NarrativeLayout {
  const layerOf = new Map<string, number>();
  for (const node of nodes) {
    const depths = node.predecessors
      .map(id => layerOf.get(id))
      .filter((value): value is number => typeof value === 'number');
    layerOf.set(node.id, depths.length > 0 ? Math.max(...depths) + 1 : 0);
  }

  const rowsInLayer = new Map<number, number>();
  const boxes = new Map<string, NarrativeNodeBox>();
  let maxLayer = 0;
  let maxRow = 0;

  for (const node of nodes) {
    const layer = layerOf.get(node.id) ?? 0;
    const row = rowsInLayer.get(layer) ?? 0;
    rowsInLayer.set(layer, row + 1);
    maxLayer = Math.max(maxLayer, layer);
    maxRow = Math.max(maxRow, row);
    boxes.set(node.id, {
      id: node.id,
      node,
      layer,
      x: PADDING + layer * (NODE_WIDTH + COLUMN_GAP),
      y: PADDING + row * (NODE_HEIGHT + ROW_GAP),
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    });
  }

  const edgeBoxes: NarrativeEdgeBox[] = [];
  for (const edge of edges) {
    const from = boxes.get(edge.from);
    const to = boxes.get(edge.to);
    if (!from || !to) continue;
    // Тип ребра определяется приёмником: вход в вариант — ветка, два предка — слияние.
    const kind: NarrativeEdgeKind =
      to.node.predecessors.length > 1 ? 'merge' : to.node.branchId ? 'branch' : 'mainline';
    edgeBoxes.push({ from, to, kind });
  }

  return {
    nodes: [...boxes.values()],
    edges: edgeBoxes,
    width: PADDING * 2 + (maxLayer + 1) * NODE_WIDTH + maxLayer * COLUMN_GAP,
    height: PADDING * 2 + (maxRow + 1) * NODE_HEIGHT + maxRow * ROW_GAP,
  };
}

/** Кубическая кривая от правого края источника к левому краю приёмника. */
export function edgePath(edge: NarrativeEdgeBox): string {
  const x1 = edge.from.x + edge.from.width;
  const y1 = edge.from.y + edge.from.height / 2;
  const x2 = edge.to.x;
  const y2 = edge.to.y + edge.to.height / 2;
  const bend = Math.max(28, (x2 - x1) / 2);
  return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
}

/**
 * Обрезка названия: SVG не умеет `truncate`, а перенос строк ломает раскладку.
 * Полное название автор видит в подписи узла и в панели действий.
 */
export function clipNodeTitle(title: string, max = 22): string {
  const clean = title.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}
