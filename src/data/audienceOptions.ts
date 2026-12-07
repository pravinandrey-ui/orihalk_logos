/**
 * Целевая аудитория: возрастные категории и фиксированный список
 * контент-предупреждений.
 *
 * Живёт в `data/`, а не в конфиге мастера, потому что эти списки нужны трём
 * слоям сразу: шагу «Идея и стиль» (`components/projects/wizard`),
 * нормализации идеи (`utils/bookIdea.ts`) и промпту мета-агента «Идея книги»
 * (`agents/runner`). Один список — одно место; иначе модель получает один
 * перечень тегов, а проверка ответа сверяется с другим.
 */
import { TARGET_AUDIENCE_AGE_LABELS, type TargetAudienceAge } from '../types/book';

/**
 * Короткие подписи для сегментов («Детская · Юношеская · Взрослая · Любая»).
 *
 * Полная подпись живёт в `types/book.ts` и уходит в промпт («Юношеская (YA)»,
 * «Без ограничений»): в сегменте плитки она не влезала и обрезалась. Короткая
 * подпись — только UI-реестр, рядом с `title` полной.
 */
const AUDIENCE_SHORT_LABELS: Record<TargetAudienceAge, string> = {
  children: 'Детская',
  ya: 'Юношеская',
  adult: 'Взрослая',
  na: 'Любая',
};

/** Варианты возрастной категории (шаг «Идея и стиль»). */
export const AUDIENCE_AGE_OPTIONS: Array<{
  value: TargetAudienceAge;
  label: string;
  shortLabel: string;
}> = (['children', 'ya', 'adult', 'na'] as TargetAudienceAge[]).map(value => ({
  value,
  label: TARGET_AUDIENCE_AGE_LABELS[value],
  shortLabel: AUDIENCE_SHORT_LABELS[value],
}));

/** Все возрастные категории в порядке селектора — проверка ответа модели. */
export const AUDIENCE_AGES: TargetAudienceAge[] = AUDIENCE_AGE_OPTIONS.map(
  option => option.value
);

/** Фиксированный список контент-предупреждений. */
export const CONTENT_WARNING_TAGS = [
  'Насилие',
  'Жестокость',
  'Романтика / секс',
  'Нецензурная лексика',
  'Употребление веществ',
  'Тяжёлые темы',
];
