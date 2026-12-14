/**
 * Beat: тип сцены — инструмент разнообразия.
 *
 * Сам контракт сцены живёт в `ScenePlan` (goal/obstacle/turn/decision/cost/…),
 * бит и уникальное действие добавляются туда же, чтобы не плодить вторую
 * параллельную модель истории.
 */

/** Тип сцены/бита. */
export type Beat =
  | 'discovery'
  | 'confrontation'
  | 'negotiation'
  | 'trial'
  | 'escape'
  | 'chase'
  | 'betrayal'
  | 'intimate'
  | 'public'
  | 'failure'
  | 'recovery'
  | 'preparation'
  | 'consequence'
  | 'sacrifice'
  | 'ritual'
  | 'investigation';

export const BEATS: Beat[] = [
  'discovery',
  'confrontation',
  'negotiation',
  'trial',
  'escape',
  'chase',
  'betrayal',
  'intimate',
  'public',
  'failure',
  'recovery',
  'preparation',
  'consequence',
  'sacrifice',
  'ritual',
  'investigation',
];

export function isBeat(value: string): value is Beat {
  return (BEATS as string[]).includes(value);
}
