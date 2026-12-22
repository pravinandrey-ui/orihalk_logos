import React, { useState } from 'react';
import type { BookForm } from '../../types/book';
import type { WizardMode } from '../projects/wizard/wizardMode';
import {
  readOnboardingSurvey,
  saveOnboardingSurvey,
} from '../../utils/onboardingSurvey';
import {
  INTERFACE_COMPLEXITIES,
  type InterfaceComplexity,
} from '../../utils/interfaceMode';
import { useInterfaceModeStore } from '../../stores/useInterfaceModeStore';
import { useThemeStore, type Theme } from '../../stores/useThemeStore';
import { useEditorPrefs } from '../../hooks/useEditorPrefs';
import {
  EDITOR_FONT_FAMILIES,
  EDITOR_FONT_FAMILY_LABELS,
  EDITOR_FONT_SIZES,
  EDITOR_LINE_HEIGHTS,
  setEditorPref,
  type EditorFontFamily,
  type EditorFontSize,
  type EditorLineHeight,
} from '../../utils/uiPrefs';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { STRUCTURE } from '../icons/semantics';
import { cn } from '@/lib/utils';

const MODE_OPTIONS: Array<{ id: WizardMode | 'unknown'; label: string; hint: string }> = [
  { id: 'self', label: 'Я пишу сам', hint: 'Текст за вами, ИИ — по желанию' },
  { id: 'assist', label: 'ИИ-помощники по желанию', hint: 'План, проверки и идеи — когда позовёте' },
  { id: 'unknown', label: 'Пока не знаю', hint: 'Можно поменять в любой момент' },
];

const FORM_OPTIONS: Array<{ id: BookForm; label: string }> = [
  { id: 'novel', label: 'Роман' },
  { id: 'novella', label: 'Повесть' },
  { id: 'story', label: 'Рассказ' },
  { id: 'collection', label: 'Сборник' },
  { id: 'other', label: 'Другое' },
];

const THEME_OPTIONS: Array<{ id: Theme; label: string; hint: string }> = [
  { id: 'light', label: 'Светлая', hint: 'Нейтральный белый' },
  { id: 'paper', label: 'Бумага', hint: 'Тёплая страница' },
  { id: 'contrast', label: 'Контраст', hint: 'Максимальная чёткость' },
  { id: 'dark', label: 'Тёмная', hint: 'Спокойный вечер' },
  { id: 'slate', label: 'Графит', hint: 'Холодный графит' },
  { id: 'depth', label: 'Глубина', hint: 'Тёмный синий материал' },
];

/**
 * Стеки для живого образца до применения настроек. Используются те же
 * CSS-переменные проекта, что и у `.manuscript-text`, поэтому совпадают с
 * тем, что даст `applyEditorTypography` после «Начать».
 */
const PREVIEW_FONT_STACKS: Record<EditorFontFamily, string> = {
  literata: 'var(--font-serif)',
  inter: 'var(--font-sans)',
  georgia: 'Georgia, "Times New Roman", serif',
};

function ThemeSwatch({ id }: { id: Theme }) {
  return (
    <span
      aria-hidden
      data-swatch={id}
      className="theme-swatch flex h-14 w-full flex-col justify-between rounded-lg border p-1.5"
    >
      <span className="flex items-center gap-1">
        <span className="theme-swatch-accent h-2 w-2 rounded-full" />
        <span className="h-1 w-9 rounded-full bg-current opacity-25" />
      </span>
      <span className="space-y-0.5">
        <span className="block h-1 w-full rounded-full bg-current opacity-20" />
        <span className="block h-1 w-4/5 rounded-full bg-current opacity-15" />
      </span>
    </span>
  );
}

const choiceClass = (active: boolean) =>
  cn(
    'rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
    active
      ? 'border-primary/50 bg-primary/10 shadow-sm'
      : 'border-border bg-card hover:border-primary/30 hover:bg-muted/30'
  );

/**
 * Необязательный короткий опрос при первом входе в профиль.
 *
 * Пять вопросов задают стартовые предпочтения: режим и форму мастера,
 * сложность интерфейса, тему и вид текста рукописи. «Пропустить» и «Начать»
 * закрывают его навсегда для этого профиля; пропуск ничего не меняет.
 */
export const OnboardingSurveyDialog: React.FC = () => {
  const [open, setOpen] = useState(() => !readOnboardingSurvey().done);
  const [mode, setMode] = useState<WizardMode | 'unknown'>('unknown');
  const [form, setForm] = useState<BookForm | 'unknown'>('unknown');
  const [complexity, setComplexity] = useState<InterfaceComplexity>(() =>
    useInterfaceModeStore.getState().complexity
  );
  const [theme, setTheme] = useState<Theme>(() => useThemeStore.getState().theme);
  const prefs = useEditorPrefs();
  const [fontFamily, setFontFamily] = useState<EditorFontFamily>(prefs.fontFamily);
  const [fontSize, setFontSize] = useState<EditorFontSize>(prefs.fontSize);
  const [lineHeight, setLineHeight] = useState<EditorLineHeight>(prefs.lineHeight);

  const finish = (save: boolean) => {
    if (!save) {
      // Пропуск: запоминаем только факт завершения, настройки не трогаем.
      saveOnboardingSurvey({});
      setOpen(false);
      return;
    }

    saveOnboardingSurvey({
      ...(mode !== 'unknown' ? { mode } : {}),
      ...(form !== 'unknown' ? { form } : {}),
      complexity,
      theme,
      fontFamily,
      fontSize,
      lineHeight,
    });
    useInterfaceModeStore.getState().setComplexity(complexity);
    useThemeStore.getState().setTheme(theme);
    setEditorPref('fontFamily', fontFamily);
    setEditorPref('fontSize', fontSize);
    setEditorPref('lineHeight', lineHeight);
    setOpen(false);
  };

  const previewStyle = {
    '--editor-font-family': PREVIEW_FONT_STACKS[fontFamily],
    '--editor-font-size': `${fontSize / 16}rem`,
    '--editor-line-height': String(lineHeight),
  } as React.CSSProperties;

  return (
    <ModalShell
      open={open}
      onOpenChange={next => {
        if (!next) finish(false);
      }}
      size="xl"
      icon={<STRUCTURE className="h-5 w-5" />}
      title="Как вам удобнее работать?"
      description="Несколько вопросов для старта. Ответы зададут начальные настройки — их можно поменять в любой момент."
      testId="onboarding-survey"
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => finish(false)}
            data-testid="survey-skip"
            className="rounded-xl text-xs"
          >
            Пропустить
          </Button>
          <Button
            type="button"
            onClick={() => finish(true)}
            data-testid="survey-start"
            className="rounded-xl text-xs"
          >
            Начать
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-foreground">Как вам удобнее писать?</legend>
          <p className="text-2xs leading-relaxed text-muted-foreground">
            Режим задаёт стартовый набор инструментов. Его можно поменять в любой момент.
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            {MODE_OPTIONS.map(option => {
              const active = mode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`survey-mode-${option.id}`}
                  onClick={() => setMode(option.id)}
                  className={cn(choiceClass(active), 'p-3')}
                >
                  <span className="block text-xs font-semibold text-foreground">{option.label}</span>
                  <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
                    {option.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-foreground">Что пишете?</legend>
          <div className="flex flex-wrap gap-1.5">
            {FORM_OPTIONS.map(option => {
              const active = form === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`survey-form-${option.id}`}
                  onClick={() => setForm(option.id)}
                  className={cn(
                    choiceClass(active),
                    'px-3 py-1.5 text-xs font-medium',
                    active ? 'text-primary' : 'text-zinc-600 dark:text-zinc-300'
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-foreground">Сколько показывать</legend>
          <p className="text-2xs leading-relaxed text-muted-foreground">
            Выберите, сколько разделов и инструментов видно с самого начала.
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            {INTERFACE_COMPLEXITIES.map(option => {
              const active = complexity === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`survey-complexity-${option.id}`}
                  onClick={() => setComplexity(option.id)}
                  className={cn(choiceClass(active), 'p-3')}
                >
                  <span className="block text-xs font-semibold text-foreground">{option.label}</span>
                  <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
                    {option.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-foreground">Тема оформления</legend>
          <div
            role="radiogroup"
            aria-label="Тема оформления"
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          >
            {THEME_OPTIONS.map(option => {
              const active = theme === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={option.label}
                  data-testid={`survey-theme-${option.id}`}
                  onClick={() => setTheme(option.id)}
                  className={cn(choiceClass(active), 'min-w-0 space-y-1.5 p-2')}
                >
                  <ThemeSwatch id={option.id} />
                  <span className="block truncate px-0.5 text-2xs font-semibold text-foreground">
                    {option.label}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-foreground">Вид текста рукописи</legend>
          <p className="text-2xs leading-relaxed text-muted-foreground">
            Только вид текста главы — сама рукопись не меняется.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div
              data-testid="survey-font-preview"
              className="flex min-h-[112px] items-center rounded-xl border border-border bg-muted/30 p-4"
            >
              <p className="manuscript-text text-foreground" style={previewStyle}>
                Тихий вечер опускался на порт. Маяк включился сам, и вода у причала стала похожа на
                тёмное стекло.
              </p>
            </div>

            <div className="space-y-2">
              <div className="space-y-1">
                <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Шрифт
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {EDITOR_FONT_FAMILIES.map(id => {
                    const active = fontFamily === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`survey-font-${id}`}
                        onClick={() => setFontFamily(id)}
                        className={cn(
                          choiceClass(active),
                          'px-2.5 py-1.5 text-xs font-medium',
                          active ? 'text-primary' : 'text-muted-foreground'
                        )}
                      >
                        {EDITOR_FONT_FAMILY_LABELS[id]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Размер
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {EDITOR_FONT_SIZES.map(size => {
                    const active = fontSize === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`survey-size-${size}`}
                        onClick={() => setFontSize(size)}
                        className={cn(
                          choiceClass(active),
                          'px-2.5 py-1.5 text-xs font-medium',
                          active ? 'text-primary' : 'text-muted-foreground'
                        )}
                      >
                        {size} px
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Межстрочный интервал
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {EDITOR_LINE_HEIGHTS.map(height => {
                    const active = lineHeight === height;
                    return (
                      <button
                        key={height}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`survey-leading-${height}`}
                        onClick={() => setLineHeight(height)}
                        className={cn(
                          choiceClass(active),
                          'px-2.5 py-1.5 text-xs font-medium',
                          active ? 'text-primary' : 'text-muted-foreground'
                        )}
                      >
                        {String(height).replace('.', ',')}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </fieldset>
      </div>
    </ModalShell>
  );
};
