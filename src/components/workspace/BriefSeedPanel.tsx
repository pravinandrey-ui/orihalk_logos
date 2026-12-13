import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, RefreshCw, Sparkles, Wand2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { SegmentedControl } from '../ui/segmented-control';
import { Note } from '../ui/note';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { cn } from '@/lib/utils';
import type { Book } from '../../types/book';
import { CreativeBrief } from '../../types/creativeBrief';
import {
  BriefSeed,
  buildBriefSeed,
  mergeBriefSeedPlotLines,
} from '../../utils/briefSeed';
import { BriefSeedChat } from './BriefSeedChat';
import { countLabel } from '../../utils/pluralize';
import { reportError } from '../../utils/errorReporter';


/** Канал «Сеятеля из брифа»: API-провайдер или внешний чат. */
export type SeedChannel = 'api' | 'external';

interface BriefSeedPanelProps {
  brief: CreativeBrief | null | undefined;
  /** Целевое число глав книги (сид добирается/обрезается до него). */
  targetChapterCount?: number;
  className?: string;
  /** Показать галочку «Уточнить структуру через ИИ» + выбор канала. */
  allowAiRefine?: boolean;
  hasApiKey?: boolean;
  /** Контролируемое значение галочки (для мастера). */
  refineWithAi?: boolean;
  onRefineWithAiChange?: (value: boolean) => void;
  /**
   * Книга для промпта внешнего чата: в мастере — гипотетическая, в книге — она
   * сама. Без неё канал «Внешний чат» недоступен.
   */
  book?: Book;
  /**
   * Сид, разобранный из ответа чата (мастер применяет его при создании книги;
   * `null` — действует детерминированный сид из брифа).
   */
  onSeedChange?: (seed: BriefSeed | null) => void;
  /**
   * Применить сид к книге. В мастере не передаётся — там структура применяется
   * при создании книги, а панель работает как превью.
   */
  onApply?: (seed: BriefSeed, opts: { llmRefined: boolean }) => void | Promise<void>;
  /** Есть ли главы с текстом → перед применением спросим подтверждение. */
  hasWrittenChapters?: boolean;
  applyLabel?: string;
  /**
   * Структура из этого брифа уже создана: вместо основной кнопки — статус и
   * вторичная «Пересобрать». Галочка «Уточнить через ИИ» в этом состоянии скрыта.
   */
  applied?: boolean;
  /** Пересборка применённой структуры (по умолчанию — тот же `onApply`). */
  onRebuild?: () => void;
}

/**
 * Общая панель «Структура из брифа»: показывает, что будет создано, и (опционально)
 * даёт одну и ту же кнопку применения — в мастере (при создании книги) и в открытой
 * книге. Если в книге уже есть главы с текстом, применение подтверждается: написанное
 * сохраняется, болванки заменяются, сущности добавляются без дублей.
 *
 * «Сеятель из брифа» — служебный агент, поэтому у него тот же выбор канала, что
 * у этапа: API или внешний чат. В режиме чата панель становится воронкой
 * «скопировать промпт → открыть чат → вставить ответ»: ответ разбирается сам
 * (`useAutoParse`), а предпросмотр сразу показывает, что будет создано.
 */
export const BriefSeedPanel: React.FC<BriefSeedPanelProps> = ({
  brief,
  targetChapterCount,
  className,
  allowAiRefine = false,
  hasApiKey = false,
  refineWithAi,
  onRefineWithAiChange,
  book,
  onSeedChange,
  onApply,
  hasWrittenChapters = false,
  applyLabel = 'Сформировать структуру из брифа',
  applied = false,
  onRebuild,
}) => {
  const [internalRefine, setInternalRefine] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  // Канал по умолчанию — тот, который работает: без ключа это внешний чат,
  // иначе галочка вела бы в тупик «нужен ключ».
  const [channel, setChannel] = useState<SeedChannel>(hasApiKey ? 'api' : 'external');
  const [chatSeed, setChatSeed] = useState<BriefSeed | null>(null);

  const isRefineControlled = !!onRefineWithAiChange;
  const refine = isRefineControlled ? !!refineWithAi : internalRefine;
  const setRefine = onRefineWithAiChange ?? setInternalRefine;
  // Галочка видна всегда, когда панель это разрешает: иначе без ключа не
  // добраться до сегмента канала, и внешний чат остался бы недоступен.
  const showAiRefine = allowAiRefine;

  const deterministicSeed = useMemo(
    () => buildBriefSeed(brief, targetChapterCount),
    [brief, targetChapterCount]
  );

  // Сид из чата важнее детерминированного: его и показываем, и применяем.
  const seed =
    refine && channel === 'external' && chatSeed
      ? mergeBriefSeedPlotLines(chatSeed, deterministicSeed)
      : deterministicSeed;
  const total =
    seed.chapters.length + seed.plotLines.length + seed.characters.length + seed.locations.length;

  // Наружу отдаём только сид из чата: детерминированный мастер соберёт сам.
  const chatSeedActive = refine && channel === 'external' && !!chatSeed;
  useEffect(() => {
    onSeedChange?.(chatSeedActive ? seed : null);
  }, [chatSeedActive, seed, onSeedChange]);

  const runApply = async () => {
    if (!onApply) return;
    setApplying(true);
    try {
      // Сид из чата уже уточнён моделью: провенанс «уточнено ИИ» тот же.
      const llmRefined = refine && (channel === 'external' ? Boolean(chatSeed) : showAiRefine);
      await onApply(seed, { llmRefined });
    } catch (caught) {
      // Применение сида меняет книгу целиком: молчаливый отказ оставлял бы
      // пользователя с ощущением «нажал — ничего не произошло».
      reportError(caught, 'workspace.brief-seed-apply');
    } finally {
      setApplying(false);
    }
  };

  const handleApplyClick = () => {
    // Применённую структуру пересобираем только через подтверждение — и всегда
    // после главы с текстом: написанное сохраняется, болванки заменяются.
    if (hasWrittenChapters || applied) {
      setConfirmOpen(true);
      return;
    }
    void runApply();
  };

  const handleConfirm = () => {
    setConfirmOpen(false);
    if (applied && onRebuild) {
      onRebuild();
      return;
    }
    void runApply();
  };

  return (
    <div
      className={cn(
        'rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white/70 dark:bg-zinc-900/40 p-3 space-y-2.5',
        className
      )}
    >
      <div className="flex items-center gap-1.5 text-2xs font-semibold text-zinc-700 dark:text-zinc-200">
        <Sparkles className="w-3.5 h-3.5 text-primary" />
        Структура из брифа
      </div>

      {total === 0 ? (
        <p className="text-2xs leading-relaxed text-muted-foreground dark:text-muted-foreground">
          Пока нечего собирать — добавьте в бриф конфликт, арку, финал, поворотные события, крючки,
          персонажей или локации: структура появляется из разбора брифа сама.
        </p>
      ) : (
        <>
          <p
            title="Структура соберётся из разбора брифа: главы пойдут болванками по крючкам и поворотам, написанные главы и уже созданные сущности не пострадают."
            className="text-2xs leading-relaxed text-muted-foreground dark:text-muted-foreground"
          >
            Будет создано:{' '}
            <span className="font-medium text-zinc-700 dark:text-zinc-200">
              {countLabel(seed.chapters.length, ['глава', 'главы', 'глав'])}
            </span>
            {seed.plotLines.length > 0 && (
              <>
                {', '}
                {countLabel(seed.plotLines.length, ['сюжетная линия', 'сюжетные линии', 'сюжетных линий'])}
              </>
            )}
            {seed.characters.length > 0 && <>, {countLabel(seed.characters.length, ['персонаж', 'персонажа', 'персонажей'])}</>}
            {seed.locations.length > 0 && <>, {countLabel(seed.locations.length, ['локация', 'локации', 'локаций'])}</>}
            .
          </p>

          {showAiRefine && !applied && (
            <div className="space-y-2">
              <label
                title="Служебный агент «Сеятель из брифа» разложит замысел на главы и линии точнее — через API или в бесплатном внешнем чате, на выбор."
                className="flex cursor-pointer items-center gap-2 text-2xs leading-snug text-zinc-600 dark:text-zinc-300"
              >
                <Checkbox
                  checked={refine}
                  onCheckedChange={value => setRefine(value === true)}
                  className="h-3.5 w-3.5"
                />
                <span className="min-w-0">Уточнить структуру через ИИ (необязательно)</span>
              </label>

              {refine && channel === 'api' && !hasApiKey && (
                <Note tone="attention">
                  Нет ключа провайдера — переключитесь на внешний чат или добавьте ключ в
                  «Настройках API».
                </Note>
              )}

              {refine && (
                <SegmentedControl
                  value={channel}
                  onChange={setChannel}
                  ariaLabel="Канал Сеятеля из брифа"
                  size="sm"
                  options={[
                    { id: 'api', label: 'API', testId: 'brief-seed-channel-api' },
                    {
                      id: 'external',
                      label: 'Внешний чат',
                      testId: 'brief-seed-channel-external',
                    },
                  ]}
                />
              )}
            </div>
          )}

          {refine && channel === 'external' && !applied && book && (
            <BriefSeedChat
              book={book}
              chapterCount={targetChapterCount ?? (deterministicSeed.chapters.length || 1)}
              onSeed={setChatSeed}
            />
          )}

          {applied ? (
            <div className="space-y-2">
              {/* Статус-строка без акцентной заливки: структура уже есть, это факт,
                  а не призыв к действию. */}
              <p
                data-testid="brief-seed-status"
                className="flex items-center gap-1.5 text-2xs font-medium text-success"
              >
                <Check className="h-3.5 w-3.5 shrink-0" />
                Структура из брифа уже создана ·{' '}
                {countLabel(seed.chapters.length, ['глава', 'главы', 'глав'])}
              </p>
              {onApply && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleApplyClick}
                  disabled={applying}
                  data-testid="brief-seed-rebuild"
                  className="rounded-xl gap-1.5 text-xs"
                >
                  {applying ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  Пересобрать структуру
                </Button>
              )}
            </div>
          ) : (
            onApply && (
              <Button
                size="sm"
                onClick={handleApplyClick}
                disabled={applying}
                className="rounded-xl gap-1.5 text-xs"
              >
                {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                {applyLabel}
              </Button>
            )
          )}
        </>
      )}

      {!applied && !!brief && total === 0 && (
        <Note tone="note">
          Бриф разобран, но структуры в нём нет — допишите конфликт и повороты в ответе чата.
        </Note>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {applied ? 'Пересобрать структуру из брифа?' : 'Сформировать структуру из брифа?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Главы с текстом сохранятся, болванки добавятся и заменятся. Сюжетные линии, персонажи
              и локации добавятся без дублей — написанное не пострадает.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Отмена</AlertDialogCancel>
            <AlertDialogAction className="rounded-xl" onClick={handleConfirm}>
              {applied ? 'Пересобрать' : 'Сформировать'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
