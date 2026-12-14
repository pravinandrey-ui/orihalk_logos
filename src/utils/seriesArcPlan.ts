import { isPlotLineClosedStatus, type PlotLine } from '../types/entities';
import { generateId } from './ids';
import { asArray, asRecord, asString } from './jsonValue';
import { normalizeKey } from './strings';

/** Общий вопрос цикла, без ответа из будущих томов. */
export interface SeriesArcPlan {
  name: string;
  description: string;
  firstVolume: number;
}

export function parseSeriesArcs(raw: unknown, volumeCount: number): SeriesArcPlan[] {
  const seen = new Set<string>();
  const arcs: SeriesArcPlan[] = [];
  for (const value of asArray(raw)) {
    const entry = asRecord(value);
    const name = asString(entry?.name).trim().slice(0, 160);
    const description = asString(entry?.description).trim().slice(0, 800);
    const firstVolume = Number(entry?.firstVolume ?? 1);
    const key = normalizeKey(name);
    if (!key || !description || seen.has(key)) continue;
    // Линия, впервые появляющаяся в финале, локальна для этого тома.
    if (!Number.isInteger(firstVolume) || firstVolume < 1 || firstVolume >= volumeCount) continue;
    seen.add(key);
    arcs.push({ name, description, firstVolume });
    if (arcs.length === 12) break;
  }
  return arcs;
}

/** Один идентификатор арки, отдельные записи Библии и статусы в каждом томе. */
export function seedSeriesArcs(arcs: SeriesArcPlan[], volumeCount: number, source: PlotLine[] = []): PlotLine[][] {
  const inherited = source.filter(line => line.scope === 'series' && !isPlotLineClosedStatus(line.status));
  const existing = new Set(inherited.flatMap(line => [line.name, ...(line.aliases ?? [])]).map(normalizeKey));
  const volumes = Array.from({ length: volumeCount }, () => inherited.map((line): PlotLine => {
    const copy = structuredClone(line);
    copy.id = generateId();
    copy.seriesArcId = line.seriesArcId?.trim() || normalizeKey(line.name);
    delete copy.lastUpdatedByChapter;
    delete copy.resolutionChapter;
    delete copy.resolutionSummary;
    delete copy.storyId;
    return copy;
  }));
  for (const arc of arcs) {
    if (existing.has(normalizeKey(arc.name))) continue;
    const seriesArcId = generateId();
    for (const lines of volumes.slice(arc.firstVolume - 1)) {
      lines.push({
        id: generateId(),
        seriesArcId,
        scope: 'series',
        name: arc.name,
        description: arc.description,
        status: 'planned',
      });
    }
  }
  return volumes;
}
