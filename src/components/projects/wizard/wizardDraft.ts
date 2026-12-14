/**
 * Черновик мастера: данные, а не разметка.
 *
 * Здесь только чистые правила — «что считать значимым вводом», как собрать
 * черновик и как его прочитать. Запись в книгу живёт в сторе
 * (`saveWizardDraft`), ритм автосохранения — в `useWizardDraftBook`.
 */
import { DEFAULT_CHAPTER_WORD_RANGE } from '../../../utils/chapterVolume';
import { sessionOrDefaultChannel } from '../../../utils/launchChannel';
import type { GenerationStepId } from '../../../types/book';
import type { StageMode } from '../../../types/pipeline';
import type { WizardDraft, WizardDraftFields } from '../../../types/wizardDraft';
import { modeToSteps } from './wizardMode';

/**
 * Версия схемы черновика: несовпавшую запись просто не восстанавливаем.
 *
 * v2 добавила `mode` (режим работы), v3 — набор промптов, свои агенты и режимы
 * этапов. Черновики прежних версий не читаются: архивных миграций в проекте нет,
 * а «полувосстановленный» мастер хуже чистого. Автор видит одну тихую строку
 * «Черновик ранней версии: поля не восстановлены» — это не ошибка.
 */
const WIZARD_DRAFT_VERSION = 3;

/**
 * Режимы этапов черновика — канал сессии с поправкой на настройку.
 *
 * Аргумент нужен вызывающему, который уже прочитал сессию (подписка на экране);
 * без него решение берётся у шва (`sessionOrDefaultChannel`) в момент вызова.
 */
export function defaultDraftStageModes(
  channel: StageMode = sessionOrDefaultChannel()
): Record<GenerationStepId, StageMode> {
  return { plan: channel, text: channel, world: channel, critique: channel, revision: channel };
}

/**
 * Есть ли у черновика название. Пока его нет, книга-черновик не создаётся:
 * «Без названия» в списке книг — мусор, который автор потом вычищает руками.
 * Значимый, но безымянный ввод (жанр, авторы, объём) остаётся только в форме
 * мастера и в памяти шага.
 */
export function hasWizardTitle(fields: WizardDraftFields | null | undefined): boolean {
  return !!fields?.title.trim();
}

/** Подпись книги-черновика, которую не выбирал автор (историческое «Без названия»). */
export const UNTITLED_DRAFT_TITLE = 'Без названия';

/**
 * Пустой черновик мастера — по метаданным индекса: ни названия, ни жанра, ни
 * слов. Такие книги копились прежними сборками и их предлагается убрать одной
 * строкой в «Проектах». Признак `wizardDraft` проверяет вызывающий: книга,
 * созданная автором руками, под уборку не попадает.
 */
export function isEmptyWizardDraftMeta(meta: {
  title?: string;
  genre?: string;
  totalWords?: number;
}): boolean {
  const title = (meta.title || '').trim();
  if (title && title !== UNTITLED_DRAFT_TITLE) return false;
  if ((meta.genre || '').trim()) return false;
  return (meta.totalWords ?? 0) === 0;
}

/** Черновик без шума в списке: пустая форма книги не создаёт. */
export function isWizardDraftMeaningful(fields: WizardDraftFields | null | undefined): boolean {
  if (!fields) return false;
  if (fields.title.trim() || fields.synopsis.trim()) return true;
  if (fields.briefRaw.trim() || fields.creativeBrief) return true;
  if (fields.style.selectedGenres.length > 0 || fields.style.selectedAuthors.length > 0) return true;
  if (fields.style.customToneInstructions.trim()) return true;
  // Объём: сдвиг от дефолта — тоже значимый ввод (автор уже что-то решил).
  if (fields.chapterWordRange.min !== DEFAULT_CHAPTER_WORD_RANGE.min) return true;
  if (fields.chapterWordRange.max !== DEFAULT_CHAPTER_WORD_RANGE.max) return true;
  return false;
}

/** Собрать черновик из состояния мастера. */
export function toWizardDraft(
  fields: WizardDraftFields,
  step: number,
  savedAt: number = Date.now()
): WizardDraft {
  return { version: WIZARD_DRAFT_VERSION, step, savedAt, fields };
}

/**
 * Прочитать черновик из книги: `null` — записи нет или схема незнакомая.
 * Поля достраиваются безопасно: старые черновики не роняют мастер.
 */
export function fromWizardDraft(draft: WizardDraft | undefined): WizardDraftFields | null {
  if (!draft || draft.version !== WIZARD_DRAFT_VERSION || !draft.fields) return null;
  const fields = draft.fields;
  return {
    ...fields,
    title: fields.title ?? '',
    synopsis: fields.synopsis ?? '',
    briefRaw: fields.briefRaw ?? '',
    creativeBrief: fields.creativeBrief ?? null,
    chapterWordRange: fields.chapterWordRange ?? { ...DEFAULT_CHAPTER_WORD_RANGE },
    // Старые черновики со своим составом читаются как есть; только запись без
    // поля `steps` получает текущий дефолт «ИИ пишет» — полный контур.
    steps: fields.steps ?? modeToSteps('ai'),
    // Поля v3 читаются терпимо: запись без них (или с частичным набором) не
    // роняет мастер, а получает нейтральные значения сессии.
    promptSetOverride: fields.promptSetOverride ?? null,
    customStages: fields.customStages ?? [],
    stageModes: { ...defaultDraftStageModes(), ...(fields.stageModes ?? {}) },
    stageModePreset: fields.stageModePreset ?? 'custom',
    style: {
      selectedGenres: fields.style?.selectedGenres ?? [],
      selectedAuthors: fields.style?.selectedAuthors ?? [],
      customToneInstructions: fields.style?.customToneInstructions ?? '',
    },
  };
}

/**
 * Подпись набираемых текстов: меняется на каждом нажатии, поэтому её запись
 * идёт с дебаунсом — иначе черновик писался бы на каждую клавишу.
 */
export function wizardTypedSignature(fields: WizardDraftFields): string {
  return JSON.stringify([
    fields.title,
    fields.synopsis,
    fields.briefRaw,
    fields.style.customToneInstructions,
  ]);
}

/**
 * Подпись дискретных решений: шаг мастера, состав этапов, каналы, режимы, тип.
 *
 * Такое изменение — одно действие автора, и оно пишется сразу, без дебаунса:
 * иначе перезагрузка в окне 800 мс теряла последний шаг и выбранные этапы.
 */
export function wizardDecisionSignature(fields: WizardDraftFields, step: number): string {
  return JSON.stringify({
    ...fields,
    title: undefined,
    synopsis: undefined,
    briefRaw: undefined,
    style: undefined,
    step,
  });
}

/** Шаг возврата: не выходим за пределы мастера при испорченном черновике. */
export function clampDraftStep(step: number, total: number): number {
  if (!Number.isFinite(step)) return 0;
  return Math.min(Math.max(0, Math.round(step)), Math.max(0, total - 1));
}
