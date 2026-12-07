import React, { useMemo, useEffect, useState } from 'react';
import { BookStyleConfig } from '../../types/book';
import type { StyleVariance } from '../../types/styleFeedback';
import { renderStyleRulesBlock, styleVarianceInstruction } from '../../utils/styleRules';
import { StyleMemoryFields } from './StyleMemoryFields';
import { buildStyleInstruction } from '../../data/styleInstruction';
import { getEffectiveGenres, getPopularGenres } from '../../data/genreCatalogue';
import { useStylePresets } from '../../hooks/useStylePresets';
import { useLibraryStore } from '../../stores/useLibraryStore';
import { buildGenreResolver } from '../../utils/genreOverlay';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { ModalShell } from '../ui/modal-shell';
import { CounterTextarea } from '../ui/counter-textarea';
import { TONE_MAX } from '../../data/fieldLimits';
import { Button } from '../ui/button';
import { CopyButton } from '../ui/copy-button';
import { MannerPicker } from './MannerPicker';
import { CustomStyleWizard } from './CustomStyleWizard';
import { GenrePicker } from './GenrePicker';
import { emitGenreEnrichment } from '../../utils/libraryImportLauncher';
import { useMannerSelection, type MannerValue } from './useMannerSelection';
import { BookOpen, Check, Feather, Sliders, Sparkles } from 'lucide-react';

interface StyleSelectorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  styleConfig?: BookStyleConfig;
  onSave: (config: BookStyleConfig) => void;
}

const EMPTY_VALUE: MannerValue = {
  selectedAuthors: [],
  selectedGenres: [],
  customToneInstructions: '',
  userQuotes: {},
};

/**
 * Модалка «Литературный стиль произведения»: жанровые ориентиры, **одна** манера
 * и тон. Логика выбора общая с мастером — `useMannerSelection`, `MannerPicker` и
 * `GenrePicker` (единый пикер жанров во всём приложении).
 */
export const StyleSelectorModal: React.FC<StyleSelectorModalProps> = ({
  open,
  onOpenChange,
  styleConfig,
  onSave,
}) => {
  const overlay = useLibraryStore(state => state.overlay);
  // Пресеты читаются склейкой «жанровые + свои»: те же пятнадцать, что в
  // Библиотеке, иначе селектор и полка показывали бы разные наборы.
  const { genrePresets, customPresets } = useStylePresets();

  const [value, setValue] = useState<MannerValue>(EMPTY_VALUE);
  // Правила книги и гибкость живут в том же `styleConfig`: отдельного ключа
  // хранения нет, запись — тот же `onSave` (→ `updateBookStyle`).
  const [styleRules, setStyleRules] = useState<string[]>([]);
  const [styleAvoid, setStyleAvoid] = useState<string[]>([]);
  const [styleVariance, setStyleVariance] = useState<StyleVariance>('balanced');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [customStyleOpen, setCustomStyleOpen] = useState(false);

  // Синхронизация при открытии: книга может меняться между открытиями.
  useEffect(() => {
    if (!open) return;
    setValue({
      selectedAuthors: styleConfig?.selectedAuthors || [],
      selectedGenres: styleConfig?.selectedGenres || [],
      customToneInstructions: styleConfig?.customToneInstructions || '',
      userQuotes: styleConfig?.userQuotes || {},
    });
    setStyleRules(styleConfig?.styleRules || []);
    setStyleAvoid(styleConfig?.styleAvoid || []);
    // `undefined` читается как `balanced`: у старых книг режима нет.
    setStyleVariance(styleConfig?.styleVariance ?? 'balanced');
  }, [open, styleConfig]);

  const manner = useMannerSelection({
    value,
    onChange: patch => setValue(prev => ({ ...prev, ...patch })),
  });

  const allGenres = useMemo(() => getEffectiveGenres(overlay), [overlay]);
  const popularGenres = useMemo(() => getPopularGenres(overlay), [overlay]);

  const handleSave = () => {
    const cleanedQuotes = Object.fromEntries(
      Object.entries(value.userQuotes).filter(([, quote]) => quote.trim().length > 0)
    );
    onSave({
      selectedAuthors: value.selectedAuthors,
      selectedGenres: value.selectedGenres,
      customToneInstructions: value.customToneInstructions.trim() || undefined,
      userQuotes: Object.keys(cleanedQuotes).length > 0 ? cleanedQuotes : undefined,
      styleRules: styleRules.length > 0 ? styleRules : undefined,
      styleAvoid: styleAvoid.length > 0 ? styleAvoid : undefined,
      styleVariance,
    });
    onOpenChange(false);
  };

  // Предпросмотр собранного промпта — ровно то, что уйдёт в модель:
  // манера + жанровое руководство + правила книги + строка гибкости (тот же шов,
  // что в `buildBookStyleBlock`).
  const generatedInstruction = useMemo(() => {
    const profile = buildStyleInstruction(
      value.selectedAuthors.map(author => ({
        name: author.authorName,
        styleProfile: author.styleProfile,
      })),
      value.selectedGenres,
      value.customToneInstructions,
      value.userQuotes,
      undefined,
      buildGenreResolver(overlay)
    );
    const rules = renderStyleRulesBlock({ styleRules, styleAvoid });
    return [profile, rules, styleVarianceInstruction(styleVariance)]
      .filter(part => part && part.trim())
      .join('\n\n');
  }, [value, overlay, styleRules, styleAvoid, styleVariance]);

  return (
    <>
      <ModalShell
        open={open}
        onOpenChange={onOpenChange}
        header={null}
        padded={false}
        size="4xl"
        bodyClassName="flex flex-col gap-4 p-6"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2 [&>button]:shrink-0">
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              className="rounded-xl text-xs text-muted-foreground"
            >
              Отмена
            </Button>

            {generatedInstruction && (
              <Button
                variant="outline"
                onClick={() => setPreviewOpen(true)}
                className="gap-1.5 rounded-xl text-xs"
              >
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                <span>Показать, как это уйдёт в модель</span>
              </Button>
            )}

            <Button onClick={handleSave} className="gap-1.5 rounded-xl px-5 text-xs">
              <Check className="h-3.5 w-3.5" />
              <span>Применить к книге</span>
            </Button>
          </div>
        }
      >
        <DialogHeader className="border-b border-zinc-200/80 pb-3 dark:border-zinc-800">
          {/* `pr-12` — место под встроенный крестик `DialogContent`. */}
          <div className="flex items-center justify-between gap-3 pr-12">
            <div>
              <DialogTitle className="flex items-center gap-2 text-lg font-bold text-zinc-900 dark:text-zinc-100">
                <Feather className="h-5 w-5 text-primary" />
                <span>Стиль книги</span>
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
                Манера одна: жанровый пресет, свой пресет или собранная моделью. Операторы манеры
                уходят в промпты книги.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="my-3 flex-1 space-y-5 overflow-y-auto pr-1">
          {/* 1. Жанровые ориентиры — единый пикер жанров. */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-200">
              <BookOpen className="h-3.5 w-3.5 text-primary" />
              <span>Жанровые ориентиры произведения</span>
            </div>
            <GenrePicker
              selectedGenres={value.selectedGenres}
              onToggle={manner.toggleGenre}
              allGenres={allGenres}
              popularGenres={popularGenres}
              onEnrich={genre => emitGenreEnrichment(genre, 'workspace')}
            />
          </div>

          {/* 2. Манера книги — один список, без весов. */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-200">
              <Feather className="h-3.5 w-3.5 text-primary" />
              <span>Манера книги</span>
            </div>
            <MannerPicker
              genrePresets={genrePresets}
              customPresets={customPresets}
              selectedGenres={value.selectedGenres}
              manner={manner.manner}
              onApply={manner.applyManner}
              onRequestCustomStyle={() => setCustomStyleOpen(true)}
            />
          </div>

          {/* 3. Гибкость манеры, правила книги и «избегать». */}
          <StyleMemoryFields
            styleRules={styleRules}
            styleAvoid={styleAvoid}
            styleVariance={styleVariance}
            onChange={patch => {
              if (patch.styleRules !== undefined) setStyleRules(patch.styleRules);
              if (patch.styleAvoid !== undefined) setStyleAvoid(patch.styleAvoid);
              if (patch.styleVariance !== undefined) setStyleVariance(patch.styleVariance);
            }}
          />

          {/* 4. Индивидуальные заметки по тону. */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-200">
              <Sliders className="h-3.5 w-3.5 text-primary" />
              Дополнительные пожелания к языку и ритму (опционально)
            </div>
            <CounterTextarea
              ariaLabel="Тон и пожелания"
              value={value.customToneInstructions}
              onValueChange={manner.setTone}
              maxLength={TONE_MAX}
              rows={2}
              placeholder="Например: короткие рубленые фразы, ирония главного героя, упор на звуки и запахи..."
            />
          </div>
        </div>

        {/* Предпросмотр промпта */}
        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogContent className="max-w-2xl rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-base">Как это уйдёт в модель</DialogTitle>
              <DialogDescription className="text-xs">
                Готовый блок стилевой инструкции, который получит Мастер прозы.
              </DialogDescription>
            </DialogHeader>
            <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-2xl border border-zinc-200 bg-zinc-50 p-3 font-mono text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">
              {generatedInstruction || 'Стиль пока не задан.'}
            </pre>
            <div className="flex justify-end">
              <CopyButton text={generatedInstruction} />
            </div>
          </DialogContent>
        </Dialog>
      </ModalShell>

      {/* Своя манера: сохраняется в Библиотеке и сразу применяется к книге. */}
      <CustomStyleWizard
        open={customStyleOpen}
        onOpenChange={setCustomStyleOpen}
        context={{ name: '', genres: value.selectedGenres, tone: value.customToneInstructions }}
        onCreated={preset => manner.applyManner(preset)}
      />
    </>
  );
};
