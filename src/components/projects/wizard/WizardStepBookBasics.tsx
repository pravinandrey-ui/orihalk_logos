// icon-allow-file: карта типов произведения и плитки шага осознанно используют общие глифы
import { useState, type Dispatch, type FC, type SetStateAction } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  BIBLE,
  COLLAPSE,
  DETAILS,
  IDEAS,
  SUMMARY,
  WRITING,
} from '../../icons/semantics';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import { WizardOptionSegments } from './WizardOptionSegments';
import { WizardTile, WizardTileGrid } from './WizardTile';
import { WizardModeTile } from './WizardModeTile';
import { WizardPickButton } from './WizardPickButton';
import { GenreChips, GenrePickerDialog } from '../../style/GenrePickerDialog';
import { emitGenreEnrichment } from '../../../utils/libraryImportLauncher';
import { BOOK_FORMS, BOOK_FORM_LABELS, formToBookKind } from '../../../data/workTypes';
import type { BookForm } from '../../../types/book';
import type { WizardMode } from './wizardMode';
import { cn } from '@/lib/utils';

const FORM_ICONS: Record<BookForm, LucideIcon> = {
  novel: BIBLE,
  novella: BIBLE,
  story: WRITING,
  collection: DETAILS,
  other: SUMMARY,
};

/**
 * Короткий авторский мастер «Я пишу сам».
 *
 * На экране только то, что нужно для старта письма: название, тип произведения
 * и свёрнутые «Детали» с жанром и идеей. Поля для ИИ появляются лишь после
 * переключения в режим с помощниками — в лёгком режиме переключателя нет.
 */
export const WizardStepBookBasics: FC<{
  title: string;
  setTitle: Dispatch<SetStateAction<string>>;
  form: BookForm;
  setForm: Dispatch<SetStateAction<BookForm>>;
  synopsis: string;
  setSynopsis: Dispatch<SetStateAction<string>>;
  selectedGenres: string[];
  onToggleGenre: (genre: string) => void;
  allGenres: string[];
  popularGenres?: string[];
  /** В стандартном режиме можно переключиться на ИИ-режимы. */
  showModeChoice: boolean;
  mode: WizardMode;
  onModeChange: (mode: WizardMode) => void;
  detailsOpen: boolean;
  onDetailsOpenChange: (open: boolean) => void;
}> = ({
  title,
  setTitle,
  form,
  setForm,
  synopsis,
  setSynopsis,
  selectedGenres,
  onToggleGenre,
  allGenres,
  popularGenres,
  showModeChoice,
  mode,
  onModeChange,
  detailsOpen,
  onDetailsOpenChange,
}) => {
  const [genreDialogOpen, setGenreDialogOpen] = useState(false);
  const formCopy = BOOK_FORM_LABELS[form];
  const kind = formToBookKind(form);

  return (
    <WizardTileGrid>
      <WizardTile
        icon={BIBLE}
        title={kind === 'collection' ? 'Название сборника' : kind === 'story' ? 'Название рассказа' : 'Название книги'}
        summary={title.trim() ? 'задано' : 'не задано'}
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
          autoFocus
          aria-label="Название книги"
          data-testid="wizard-title-input"
        />
      </WizardTile>

      <WizardTile
        icon={DETAILS}
        title="Тип произведения"
        summary={formCopy}
        span={showModeChoice ? 1 : 2}
        collapsible={false}
        testId="wizard-tile-kind"
      >
        <WizardOptionSegments<BookForm>
          value={form}
          onChange={setForm}
          ariaLabel="Тип произведения"
          testIdPrefix="wizard-kind"
          options={BOOK_FORMS.map(id => ({
            id,
            label: BOOK_FORM_LABELS[id],
            icon: FORM_ICONS[id],
          }))}
        />
      </WizardTile>

      {showModeChoice && (
        <WizardModeTile mode={mode} onChange={onModeChange} span={1} />
      )}

      <div className="col-span-full rounded-2xl border border-border bg-card">
        <button
          type="button"
          onClick={() => onDetailsOpenChange(!detailsOpen)}
          aria-expanded={detailsOpen}
          data-testid="wizard-details-toggle"
          className="flex w-full items-center justify-between gap-2 rounded-2xl px-3.5 py-3 text-left text-xs font-semibold text-foreground transition-colors hover:bg-muted/40"
        >
          <span className="flex items-center gap-1.5">
            <IDEAS className="h-3.5 w-3.5 text-primary" /> Детали
            <span className="text-2xs font-normal text-muted-foreground">
              — жанр и идея, необязательно
            </span>
          </span>
          <COLLAPSE
            className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', detailsOpen && 'rotate-180')}
          />
        </button>
        {detailsOpen && (
          <div
            data-testid="wizard-details"
            className="space-y-3 border-t border-border px-3.5 pb-3.5 pt-3"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">Жанр</span>
                <WizardPickButton
                  onClick={() => setGenreDialogOpen(true)}
                  testId="wizard-genres-pick"
                />
              </div>
              {selectedGenres.length === 0 ? (
                <p className="text-2xs leading-relaxed text-muted-foreground">
                  Можно не выбирать сейчас — жанр пригодится для подсказок и стиля.
                </p>
              ) : (
                <GenreChips genres={selectedGenres} onToggle={onToggleGenre} />
              )}
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-foreground">
                {kind === 'collection' ? 'О чём сборник' : 'Идея / логлайн'}
              </span>
              <Textarea
                value={synopsis}
                onChange={event => setSynopsis(event.target.value)}
                rows={3}
                placeholder="О чём история? Можно черново — детали добавите позже."
                aria-label="Логлайн"
                data-testid="wizard-synopsis-input"
                className="rounded-xl text-xs leading-relaxed"
              />
            </label>
          </div>
        )}
      </div>

      <GenrePickerDialog
        open={genreDialogOpen}
        onOpenChange={setGenreDialogOpen}
        selectedGenres={selectedGenres}
        onToggle={onToggleGenre}
        allGenres={allGenres}
        popularGenres={popularGenres}
        onEnrich={genre => emitGenreEnrichment(genre, 'setup-wizard')}
      />
    </WizardTileGrid>
  );
};
