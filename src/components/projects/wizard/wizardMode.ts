/**
 * Режим работы мастера: кто пишет текст главы.
 *
 * Почему это чистая функция, а не флажок в разметке: режим задаёт **стартовый**
 * состав этапов, а состав потом редактируется в плитке «Этапы». Одно правило
 * (`modeToSteps`) читают плитка первого шага, черновик и тесты, поэтому список
 * этапов не расползается по трём местам.
 *
 * Граница режимов:
 *  - `ai`     — «ИИ пишет»: план, текст, мир;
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

export const WIZARD_MODES: WizardModeInfo[] = [
  {
    id: 'ai',
    label: 'ИИ пишет',
    hint: 'План, текст и обновление Библии — агентами',
    steps: ['plan', 'text', 'world'],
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
 * Полный профиль рассказа (`collection-full`): план, текст, критика, ревизия,
 * мир. Новый сборник в режиме «ИИ пишет» стартует именно с него — иначе
 * рекомендованный набор из `workTypes` не применялся бы, и «Полный рассказ»
 * оставался бы без критики и ревизии.
 */
export const COLLECTION_FULL_STEPS: GenerationStepId[] = [
  'plan',
  'text',
  'critique',
  'revision',
  'world',
];

/**
 * Стартовый состав с учётом типа: сборник в «ИИ пишет» получает полный профиль
 * рассказа (критика и ревизия), а не короткий книжный контур.
 */
export function stepsForKind(kind: BookKind, mode: WizardMode): GenerationStepId[] {
  return kind === 'collection' && mode === 'ai' ? [...COLLECTION_FULL_STEPS] : modeToSteps(mode);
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
