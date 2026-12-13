/** Режим канала этапа: явный API, внешний чат или выбор по наличию ключа. */
export type PipelineStepMode = 'api' | 'external' | 'auto';

/** Короткая подпись режима для бейджа в списке этапов. */
export const STEP_MODE_LABELS: Record<PipelineStepMode, string> = {
  api: 'API',
  external: 'Чат',
  auto: 'Авто',
};

/** Полное название режима — для тултипов и списка этапов. */
export const STEP_MODE_NAMES: Record<PipelineStepMode, string> = {
  api: 'через API',
  external: 'во внешнем чате',
  auto: 'авто: API, при лимите — чат',
};

/**
 * «Авто» без ключа уходит во внешний чат — это надо называть до запуска, а не
 * показывать общее «Авто». `undefined` означает «ключ неизвестен» (старые
 * вызовы): тогда подпись остаётся прежней.
 */
export function stepModeLabel(mode: PipelineStepMode, hasKey?: boolean): string {
  return mode === 'auto' && hasKey === false ? 'Чат' : STEP_MODE_LABELS[mode];
}

export function stepModeName(mode: PipelineStepMode, hasKey?: boolean): string {
  if (mode === 'auto' && hasKey === false) return 'авто: ключа нет — внешний чат';
  return STEP_MODE_NAMES[mode];
}
