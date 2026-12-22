import { useMemo, useState, type Dispatch, type FC, type SetStateAction } from 'react';
import { BookOpen, BookText, Feather, FileText, Layers, Lightbulb, Sparkles, Wand2, Wrench } from 'lucide-react';
import { GenreProfileTile } from './GenreProfileTile';
import { LoglineAssistantDialog } from './LoglineAssistantDialog';
import { WizardAgeTile } from './WizardAgeTile';
import { WizardModeTile } from './WizardModeTile';
import { WizardHumanizationLevel } from './WizardHumanizationLevel';
import { WizardOptionSegments } from './WizardOptionSegments';
import { WizardPickButton } from './WizardPickButton';
import { WizardSummaryLine, type WizardSummaryItem } from './WizardSummaryLine';
import { WizardTile, WizardTileGrid } from './WizardTile';
import { WizardTileNote } from './WizardTileNote';
import { WizardToneTile } from './WizardToneTile';
import { WizardWarningsTile } from './WizardWarningsTile';
import { WizardAiDisclaimer } from './WizardAiDisclaimer';
import { statusOf } from './wizardStatus';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import { chipClass } from '../../ui/selection';
import { countLabel } from '../../../utils/pluralize';
import { BookForm, TargetAudience } from '../../../types/book';
import { GenreChips, GenrePickerDialog } from '../../style/GenrePickerDialog';
import { StylePickerDialog } from '../../style/StylePickerDialog';
import { emitGenreEnrichment } from '../../../utils/libraryImportLauncher';
import { useStylePresets } from '../../../hooks/useStylePresets';
import type { MannerSelection } from '../../style/useMannerSelection';
import {
  BOOK_FORMS,
  BOOK_FORM_LABELS,
  BOOK_FORM_WIZARD,
  formToBookKind,
} from '../../../data/workTypes';
import type { PromptSetId } from '../../../agents/prompts/sets/types';
import { promptSetForGenres } from '../../../data/genreSets';
import type { WizardMode } from './wizardMode';
import { useUiDensity } from '../../../hooks/useUiDensity';

interface WizardStepIdeaStyleProps {
  title: string;
  setTitle: Dispatch<SetStateAction<string>>;
  /** Авторский тип произведения: роман, повесть, рассказ, сборник, другое. */
  form: BookForm;
  setForm: Dispatch<SetStateAction<BookForm>>;
  synopsis: string;
  setSynopsis: Dispatch<SetStateAction<string>>;
  /** Целевая аудитория книги (необязательна). */
  audience: TargetAudience;
  setAudience: Dispatch<SetStateAction<TargetAudience>>;
  /** Манера + жанры + тон: общая логика с модалкой стиля. */
  manner: MannerSelection;
  /** Канонизированный список жанров (без стилевых приёмов). */
  allGenres: string[];
  /** «Популярная» полка жанров с учётом оверлея Библиотеки. */
  popularGenres?: string[];
  /** Открыть мастер своего стиля через внешний чат. */
  onOpenCustomStyle: () => void;
  /** Набор промптов, который получит книга (по жанру, с ручным переопределением). */
  promptSetId: PromptSetId;
  /** Ручной выбор набора в мастере (запись в книгу происходит при создании). */
  onSelectPromptSet: (setId: PromptSetId | null) => void;
  /** Режим работы: задаёт стартовый состав этапов. */
  mode: WizardMode;
  onModeChange: (mode: WizardMode) => void;
}

/** Сегменты авторского типа произведения: подписи — из `data/workTypes.ts`. */
const FORM_ICONS: Record<BookForm, typeof Feather> = {
  novel: BookOpen,
  novella: BookText,
  story: Feather,
  collection: Layers,
  other: FileText,
};

/**
 * Шаг «Идея и стиль» — сетка плиток в порядке заполнения: название (вся строка) →
 * идея (вся строка) → тип | режим → жанры | стиль → тон и пожелания | набор
 * промптов → возраст | контент-предупреждения.
 *
 * Сводка плитки отвечает на один вопрос — «задано ли»: у свободного текста это
 * статус (`statusOf`), у закрытого выбора — значение, иначе в свёрнутой плитке его
 * не видно. Значение свободного текста в сводке не повторяется: оно стоит в поле,
 * где его и правят.
 */
export const WizardStepIdeaStyle: FC<WizardStepIdeaStyleProps> = ({
  title,
  setTitle,
  form,
  setForm,
  synopsis,
  setSynopsis,
  audience,
  setAudience,
  manner,
  allGenres,
  popularGenres,
  onOpenCustomStyle,
  promptSetId,
  onSelectPromptSet,
  mode,
  onModeChange,
}) => {
  const [genreDialogOpen, setGenreDialogOpen] = useState(false);
  // На телефоне автофокус поднимает клавиатуру поверх нижнего листа и прячет
  // шаг, который автор ещё не видел.
  const { isCompact } = useUiDensity();
  const [styleDialogOpen, setStyleDialogOpen] = useState(false);
  const [loglineOpen, setLoglineOpen] = useState(false);

  const { genrePresets, customPresets } = useStylePresets();

  const autoDetectedSet = useMemo(
    () => promptSetForGenres(manner.selectedGenres),
    [manner.selectedGenres]
  );
  const kind = formToBookKind(form);
  const formCopy = BOOK_FORM_WIZARD[form];
  // Сборник работает только на своём наборе: тексты рассказов держат дисциплину цикла.
  const promptSetLocked = kind === 'collection';
  const tone = manner.customToneInstructions;
  const expectation = audience.readerExpectation ?? '';
  const warnings = audience.contentWarnings ?? [];

  /**
   * Сводка плитки — **состояние**, одна формулировка на все плитки:
   * «Не задано» / «3 жанра» / «манера выбрана». Приглашение живёт в теле
   * (`WizardTileNote`), иначе один факт звучит дважды.
   */
  const genreSummary =
    manner.selectedGenres.length === 0
      ? statusOf(false)
      : countLabel(manner.selectedGenres.length, ['жанр', 'жанра', 'жанров']);
  const mannerSummary = manner.manner
    ? `${manner.manner.isGenreManner ? 'Манера жанра' : 'Манера'}: «${manner.manner.name}»`
    : statusOf(false);

  const summaryItems: WizardSummaryItem[] = [
    { label: BOOK_FORM_LABELS[form] },
    { label: `Название — ${statusOf(title.trim().length > 0)}` },
    { label: genreSummary },
    { label: mannerSummary },
    { label: `Тон — ${statusOf(tone.trim().length > 0)}` },
  ];

  const clearManner = manner.clearManner;

  return (
    <div className="space-y-3">
      <WizardTileGrid>
        {/* 1. Название — вся строка: поле главное, усечение здесь недопустимо. */}
        <WizardTile
          icon={BookOpen}
          title={formCopy.titleLabel}
          summary={statusOf(title.trim().length > 0)}
          span={2}
          collapsible={false}
          highlight={!title.trim()}
          testId="wizard-tile-title"
        >
          <Input
            placeholder="«Пепел и звёзды»"
            value={title}
            onChange={event => setTitle(event.target.value)}
            className="h-11 w-full rounded-xl text-base font-semibold"
            autoFocus={!isCompact}
            aria-label={formCopy.titleLabel}
            data-testid="wizard-title-input"
          />
        </WizardTile>

        {/* 2. Идея / логлайн — сразу под названием: так приходит мысль, и тип с
            жанром выбираются уже под неё. Раскрыта при пустом тексте: с
            заполненным логлайном шаг снова укладывается в один–два экрана. */}
        <WizardTile
          icon={Sparkles}
          title={kind === 'collection' ? 'О чём сборник' : 'Идея / логлайн'}
          summary={statusOf(synopsis.trim().length > 0)}
          span={2}
          defaultOpen={!synopsis.trim()}
          testId="wizard-tile-idea"
          action={
            <button
              type="button"
              onClick={() => setLoglineOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg text-2xs font-medium text-primary hover:text-primary/80"
            >
              <Wand2 className="h-3.5 w-3.5" /> Проработать в чате
            </button>
          }
        >
          {/* Ограничение высоты: мастер не должен занимать весь экран из-за
              длинного логлайна — дальше текст скроллится внутри поля. */}
          <Textarea
            placeholder={
              kind === 'collection'
                ? 'Общая тема, атмосфера и тон сборника. Отдельные рассказы соберём на шаге «Рассказы».'
                : 'О чём история? Главный герой, конфликт и ставка. Можно черново — структуру соберём на шаге «Запуск».'
            }
            value={synopsis}
            onChange={event => setSynopsis(event.target.value)}
            rows={3}
            aria-label="Логлайн"
            className="max-h-[150px] overflow-y-auto rounded-xl text-xs leading-relaxed"
          />
          <p className="text-2xs text-muted-foreground">
            Основа для агентов. Полная проработка замысла — на шаге «Запуск».
          </p>
        </WizardTile>

        {/* 3. Тип произведения | режим работы — короткие решения одной длины. */}
        <WizardTile
          icon={Layers}
          title="Тип произведения"
          summary={BOOK_FORM_LABELS[form]}
          span={1}
          collapsible={false}
          testId="wizard-tile-kind"
        >
          <WizardOptionSegments<BookForm>
            value={form}
            onChange={setForm}
            ariaLabel="Тип произведения"
            testIdPrefix="wizard-kind"
            // Подсказка описывает **выбранный тип**, а не повторяет подпись поля
            // названия («Название рассказа» ничего не говорило о форме).
            hint={formCopy.kindHint}
            options={BOOK_FORMS.map(id => ({
              id,
              label: BOOK_FORM_LABELS[id],
              icon: FORM_ICONS[id],
            }))}
          />
        </WizardTile>

        <WizardModeTile mode={mode} onChange={onModeChange} span={1} />

        {/* Режим гуманизации: виден в мастере, задаёт дефолт новых книг. */}
        <WizardTile icon={Feather} title="Гуманизация" summary="Правила против машинных штампов" span={1} collapsible={false} testId="wizard-tile-humanization">
          <WizardHumanizationLevel />
        </WizardTile>

        {/* 4. Жанры | манера — чипы выбранного + диалог за кнопкой. */}
        <WizardTile
          icon={Lightbulb}
          title="Жанры"
          summary={genreSummary}
          span={1}
          collapsible={false}
          testId="wizard-tile-genres"
          action={
            <WizardPickButton
              onClick={() => setGenreDialogOpen(true)}
              testId="wizard-genres-pick"
            />
          }
        >
          {manner.selectedGenres.length === 0 ? (
            <WizardTileNote>
              Жанры задают ориентиры, стиль и набор промптов книги.
            </WizardTileNote>
          ) : (
            <GenreChips genres={manner.selectedGenres} onToggle={manner.toggleGenre} />
          )}
        </WizardTile>

        <WizardTile
          icon={Feather}
          title="Стиль книги"
          summary={mannerSummary}
          span={1}
          collapsible={false}
          testId="wizard-tile-style"
          action={
            <WizardPickButton
              onClick={() => setStyleDialogOpen(true)}
              testId="wizard-manner-pick"
            />
          }
        >
          {/* Один чип манеры: жанровая манера — такой же пресет, как свой, и
              меняется тем же диалогом. Тумблера «Манера жанра» больше нет:
              выбор жанра при пустой манере подставляет парный пресет сам. */}
          {!manner.manner ? (
            <WizardTileNote>
              Манера не выбрана — возьмём манеру жанра или соберём свою.
            </WizardTileNote>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                data-testid={`manner-chip-${manner.manner.name}`}
                className={`${chipClass(true)} px-2 py-0.5 text-2xs`}
                title={manner.manner.isGenreManner ? 'Манера жанра' : 'Манера книги'}
              >
                Манера: «{manner.manner.name}»
              </span>
              <button
                type="button"
                onClick={clearManner}
                className="rounded-lg px-1 text-2xs text-muted-foreground underline-offset-2 hover:text-danger hover:underline"
              >
                Убрать
              </button>
            </div>
          )}
        </WizardTile>

        {/* 5. Тон и пожелания | набор промптов. Набор отвечает только за набор:
            «Манера жанра» уехала в плитку «Стиль книги», туда же, где чип. */}
        <WizardToneTile
          tone={tone}
          onToneChange={manner.setTone}
          expectation={expectation}
          onExpectationChange={value =>
            setAudience(prev => ({ ...prev, readerExpectation: value }))
          }
          span={1}
        />

        <GenreProfileTile
          promptSetId={promptSetId}
          autoDetectedSet={autoDetectedSet ?? undefined}
          locked={promptSetLocked}
          onSelectPromptSet={onSelectPromptSet}
        />

        {/* 6. Возраст | контент-предупреждения: два разных вопроса, две плитки. */}
        <WizardAgeTile
          age={audience.age}
          onChange={value => setAudience(prev => ({ ...prev, age: value }))}
          span={1}
        />

        <WizardWarningsTile
          warnings={warnings}
          onToggle={tag =>
            setAudience(prev => {
              const current = prev.contentWarnings ?? [];
              return {
                ...prev,
                contentWarnings: current.includes(tag)
                  ? current.filter(item => item !== tag)
                  : [...current, tag],
              };
            })
          }
          span={1}
        />
      </WizardTileGrid>

      <WizardSummaryLine items={summaryItems} />

      <WizardAiDisclaimer />

      <p className="flex items-center gap-1.5 text-2xs text-muted-foreground">
        <Wrench className="h-3 w-3" />
        Стиль и промпты правятся позже в «Деталях» книги; возраст и предупреждения — только здесь.
      </p>

      <GenrePickerDialog
        open={genreDialogOpen}
        onOpenChange={setGenreDialogOpen}
        selectedGenres={manner.selectedGenres}
        onToggle={manner.toggleGenre}
        allGenres={allGenres}
        popularGenres={popularGenres}
        onEnrich={genre => emitGenreEnrichment(genre, 'setup-wizard')}
      />

      <StylePickerDialog
        open={styleDialogOpen}
        onOpenChange={setStyleDialogOpen}
        selectedGenres={manner.selectedGenres}
        manner={manner.manner}
        onApply={manner.applyManner}
        onRequestCustomStyle={onOpenCustomStyle}
        presets={customPresets}
        genrePresets={genrePresets}
      />

      <LoglineAssistantDialog
        open={loglineOpen}
        onOpenChange={setLoglineOpen}
        title={title}
        kind={kind}
        synopsis={synopsis}
        genres={manner.selectedGenres}
        tone={tone}
        onApply={setSynopsis}
      />
    </div>
  );
};
