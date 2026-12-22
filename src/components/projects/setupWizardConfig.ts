import { BookOpen, Layers, Rocket, Server, Sparkles } from 'lucide-react';
import { AgentId, BuiltInAgentId } from '../../types/agent';
import { BookForm, BookKind, GenerationStepId } from '../../types/book';
import type { WizardStageModePreset } from '../../types/wizardDraft';
import { PipelineStageIcon, PipelineStageKind, StageMode } from '../../types/pipeline';
import { BUILTIN_PIPELINES } from '../../data/pipelines';

/**
 * Шаги мастера настройки книги (порядок задаёт прогресс-бар). Их четыре.
 *
 * Почему четыре: выбор канала (внешний чат бесплатный и без ключа) и выбор
 * провайдера — одно решение. Пока они стояли на разных шагах, автор узнавал про
 * бесплатный чат уже после того, как выбрал провайдера, и возвращался назад.
 * Внутри третьего шага порядок плиток повторяет порядок решений:
 * канал → тон → провайдер → этапы.
 */
export const WIZARD_STEPS = [
  { id: 'idea-style', title: 'Идея и стиль', icon: Sparkles },
  { id: 'scope', title: 'Объём и план', icon: Layers },
  { id: 'agents', title: 'Как работают агенты', icon: Server },
  { id: 'launch', title: 'Запуск', icon: Rocket },
] as const;

/** Короткий авторский мастер: один экран «О книге» без ИИ-опросов. */
export const WIZARD_SELF_STEPS = [
  { id: 'about', title: 'О книге', icon: BookOpen },
] as const;

export type WizardStepId = (typeof WIZARD_STEPS)[number]['id'];

export interface WizardFlowStep {
  id: string;
  title: string;
  icon: typeof BookOpen;
}

/** Шаги мастера по режиму написания: у «Я пишу сам» один короткий экран. */
export function wizardFlowSteps(mode: 'self' | 'assist' | 'ai'): readonly WizardFlowStep[] {
  return mode === 'self' ? WIZARD_SELF_STEPS : WIZARD_STEPS;
}

/** Короткое описание цели каждого шага — общий заголовок шага в мастере. */
export const WIZARD_STEP_DESCRIPTIONS: Record<WizardStepId, string> = {
  'idea-style':
    'Режим работы, название, жанры и идея, авторы-эталоны стиля и тон повествования.',
  scope: 'Определите объём книги и способ построения общего плана.',
  agents:
    'Сначала канал — API, внешний чат или смешанный, — затем тон, провайдер и состав этапов.',
  launch: 'Проработайте замысел через API или в чате и запустите создание книги.',
};

/**
 * Порядок этапов пайплайна главы в мастере: «Мир» всегда последним.
 *
 * «Мир» обновляет Библию мира по готовому тексту, поэтому он не может стоять
 * раньше правок текста (редактуры и ревизии) — иначе дифф считается по тексту,
 * который через шаг изменится. Это не «рекомендация»: порядок нормализуется и
 * при переключении галочек, и при добавлении своих агентов.
 */
export const WIZARD_STEP_ORDER: GenerationStepId[] = [
  'plan',
  'text',
  'critique',
  'revision',
  'world',
];

/** Упорядочивает выбранные шаги: «Мир» последним, остальные — по WIZARD_STEP_ORDER. */
export function orderWizardSteps(steps: GenerationStepId[]): GenerationStepId[] {
  const known = WIZARD_STEP_ORDER.filter(step => steps.includes(step) && step !== 'world');
  // Незнакомые шаги (на будущее) не теряются, но и не встают после «Мира».
  const unknown = steps.filter(step => !WIZARD_STEP_ORDER.includes(step) && step !== 'world');
  return [...unknown, ...known, ...(steps.includes('world') ? (['world'] as GenerationStepId[]) : [])];
}

/**
 * Вставляет этап перед первым «Миром»: свои агенты и новые этапы конструктора
 * не должны оказаться после обновления Библии мира. «Мира» в списке нет —
 * этап встаёт в конец.
 */
export function insertBeforeWorld<T extends { kind: PipelineStageKind }>(
  list: T[],
  stage: T
): T[] {
  const worldIndex = list.findIndex(item => item.kind === 'world');
  if (worldIndex < 0) return [...list, stage];
  return [...list.slice(0, worldIndex), stage, ...list.slice(worldIndex)];
}

/**
 * Подписи провайдеров берутся из общего справочника (`data/providers`):
 * порядок и названия источников заданы в одном месте.
 */
export { PROVIDER_LABELS } from '../../data/providers';

export type TempPreset = 'genre' | 'precise' | 'balanced' | 'creative';

interface TempPresetInfo {
  label: string;
  hint: string;
  /**
   * Температуры пресета. У «По жанру» пусто: значения уже лежат в дефолтах
   * жанрового набора, и записывать их в конфиг нельзя — иначе у пользователя
   * появится «свой» конфиг, который перестанет обновляться вместе с набором и
   * помешает «К стандартным промптам».
   */
  temps: Partial<Record<AgentId, number>>;
}

export const TEMP_PRESETS: Record<TempPreset, TempPresetInfo> = {
  genre: {
    label: 'По жанру',
    hint: 'Температуры жанрового набора — уже действуют',
    temps: {},
  },
  precise: {
    label: 'Точный',
    hint: 'Меньше выдумки, строгий канон',
    temps: {
      outliner: 0.5,
      writer: 0.55,
      editor: 0.3,
      entityExtractor: 0.2,
      continuityChecker: 0.2,
      betaReader: 0.5,
      critic: 0.3,
      reviser: 0.5,
    },
  },
  balanced: {
    label: 'Сбалансированный',
    hint: 'Заводские значения по умолчанию',
    temps: {
      outliner: 0.7,
      writer: 0.75,
      editor: 0.4,
      entityExtractor: 0.2,
      continuityChecker: 0.2,
      betaReader: 0.7,
      critic: 0.3,
      reviser: 0.7,
    },
  },
  creative: {
    label: 'Креативный',
    hint: 'Живее язык, больше образности',
    temps: {
      outliner: 0.85,
      writer: 0.9,
      editor: 0.5,
      entityExtractor: 0.2,
      continuityChecker: 0.2,
      betaReader: 0.85,
      critic: 0.4,
      reviser: 0.85,
    },
  },
};

/** Соответствие шага пайплайна и агента по умолчанию. */
export const STEP_TO_DEFAULT_AGENT: Record<GenerationStepId, BuiltInAgentId> = {
  plan: 'outliner',
  text: 'writer',
  world: 'entityExtractor',
  critique: 'critic',
  revision: 'reviser',
};

/** Тип этапа (kind) для шага пайплайна. */
export const STEP_TO_KIND: Record<GenerationStepId, PipelineStageKind> = {
  plan: 'plan',
  text: 'prose',
  world: 'world',
  critique: 'analysis',
  revision: 'revision',
};

/** Иконка этапа для шага пайплайна. */
export const STEP_TO_ICON: Record<GenerationStepId, PipelineStageIcon> = {
  plan: 'plan',
  text: 'pen',
  world: 'globe',
  critique: 'star',
  revision: 'wand',
};

/**
 * Пресеты режимов этапов в мастере — задают `mode` выбранным шагам.
 *
 * Синоним доменного типа черновика: значения объявлены один раз в
 * `types/wizardDraft.ts`, потому что черновик книги — данные, а не разметка.
 */
export type StageModePresetId = WizardStageModePreset;

/**
 * «Применить этапы» — объединение, а не перезапись.
 *
 * Рекомендованный контур жанра **добавляет** недостающие этапы к уже выбранным:
 * перезапись стирала сделанный автором выбор (снятую «Критику», добавленную
 * «Ревизию»), и кнопка-подсказка молча ломала настройку. «Мир» уходит последним
 * тем же правилом, что и везде (`orderWizardSteps`).
 */
export function mergeGenreStageHint(
  current: GenerationStepId[],
  hint: GenerationStepId[]
): { steps: GenerationStepId[]; added: GenerationStepId[] } {
  const merged = orderWizardSteps([...new Set([...current, ...hint])]);
  return { steps: merged, added: merged.filter(step => !current.includes(step)) };
}

/**
 * Завершить мастер можно всегда: название необязательно (подставится «Новая
 * книга»), а пустой набор этапов означает ручное письмо и при завершении
 * получает безопасный минимум «Мир». Настройка не должна держать автора в
 * тупике из-за необязательного поля.
 */
export function canFinishWizard(_title: string, _steps: GenerationStepId[]): boolean {
  return true;
}

interface StageModePreset {
  id: StageModePresetId;
  label: string;
  hint: string;
}

/** Пресет из общего реестра: имя и описание живут там, а не второй копией. */
const BUILTIN_PRESET_BY_ID = new Map(BUILTIN_PIPELINES.map(preset => [preset.id, preset]));

function presetLabel(id: string): string {
  return BUILTIN_PRESET_BY_ID.get(id)?.name ?? id;
}

/**
 * Пресеты режимов этапов — **единственное** место, где они перечислены.
 *
 * Раньше ту же сетку рендерили «Канал» и «Этапы» одного шага: один вопрос
 * задавался дважды, а ответ читался как два разных решения. Теперь пресет
 * выбирается только в плитке «Канал» (`WizardStepAgents`), а «Этапы» отвечают за
 * состав и ручную правку режима каждого этапа.
 *
 * Подписи приходят из `BUILTIN_PIPELINES`: пресет в мастере и в списке называется
 * одинаково. Подсказки в мастере говорят про его контур
 * (пять этапов и свои агенты), а не про «все восемь»: обещать этапы, которых на
 * шаге не видно, нельзя. Литералом остаётся только «Свой».
 */
const WIZARD_PRESET_HINTS: Partial<Record<string, string>> = {
  economy: 'План, текст и ревизия — во внешнем чате, проверки и «Мир» — через API',
  free: 'Все этапы этого контура вручную во внешнем чате, ключ API не нужен',
  premium: 'Все этапы этого контура через API-провайдера, без ручных вставок',
};

export const STAGE_MODE_PRESETS: StageModePreset[] = [
  { id: 'economy', label: presetLabel('economy'), hint: WIZARD_PRESET_HINTS.economy ?? '' },
  { id: 'free', label: presetLabel('free'), hint: WIZARD_PRESET_HINTS.free ?? '' },
  { id: 'premium', label: presetLabel('premium'), hint: WIZARD_PRESET_HINTS.premium ?? '' },
  {
    id: 'custom',
    label: 'Свой',
    hint: 'Режимы этапов задаются вручную в конструкторе пайплайнов',
  },
];

/** Шаги с текстовыми агентами — им особенно подходит бесплатный внешний чат. */
const PRESET_TEXT_STEPS: GenerationStepId[] = ['plan', 'text', 'revision'];

/**
 * Какой пресет соответствует текущим режимам этапов.
 *
 * Нужен, чтобы плитка «Канал» на старте называла то, что действительно
 * настроено: при внешнем канале по умолчанию все этапы идут в чат, и «Свой»
 * читался как «настроено вручную», хотя автор ничего не трогал. Поле черновика
 * (`stageModePreset`) при этом остаётся — здесь считается только его стартовое
 * значение.
 *
 * Пустой состав и режим `auto` — всегда «Свой»: угадывать за автора нельзя.
 */
export function matchStageModePreset(
  modes: Record<GenerationStepId, StageMode>,
  steps: GenerationStepId[]
): StageModePresetId {
  if (steps.length === 0) return 'custom';
  if (steps.every(step => modes[step] === 'external')) return 'free';
  if (steps.every(step => modes[step] === 'api')) return 'premium';
  const economy = applyStageModePreset('economy', steps);
  return steps.every(step => (modes[step] ?? 'api') === economy[step]) ? 'economy' : 'custom';
}

/** Применяет пресет к выбранным шагам: возвращает карту режимов для них. */
export function applyStageModePreset(
  preset: Exclude<StageModePresetId, 'custom'>,
  steps: GenerationStepId[]
): Record<GenerationStepId, StageMode> {
  const result = {} as Record<GenerationStepId, StageMode>;
  for (const step of steps) {
    if (preset === 'premium') result[step] = 'api';
    else if (preset === 'free') result[step] = 'external';
    else result[step] = PRESET_TEXT_STEPS.includes(step) ? 'external' : 'api';
  }
  return result;
}

/**
 * Подпись главной кнопки мастера: у сборника свой глагол, а не «создать книгу».
 *
 * Возврат в незавершённую настройку (`resuming`) не создаёт вторую книгу, поэтому
 * и подпись другая: «Завершить настройку».
 */
export function finishButtonLabel(
  kind: BookKind,
  isCreating: boolean,
  resuming = false,
  form?: BookForm
): string {
  if (resuming) return isCreating ? 'Завершаем настройку...' : 'Завершить настройку';
  const resolvedForm: BookForm =
    form ?? (kind === 'collection' ? 'collection' : kind === 'story' ? 'story' : 'novel');
  const labels: Record<BookForm, [string, string]> = {
    novel: ['Создаём роман...', 'Создать роман'],
    novella: ['Создаём повесть...', 'Создать повесть'],
    story: ['Создаём рассказ...', 'Создать рассказ'],
    collection: ['Создаём сборник...', 'Создать сборник'],
    other: ['Создаём произведение...', 'Создать произведение'],
  };
  return labels[resolvedForm][isCreating ? 0 : 1];
}
