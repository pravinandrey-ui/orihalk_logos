import type { BookForm } from '../types/book';
import type { WizardDraftMode } from '../types/wizardDraft';
import {
  isInterfaceComplexity,
  type InterfaceComplexity,
} from './interfaceMode';
import { THEMES, type Theme } from './theme';
import {
  EDITOR_FONT_FAMILIES,
  EDITOR_FONT_SIZES,
  EDITOR_LINE_HEIGHTS,
  type EditorFontFamily,
  type EditorFontSize,
  type EditorLineHeight,
} from './uiPrefs';

const SURVEY_KEY = 'orichalc.onboardingSurvey';

/**
 * Версия схемы ответов. Старые записи `{ done: true }` без `version` относятся
 * к прошлому опросу: новый опрос показывается один раз даже в старых профилях.
 */
export const ONBOARDING_SURVEY_VERSION = 2;

export interface OnboardingSurveyState {
  version: number;
  done: boolean;
  mode?: WizardDraftMode;
  form?: BookForm;
  complexity?: InterfaceComplexity;
  theme?: Theme;
  fontFamily?: EditorFontFamily;
  fontSize?: EditorFontSize;
  lineHeight?: EditorLineHeight;
}

/** Ответы, которые сохраняет опрос; всё необязательно — «Пропустить» пишет только `done`. */
export type OnboardingSurveyAnswer = Omit<OnboardingSurveyState, 'version' | 'done'>;

const FORMS: readonly BookForm[] = ['novel', 'novella', 'story', 'collection', 'other'];
const MODES: readonly WizardDraftMode[] = ['self', 'assist', 'ai'];

const isForm = (value: unknown): value is BookForm =>
  typeof value === 'string' && FORMS.includes(value as BookForm);
const isMode = (value: unknown): value is WizardDraftMode =>
  typeof value === 'string' && MODES.includes(value as WizardDraftMode);
const isTheme = (value: unknown): value is Theme =>
  typeof value === 'string' && (THEMES as readonly string[]).includes(value);
const isFontFamily = (value: unknown): value is EditorFontFamily =>
  typeof value === 'string' &&
  (EDITOR_FONT_FAMILIES as readonly string[]).includes(value);
const isFontSize = (value: unknown): value is EditorFontSize =>
  typeof value === 'number' && (EDITOR_FONT_SIZES as readonly number[]).includes(value);
const isLineHeight = (value: unknown): value is EditorLineHeight =>
  typeof value === 'number' && (EDITOR_LINE_HEIGHTS as readonly number[]).includes(value);

/**
 * Ответы стартового опроса. Необязательны: он показывает предпочтения для
 * мастера новой книги и больше не появляется после «Начать» или «Пропустить».
 */
function readRaw(): string | null {
  try {
    return localStorage.getItem(SURVEY_KEY);
  } catch {
    return null;
  }
}

function writeRaw(value: string): void {
  try {
    localStorage.setItem(SURVEY_KEY, value);
  } catch {
    // Недоступное хранилище: опрос просто покажется в следующий раз.
  }
}

export function readOnboardingSurvey(): OnboardingSurveyState {
  const raw = readRaw();
  if (!raw) return { version: ONBOARDING_SURVEY_VERSION, done: false };
  try {
    const parsed = JSON.parse(raw) as Partial<OnboardingSurveyState> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { version: ONBOARDING_SURVEY_VERSION, done: false };
    }
    // Легаси-запись без версии — ответ старого опроса. Такой профиль должен
    // увидеть новый опрос один раз, даже если там уже стояло `done: true`.
    if (parsed.version !== ONBOARDING_SURVEY_VERSION) {
      return { version: ONBOARDING_SURVEY_VERSION, done: false };
    }
    return {
      version: ONBOARDING_SURVEY_VERSION,
      done: parsed.done === true,
      ...(isMode(parsed.mode) ? { mode: parsed.mode } : {}),
      ...(isForm(parsed.form) ? { form: parsed.form } : {}),
      ...(isInterfaceComplexity(parsed.complexity) ? { complexity: parsed.complexity } : {}),
      ...(isTheme(parsed.theme) ? { theme: parsed.theme } : {}),
      ...(isFontFamily(parsed.fontFamily) ? { fontFamily: parsed.fontFamily } : {}),
      ...(isFontSize(parsed.fontSize) ? { fontSize: parsed.fontSize } : {}),
      ...(isLineHeight(parsed.lineHeight) ? { lineHeight: parsed.lineHeight } : {}),
    };
  } catch {
    return { version: ONBOARDING_SURVEY_VERSION, done: false };
  }
}

export function saveOnboardingSurvey(answer: OnboardingSurveyAnswer = {}): void {
  writeRaw(
    JSON.stringify({
      version: ONBOARDING_SURVEY_VERSION,
      done: true,
      ...(answer.mode && isMode(answer.mode) ? { mode: answer.mode } : {}),
      ...(answer.form && isForm(answer.form) ? { form: answer.form } : {}),
      ...(answer.complexity && isInterfaceComplexity(answer.complexity)
        ? { complexity: answer.complexity }
        : {}),
      ...(answer.theme && isTheme(answer.theme) ? { theme: answer.theme } : {}),
      ...(answer.fontFamily && isFontFamily(answer.fontFamily)
        ? { fontFamily: answer.fontFamily }
        : {}),
      ...(answer.fontSize && isFontSize(answer.fontSize) ? { fontSize: answer.fontSize } : {}),
      ...(answer.lineHeight && isLineHeight(answer.lineHeight)
        ? { lineHeight: answer.lineHeight }
        : {}),
    } satisfies OnboardingSurveyState)
  );
}
