/**
 * Режим работы мастера: кто пишет текст главы.
 *
 * Почему это чистая функция, а не флажок в разметке: режим задаёт **стартовый**
 * состав этапов, а состав потом редактируется в плитке «Этапы». Одно правило
 * (`modeToSteps`) читают плитка первого шага, черновик и тесты, поэтому список
 * этапов не расползается по трём местам.
 *
 * Граница режимов:
 *  - `ai`     — «ИИ пишет»: полный контур рассказа — план, текст, критика,
 *               ревизия, мир;
 *  - `assist` — «Помощники»: план, критика, ревизия, мир; текст пишет автор;
 *  - `self`   — «Я пишу сам»: только «Мир», Библия обновляется по тексту автора.
 *
 * Пустого контура нет намеренно: без «Мира» Библия перестала бы пополняться, а
 * это тихая поломка, а не выбор.
 */
import type { BookKind, GenerationStepId } from '../../../types/book';
import type { WizardDraftMode } from '../../../types/wizardDraft';

/** Режим работы мастера. Тип объявлен в домене черновика — здесь только правило. */
export type WizardMode = WizardDraftMode;

interface WizardModeInfo {
  id: WizardMode;
  label: string;
  hint: string;
  /** Стартовый состав этапов. Дальше его можно править вручную. */
  steps: GenerationStepId[];
}

/**
 * Полный контур новых проектов «ИИ пишет»: план, текст, критика, ревизия, мир.
 *
 * Один на все типы — книга, рассказ и сборник стартуют с рекомендованного
 * профиля рассказа. Короткий контур из трёх этапов остался только в старых
 * пользовательских проектах: там состав хранится в книге и не переписывается.
 */
export const FULL_STORY_STEPS: GenerationStepId[] = [
  'plan',
  'text',
  'critique',
  'revision',
  'world',
];

export const WIZARD_MODES: WizardModeInfo[] = [
  {
    id: 'ai',
    label: 'ИИ пишет',
    hint: 'План, текст, критика, ревизия и обновление Библии — агентами',
    steps: [...FULL_STORY_STEPS],
  },
  {
    id: 'assist',
    label: 'Помощники',
    hint: 'Текст пишете вы, агенты советуют и проверяют',
    steps: ['plan', 'critique', 'revision', 'world'],
  },
  {
    id: 'self',
    label: 'Я пишу сам',
    hint: 'Только «Мир»: Библия обновляется по вашему тексту',
    steps: ['world'],
  },
];

/** Стартовый состав этапов для режима. Возвращается копия: список — данные. */
export function modeToSteps(mode: WizardMode): GenerationStepId[] {
  const info = WIZARD_MODES.find(item => item.id === mode) ?? WIZARD_MODES[0];
  return [...info.steps];
}

/**
 * Стартовый состав с учётом типа.
 *
 * Тип больше не меняет контур: полный профиль «ИИ пишет» одинаков для книги,
 * рассказа и сборника, а «Помощники» и «Я пишу сам» задаются режимом. Параметр
 * типа сохранён, чтобы вызывающие (и их тесты) читали правило одним входом.
 */
export function stepsForKind(_kind: BookKind, mode: WizardMode): GenerationStepId[] {
  return modeToSteps(mode);
}

/**
 * Режим по составу этапов — для восстановления черновика и подсветки плитки.
 * Совпадения нет — `null`: состав правили руками, и «угадывать» режим нельзя.
 */
export function stepsToMode(steps: GenerationStepId[]): WizardMode | null {
  const sorted = [...steps].sort().join(',');
  const found = WIZARD_MODES.find(mode => [...mode.steps].sort().join(',') === sorted);
  return found ? found.id : null;
}
