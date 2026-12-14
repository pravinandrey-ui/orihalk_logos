import React, { useRef, useState } from 'react';
import { BookKind, BookMetadata } from '../../types/book';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { selectableCardClass } from '../ui/selection';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { cn } from '@/lib/utils';
import type { ManuscriptFormat } from '../../utils/manuscriptExport';
import type { CounterFormat } from '../../utils/volumeCounters';
import { formatMetadataVolume } from '../../utils/volumeCounters';
import { countLabel } from '../../utils/pluralize';
import { formatAbsoluteDateTime, formatClockTime, formatRelativeTime } from '../../utils/time';
import { emitAppCommand } from '../../utils/commandBus';
import { useCoverTile } from '../../hooks/useCoverTile';
import { WIZARD_STEPS } from './setupWizardConfig';
import {
  AlertCircle,
  ArrowDownUp,
  ArrowRight,
  BookMarked,
  CheckCircle2,
  Download,
  GitBranch,
  Image as ImageIcon,
  MessagesSquare,
  MoreHorizontal,
  Trash2,
} from 'lucide-react';
import { COPY, LIBRARY } from '../icons/semantics';
import { CardRenameMenuItem, CardTitleEditor } from './CardTitleEditor';

/** Форматы быстрого экспорта рукописи с карточки книги. */
const QUICK_EXPORT_FORMATS: Array<{ id: ManuscriptFormat; label: string }> = [
  { id: 'txt', label: 'Текст (.txt)' },
  { id: 'html', label: 'HTML (.html)' },
  { id: 'fb2', label: 'FB2 (.fb2)' },
  { id: 'epub', label: 'EPUB (.epub)' },
  { id: 'docx', label: 'DOCX (.docx)' },
];

export interface ProjectCardProps {
  book: BookMetadata;
  /** Карточка открытой книги: единственная «primary»-кнопка на экране — здесь. */
  isCurrent: boolean;
  /** Тип произведения: книга, рассказ или сборник рассказов. */
  kind: BookKind;
  /** Число рассказов сборника — из индекса (`BookMetadata.storyCount`). */
  storyCount?: number;
  isCompleted: boolean;
  canSummarize: boolean;
  hasSynopsis: boolean;
  counterFormats: CounterFormat[];
  onOpen: () => void;
  onOpenSummary: () => void;
  onPrepareContinuation: () => void;
  /** Превратить книгу в серию: оригинал остаётся, рядом появляются тома. */
  onCreateSeries?: () => void;
  /** Открыть обзор серии: тома, канон и конфликты. */
  onOpenSeries?: () => void;
  /** Дописать эту же книгу: новые главы после последней. */
  onContinueBook: () => void;
  /**
   * «Замысел…» — вход к карточке брифа. Живёт только у открытой книги: карточка
   * читает и правит `currentBook`, и второй книги у неё быть не может.
   */
  onOpenBrief?: () => void;
  onQuickExport: (format: ManuscriptFormat) => void;
  onDelete: () => void;
  /**
   * Отметка завершённости книги прямо с карточки: не зависит ни от сводки, ни
   * от аудита — завершить книгу автор вправе тогда, когда считает финал готовым.
   */
  onToggleCompleted?: () => void;
  /**
   * Полный мастер переноса. Единственный вход — пункт «Открыть мастер…» в
   * дропдауне «Экспорт»: в меню «…» он был его второй копией.
   */
  onOpenTransfer?: () => void;
  /**
   * «Сделать копию»: новая книга с тем же текстом, Библией и стилем. Копия
   * создаётся в фоне и **не** открывается — иначе она украла бы сессию правки.
   */
  onDuplicate?: () => void;
  /** Незавершённая настройка: шаг и время записи черновика мастера. */
  wizardDraft?: { step: number; savedAt: number };
  /** Продолжить настройку: мастер откроется на сохранённом шаге. */
  onResumeDraft?: () => void;
}

/**
 * Карточка произведения в списке «Проекты».
 *
 * Выбор карточки — `selectableCardClass` (рамка `primary/30` + `zinc-50`), а не
 * полоса слева и не `ring`: в плотной сетке `border-l-4` двигал бы текст на 3px,
 * а тень `shadow-lg` спорила с уровнем «поповер». Внутри выбранной карточки
 * ничего не перекрашивается — бейджи и заголовки сохраняют свои токены.
 */
export const ProjectCard: React.FC<ProjectCardProps> = ({
  book,
  isCurrent,
  kind,
  storyCount,
  isCompleted,
  canSummarize,
  hasSynopsis,
  counterFormats,
  onOpen,
  onOpenSummary,
  onPrepareContinuation,
  onCreateSeries,
  onOpenSeries,
  onContinueBook,
  onOpenBrief,
  onQuickExport,
  onDelete,
  onToggleCompleted,
  onOpenTransfer,
  onDuplicate,
  wizardDraft,
  onResumeDraft,
}) => {
  // Миниатюра читается лениво из `assets`: в индексе лежит только `hasCover`,
  // иначе каждое открытие «Проектов» тянуло бы все обложки библиотеки.
  const coverUri = useCoverTile(book);
  const [renaming, setRenaming] = useState(false);
  /** Правку открыл пункт меню: после его закрытия фокус принадлежит полю. */
  const renameRequested = useRef(false);
  const startRename = () => {
    renameRequested.current = true;
    setRenaming(true);
  };

  return (
  <div
    data-testid={`project-card-${book.id}`}
    className={cn(
      'group flex flex-col justify-between rounded-2xl border p-5 transition-colors',
      selectableCardClass(isCurrent)
    )}
  >
    <div>
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Badge variant="neutral" size="sm">
            {book.genre || 'Проза'}
          </Badge>
          {kind === 'story' && (
            <Badge variant="warning" size="sm">
              рассказ
            </Badge>
          )}
          {kind === 'collection' && (
            <Badge variant="accent" size="sm">
              сборник
            </Badge>
          )}
          {book.seriesId && (
            onOpenSeries ? (
              <button
                type="button"
                onClick={onOpenSeries}
                aria-label={`Открыть серию книги «${book.title}»`}
                className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                data-testid={`project-series-open-${book.id}`}
              >
                <Badge variant="neutral" size="sm" data-testid={`project-series-badge-${book.id}`}>
                  цикл
                </Badge>
              </button>
            ) : (
              <Badge variant="neutral" size="sm" data-testid={`project-series-badge-${book.id}`}>
                цикл
              </Badge>
            )
          )}
          {/* Черновик мастера — не книга: метка говорит, что настройка не доведена
              до конца, и не даёт спутать его с готовым проектом. */}
          {wizardDraft && (
            <Badge variant="accent" size="sm" data-testid={`project-draft-badge-${book.id}`}>
              Мастер не завершён
            </Badge>
          )}
          {isCompleted && !wizardDraft && (
            <Badge variant="success" size="sm" data-testid={`project-completed-${book.id}`}>
              Завершена
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Отсутствующий логлайн — иконка в углу заголовка + tooltip. */}
          {!hasSynopsis && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <AlertCircle className="h-3.5 w-3.5 text-warning" aria-label="Логлайн не заполнен" />
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-[220px] text-xs">
                Логлайн не заполнен. Добавьте синопсис — агенты точнее держат замысел.
              </TooltipContent>
            </Tooltip>
          )}
          {isCurrent && (
            <Badge variant="accent" size="sm">
              Открыта
            </Badge>
          )}
        </div>
      </div>

      {/* Обложка — только если она есть: карточка без обложки остаётся
          текстовой, список не превращается в сетку постеров. */}
      <div className="flex gap-3">
        {coverUri && (
          <button
            type="button"
            onClick={() => emitAppCommand({ type: 'open-cover', bookId: book.id })}
            aria-label="Открыть обложку книги"
            title="Обложка книги"
            data-testid={`project-cover-${book.id}`}
            className="shrink-0 self-start overflow-hidden rounded-lg ring-1 ring-black/5 transition-transform hover:-translate-y-0.5 hover:ring-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            <img
              src={coverUri}
              alt={`Обложка книги «${book.title}»`}
              className="aspect-[2/3] w-14 object-cover"
              loading="lazy"
            />
          </button>
        )}
        <div className="min-w-0 flex-1">
          {/* Название: «влезает целиком, длинное — две строки» держит сам редактор. */}
          <CardTitleEditor
            bookId={book.id}
            title={book.title}
            editing={renaming}
            onFinish={() => setRenaming(false)}
          />

          {wizardDraft ? (
            /* Черновик называет свой шаг и время записи: видно, что настройка жива и
               докуда она дошла, без открытия мастера. */
            <p
              data-testid={`project-draft-caption-${book.id}`}
              className="mb-4 text-2xs leading-relaxed text-muted-foreground"
            >
              шаг {wizardDraft.step + 1} из {WIZARD_STEPS.length} · сохранено{' '}
              {formatClockTime(wizardDraft.savedAt)}
            </p>
          ) : (
            <p className="mb-4 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
              {hasSynopsis ? (
                book.synopsis
              ) : (
                <span className="italic text-muted-foreground">Синопсис пока не заполнен.</span>
              )}
            </p>
          )}
        </div>
      </div>

      {/* Метрики подписаны словами — декоративные иконки дублировали подпись. */}
      <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-zinc-50 p-2.5 text-2xs text-muted-foreground dark:bg-zinc-800/50">
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 truncate">
            {kind === 'collection'
              ? `${countLabel(storyCount ?? 0, ['рассказ', 'рассказа', 'рассказов'])} · ${countLabel(
                  book.chapterCount,
                  ['глава', 'главы', 'глав']
                )}`
              : countLabel(book.chapterCount, ['глава', 'главы', 'глав'])}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 truncate tabular-nums">
            {formatMetadataVolume(book, counterFormats)}
          </span>
        </div>
        <div className="col-span-2 flex items-center gap-1.5 text-2xs text-muted-foreground">
          {/* Относительная метка времени, полная дата — в title (hover). */}
          <span title={formatAbsoluteDateTime(book.updatedAt)}>
            Изменено: {formatRelativeTime(book.updatedAt)}
          </span>
        </div>
      </div>
    </div>

    {/* Футер: две частые иконки (саммари, экспорт) + одно меню редких действий —
        шесть иконок рядом с primary-кнопкой не влезали в карточку арифметически. */}
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800 [&>button]:shrink-0">
      <div className="flex min-w-0 items-center gap-1">
        {/* Саммари произведения: сводка арок и итог книги. */}
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Саммари произведения"
                title={canSummarize ? 'Саммари произведения' : 'Сначала напишите текст глав'}
                disabled={!canSummarize}
                onClick={onOpenSummary}
              >
                <BookMarked className="h-3.5 w-3.5" />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-[220px] text-xs">
            {canSummarize
              ? 'Сводка арок, итог произведения и продолжение цикла.'
              : 'Сначала напишите текст глав'}
          </TooltipContent>
        </Tooltip>

        {/* Быстрый экспорт: 4 формата рукописи + путь в полный мастер. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Экспорт"
              title="Экспорт рукописи"
              data-testid={`project-export-${book.id}`}
            >
              <Download className="h-3.5 w-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" data-testid="quick-export-menu" className="w-[17rem] rounded-xl">
            <DropdownMenuLabel className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
              Экспорт рукописи
            </DropdownMenuLabel>
            {QUICK_EXPORT_FORMATS.map(item => (
              <DropdownMenuItem
                key={item.id}
                onClick={() => onQuickExport(item.id)}
                className="gap-2 text-xs"
              >
                <Download className="h-3.5 w-3.5 text-primary" />
                {item.label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <p
              data-testid="quick-export-disclaimer"
              className="px-2 py-1.5 text-2xs leading-snug text-muted-foreground"
            >
              Это быстрый экспорт рукописи. Бэкапы, промпты, настройки и выгрузка нескольких
              книг — в «Импорте и экспорте»
            </p>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onOpenTransfer}
              disabled={!onOpenTransfer}
              className="gap-2 text-xs"
            >
              <ArrowDownUp className="h-3.5 w-3.5 text-primary" />
              Открыть мастер…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Один владелец редких действий: продолжение, обложка, замысел, копия,
            удаление. Мастер переноса живёт в «Экспорте» — один вход на действие. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Ещё действия с книгой"
              title="Ещё действия"
              data-testid={`project-more-${book.id}`}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-[17rem] rounded-xl"
            onCloseAutoFocus={event => {
              // Radix вернул бы фокус на «⋯», а он принадлежит полю правки.
              if (!renameRequested.current) return;
              renameRequested.current = false;
              event.preventDefault();
            }}
          >
            {kind !== 'collection' && book.chapterCount > 0 && (
              <DropdownMenuItem
                onClick={onContinueBook}
                data-testid={`project-continue-book-${book.id}`}
                className="items-start gap-2 text-xs"
              >
                <GitBranch className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="min-w-0">
                  <span className="block">Дописать книгу</span>
                  <span className="block text-2xs leading-snug text-muted-foreground">
                    Новые главы в этой книге: план и текст по канону, написанное не меняется.
                  </span>
                </span>
              </DropdownMenuItem>
            )}

            {onOpenSeries && book.seriesId ? (
              <DropdownMenuItem
                onClick={onOpenSeries}
                data-testid={`project-open-series-${book.id}`}
                className="items-start gap-2 text-xs"
              >
                <BookMarked className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="min-w-0">
                  <span className="block">Открыть серию…</span>
                  <span className="block text-2xs leading-snug text-muted-foreground">
                    Тома, общий канон и расхождения между книгами.
                  </span>
                </span>
              </DropdownMenuItem>
            ) : null}

            {onCreateSeries && kind !== 'collection' && (
              <DropdownMenuItem
                onClick={onCreateSeries}
                disabled={book.chapterCount === 0}
                data-testid={`project-create-series-${book.id}`}
                className="items-start gap-2 text-xs"
              >
                <LIBRARY className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="min-w-0">
                  <span className="block">Превратить в серию…</span>
                  <span className="block text-2xs leading-snug text-muted-foreground">
                    {book.chapterCount === 0
                      ? 'Сначала напишите текст — плану серии нужен источник.'
                      : 'Оригинал останется, рядом появятся книги по плану.'}
                  </span>
                </span>
              </DropdownMenuItem>
            )}

            {(() => {
              // Пояснение — часть пункта, а не отдельный тултип: выключенный
              // пункт без причины читается как поломка.
              const continuationBlocked =
                kind === 'collection'
                  ? 'Сборник не продолжается циклом: добавьте рассказ в рабочей зоне'
                  : !isCompleted
                    ? 'Доступно после завершения книги'
                    : null;
              return (
                <DropdownMenuItem
                  onClick={onPrepareContinuation}
                  disabled={!!continuationBlocked}
                  data-testid={`project-continue-cycle-${book.id}`}
                  className="items-start gap-2 text-xs"
                >
                  <GitBranch className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <span className="min-w-0">
                    <span className="block">Написать продолжение</span>
                    <span className="block text-2xs leading-snug text-muted-foreground">
                      {continuationBlocked ?? 'Новая книга из саммари: стиль сохранится.'}
                    </span>
                  </span>
                </DropdownMenuItem>
              );
            })()}

            <DropdownMenuItem
              onClick={() => emitAppCommand({ type: 'open-cover', bookId: book.id })}
              data-testid={`project-cover-action-${book.id}`}
              className="items-start gap-2 text-xs"
            >
              <ImageIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="min-w-0">
                <span className="block">Обложка книги</span>
                <span className="block text-2xs leading-snug text-muted-foreground">
                  Своё изображение, текст поверх и промпт для генератора
                </span>
              </span>
            </DropdownMenuItem>

            {/* Переименование — здесь, а не в шапке: на 768–1023 px её нет. */}
            <CardRenameMenuItem
              bookId={book.id}
              draft={Boolean(wizardDraft)}
              onStart={startRename}
            />

            {/* Замысел: пока он нужен, у него есть значок в полосе разделов. После
                применения структуры значок уходит — вход остаётся здесь, у книги,
                к которой этот замысел и относится. */}
            {isCurrent && onOpenBrief && (
              <DropdownMenuItem
                onClick={onOpenBrief}
                data-testid={`project-brief-${book.id}`}
                className="items-start gap-2 text-xs"
              >
                <MessagesSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="min-w-0">
                  <span className="block">Замысел…</span>
                  <span className="block text-2xs leading-snug text-muted-foreground">
                    Конфликт, арка, финал и структура из брифа
                  </span>
                </span>
              </DropdownMenuItem>
            )}

            {onToggleCompleted && (
              <DropdownMenuItem
                onClick={onToggleCompleted}
                data-testid={`project-toggle-completed-${book.id}`}
                className="gap-2 text-xs"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                {isCompleted ? 'Снять отметку завершённости' : 'Отметить завершённой'}
              </DropdownMenuItem>
            )}

            {/* Копия: у черновика мастера пункта нет — копировать незавершённую
                настройку нечего. Копия встаёт первой в списке и не открывается. */}
            {!wizardDraft && onDuplicate && (
              <DropdownMenuItem
                onClick={onDuplicate}
                data-testid={`project-duplicate-${book.id}`}
                className="items-start gap-2 text-xs"
              >
                <COPY className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="min-w-0">
                  <span className="block">Сделать копию</span>
                  <span className="block text-2xs leading-snug text-muted-foreground">
                    Новая книга с тем же текстом, Библией и стилем
                  </span>
                </span>
              </DropdownMenuItem>
            )}

            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onDelete}
              data-testid={`project-delete-${book.id}`}
              className="gap-2 text-xs text-danger focus:text-danger"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Удалить
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Одна primary на экран: у черновика это «Мастер», у открытой книги —
          «Продолжить», у остальных — outline. Подпись короткая: карточка уже
          сказала «Мастер не завершён», а стрелка читается как «дальше». */}
      {wizardDraft ? (
        <Button size="sm" onClick={onResumeDraft} className="shrink-0 gap-1.5 whitespace-nowrap">
          <span>Мастер</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      ) : (
        <Button
          variant={isCurrent ? 'default' : 'outline'}
          size="sm"
          onClick={onOpen}
          className="shrink-0 gap-1.5 whitespace-nowrap"
        >
          <span>{isCurrent ? 'Продолжить' : 'Открыть'}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  </div>
  );
};
