/**
 * Шаг «Главы»: что распознал парсер и сколько будет стоить анализ.
 *
 * Два вида одной модели:
 *  - «Текст» (по умолчанию) — полный текст рукописи, граница главы ставится по
 *    абзацу: видно, за что именно зацепился парсер;
 *  - «Список» — быстрый обзор с действиями «слить / разделить».
 *
 * Текст — главный элемент шага: у него адаптивная высота (не `44vh`, из-за
 * которого на большом экране оставалась полоса в пять строк), а настройки
 * разбора ушли ниже и прокручиваются вместе со всем остальным.
 *
 * Здесь же безопасность правок: отмена (`undo`), «вернуть как распарсил» и
 * строгая пересборка — всегда доступная и с подтверждением, которое называет
 * числа. Раньше она молча стирала ручную работу.
 */
import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Gauge,
  List,
  MessageSquare,
  RotateCcw,
  Sparkles,
  Text,
  Undo2,
  Redo2,
  Wand2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { askConfirm } from '@/utils/confirmAction';
import { ImportChapterList } from '../ImportChapterList';
import { ManuscriptMarkupEditor } from '../ManuscriptMarkupEditor';
import type {
  ManuscriptMarkup,
  ParsedChapter,
  ParsedManuscript,
  ParseWarning,
} from '../../../../utils/manuscriptImport/types';
import type { ImportAnalysisMode, ImportChannel } from '../../../../types/bookImport';
import type { ImportPlan } from '../../../../utils/bookImport/plan';
import {
  BOOK_IMPORT_CHANNEL_HINTS,
  BOOK_IMPORT_CHANNEL_LABELS,
} from '../../../../utils/bookImport/channel';

type ViewKind = 'text' | 'list';

interface ChaptersStepProps {
  manuscript: ParsedManuscript;
  markup: ManuscriptMarkup;
  chapters: ParsedChapter[];
  warnings: ParseWarning[];
  mode: ImportAnalysisMode;
  channel: ImportChannel;
  hasKey: boolean;
  /** Интерфейс без ИИ: канал анализа не выбирается, используется «Без ИИ». */
  showAi: boolean;
  plan: ImportPlan;
  /** Разобранных пачек: строгая пересборка их сбрасывает. */
  analyzedWindows: number;
  /** Позиция чтения в текстовом режиме (переживает вид и шаг). */
  positionRef: { top: number };
  canUndo: boolean;
  canRedo: boolean;
  onStartChapter: (paragraph: number) => void;
  onRemoveMark: (index: number) => void;
  onRenameMark: (index: number, title: string) => void;
  onToggleHeading: (paragraph: number) => void;
  onSetBookStart: (paragraph: number) => void;
  onMerge: (index: number) => void;
  onSplit: (index: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onRebuildFromParsed: () => void;
  onRebuildStrict: () => void;
  onMode: (mode: ImportAnalysisMode) => void;
  onChannel: (channel: ImportChannel) => void;
}

const FORMAT_LABELS: Record<string, string> = {
  txt: 'TXT',
  markdown: 'Markdown',
  html: 'HTML',
  fb2: 'FB2',
  epub: 'EPUB',
  docx: 'DOCX',
  doc: 'DOC',
  odt: 'ODT',
  pdf: 'PDF',
};

/** Высота области текста: главный элемент шага, но не на весь экран. */
const TEXT_AREA_HEIGHT = 'clamp(320px, 60vh, 720px)';

export const ChaptersStep: React.FC<ChaptersStepProps> = ({
  manuscript,
  markup,
  chapters,
  warnings,
  mode,
  channel,
  hasKey,
  showAi,
  plan,
  analyzedWindows,
  positionRef,
  canUndo,
  canRedo,
  onStartChapter,
  onRemoveMark,
  onRenameMark,
  onToggleHeading,
  onSetBookStart,
  onMerge,
  onSplit,
  onUndo,
  onRedo,
  onRebuildFromParsed,
  onRebuildStrict,
  onMode,
  onChannel,
}) => {
  const [view, setView] = useState<ViewKind>('text');

  /**
   * `Cmd/Ctrl+Z` — отмена правок разметки. Ручная разметка творческая: без
   * отмены любая правка страшна. В полях ввода сочетание не перехватываем —
   * там отмена своя.
   */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (target?.isContentEditable) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        onUndo();
      } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        onRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onUndo, onRedo]);

  /** Что именно сбросит строгая пересборка: числа вместо общего «вы уверены?». */
  const manualBoundaries = markup.marks.filter(mark => !mark.heading).length;
  const renamedTitles = markup.marks.filter(mark => {
    const paragraph = markup.paragraphs[mark.paragraph];
    return !!mark.title && mark.title !== (paragraph?.text ?? '').trim();
  }).length;

  const confirmStrict = async () => {
    const ok = await askConfirm({
      title: 'Пересобрать только по явным заголовкам?',
      description:
        `Сбросится ручная работа: границ, поставленных вручную — ${manualBoundaries}, `
        + `переименованных глав — ${renamedTitles}, разобранных наборов — ${analyzedWindows}. `
        + 'Отменить это можно кнопкой «Вернуть распознанную структуру» до следующей правки.',
      confirmLabel: 'Пересобрать',
    });
    if (ok) onRebuildStrict();
  };

  const confirmFromParsed = async () => {
    if (!canUndo && analyzedWindows === 0) {
      onRebuildFromParsed();
      return;
    }
    const ok = await askConfirm({
      title: 'Вернуть распознанную структуру?',
      description:
        'Все правки границ и названий пропадут, разбор наборов будет сброшен. Файл заново не читается.',
      confirmLabel: 'Вернуть',
    });
    if (ok) onRebuildFromParsed();
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
        <span className="min-w-0 text-2xs text-zinc-700 dark:text-zinc-200">
          <span className="font-semibold">{FORMAT_LABELS[manuscript.format] ?? manuscript.format}</span>
          {' · '}
          <span className="font-mono">{manuscript.fileName}</span>
          {' · '}
          глав:{' '}
          <span className="font-semibold" data-testid="book-import-chapter-count">
            {chapters.length}
          </span>
        </span>
        <span className="font-mono text-2xs text-muted-foreground">
          {manuscript.chars.toLocaleString('ru-RU')} зн.
        </span>
      </div>

      {warnings.length > 0 && (
        <ul className="space-y-1 rounded-2xl border border-warning/30 bg-warning/5 px-3 py-2 text-2xs text-warning">
          {warnings.map((item, index) => (
            <li key={`${item.code}-${index}`} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">{item.message}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          value={view}
          onChange={next => setView(next as ViewKind)}
          ariaLabel="Вид шага «Главы»"
          size="sm"
          options={[
            { id: 'text', label: 'Текст', icon: <Text className="h-3.5 w-3.5" />, testId: 'book-import-view-text' },
            { id: 'list', label: 'Список', icon: <List className="h-3.5 w-3.5" />, testId: 'book-import-view-list' },
          ]}
        />
        {/* Ряд действий переносится: на телефоне четыре кнопки, включая длинную
            «Только по явным заголовкам», иначе вылезали за край. */}
        <span className="ml-auto flex flex-wrap items-center justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onUndo}
            disabled={!canUndo}
            data-testid="book-import-markup-undo"
            title="Отменить правку разметки (Cmd/Ctrl+Z)"
            aria-label="Отменить правку разметки"
            className="h-7 w-7 rounded-lg p-0 text-muted-foreground disabled:opacity-30"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onRedo}
            disabled={!canRedo}
            data-testid="book-import-markup-redo"
            title="Повторить правку разметки (Cmd/Ctrl+Shift+Z)"
            aria-label="Повторить правку разметки"
            className="h-7 w-7 rounded-lg p-0 text-muted-foreground disabled:opacity-30"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void confirmStrict()}
            data-testid="book-import-rebuild-strict"
            className="h-7 rounded-lg text-2xs"
          >
            Только по явным заголовкам
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void confirmFromParsed()}
            data-testid="book-import-rebuild-parsed"
            title="Вернуть распознанную структуру"
            className="h-7 gap-1 rounded-lg px-1.5 text-2xs text-muted-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Как распознал файл
          </Button>
        </span>
      </div>

      {view === 'text' ? (
        <div style={{ height: TEXT_AREA_HEIGHT }} data-testid="book-import-markup-area">
          <ManuscriptMarkupEditor
            paragraphs={markup.paragraphs}
            marks={markup.marks}
            chapters={chapters}
            positionRef={positionRef}
            onStartChapter={onStartChapter}
            onRemoveMark={onRemoveMark}
            onRenameMark={onRenameMark}
            onToggleHeading={onToggleHeading}
            onSetBookStart={onSetBookStart}
          />
        </div>
      ) : (
        <div
          className="overflow-y-auto scrollbar-soft pr-1"
          style={{ maxHeight: TEXT_AREA_HEIGHT }}
          data-testid="book-import-chapter-list-area"
        >
          <ImportChapterList
            chapters={chapters}
            onMerge={onMerge}
            onSplit={onSplit}
            onRename={onRenameMark}
          />
        </div>
      )}

      <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/40">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
            <Gauge className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> Глубина разбора
          </span>
          <SegmentedControl
            value={mode}
            onChange={onMode}
            ariaLabel="Глубина разбора книги"
            size="sm"
            options={[
              { id: 'fast', label: 'Быстрый', testId: 'book-import-mode-fast' },
              { id: 'full', label: 'Полный', testId: 'book-import-mode-full' },
            ]}
          />
        </div>
        {showAi ? (
          <>
            <p className="text-2xs leading-relaxed text-muted-foreground">
              {mode === 'fast'
                ? 'Главы усекаются (начало и финал), но в анализ попадают все — Библия покрывает книгу целиком.'
                : 'Каждая глава уходит в модель целиком. Дороже и точнее: годится для сверки канона.'}
              {' '}
              Запросов: <span className="font-semibold">{plan.requests}</span>, знаков:{' '}
              <span className="font-semibold">{plan.promptChars.toLocaleString('ru-RU')}</span>.
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <span className="flex items-center gap-1.5 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
                <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> Канал анализа
              </span>
              <SegmentedControl
                value={channel}
                onChange={next => onChannel(next as ImportChannel)}
                ariaLabel="Канал анализа книги"
                size="sm"
                options={[
                  {
                    id: 'api',
                    label: BOOK_IMPORT_CHANNEL_LABELS.api,
                    icon: <Sparkles className="h-3.5 w-3.5" />,
                    testId: 'book-import-channel-api',
                  },
                  {
                    id: 'external',
                    label: BOOK_IMPORT_CHANNEL_LABELS.external,
                    icon: <MessageSquare className="h-3.5 w-3.5" />,
                    testId: 'book-import-channel-external',
                  },
                  {
                    id: 'heuristic',
                    label: BOOK_IMPORT_CHANNEL_LABELS.heuristic,
                    icon: <Wand2 className="h-3.5 w-3.5" />,
                    testId: 'book-import-channel-heuristic',
                  },
                ]}
              />
            </div>
            <p className="text-2xs leading-relaxed text-muted-foreground">
              {BOOK_IMPORT_CHANNEL_HINTS[channel]}
              {channel === 'api' && !hasKey && (
                <span className="ml-1 font-semibold text-warning">
                  Ключа API нет — запустится внешний чат.
                </span>
              )}
            </p>
          </>
        ) : (
          <p className="text-2xs leading-relaxed text-muted-foreground">
            {mode === 'fast'
              ? 'В разбор попадут все главы — по начало и финал каждой.'
              : 'В разбор попадает целиком каждая глава: дольше, но полнее.'}
            {' '}
            Название, жанр и синопсис определяются из текста книги, без модели.
          </p>
        )}
      </div>
    </div>
  );
};
