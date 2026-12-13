// icon-allow-file: LIBRARY — иконка диалога и кнопки создания, один смысл «серия»
/**
 * «Превратить книгу в серию»: план из чата → N новых книг рядом с оригиналом.
 *
 * Диалог намеренно не запускает модель сам: первый срез режима принимает готовый
 * JSON плана (внешний чат или локальная модель). Это тот же принцип, что у
 * «Архитектора книги»: промпт копируется, ответ разбирается тем же парсером, а
 * создание книг идёт штатным стором.
 *
 * Оригинал остаётся отдельной книгой. Он получает только `seriesId` — метку
 * цикла, без которой `buildSeriesBible` не увидит первый том.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Book } from '../../types/book';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { ChatPromptBlock } from '../external/ChatPromptBlock';
import { useBookStore } from '../../stores/useBookStore';
import {
  AUTHOR_SHEET_CHARS,
  SERIES_CHAPTERS_MAX,
  SERIES_CHAPTERS_MIN,
  SERIES_VOLUMES_MAX,
  SERIES_VOLUMES_MIN,
  buildSeriesPlanPrompt,
  buildSeriesSourceDigest,
  parseSeriesPlan,
  seriesPlanStats,
  type SeriesPlan,
} from '../../utils/bookSeries';
import { countWords } from '../../utils/words';
import { chaptersLabel, countLabel } from '../../utils/pluralize';
import { cn } from '@/lib/utils';
import { LIBRARY } from '../icons/semantics';
import { BUSY, WARNING } from '../icons/uiGlyphs';

interface CreateSeriesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Источник серии: его стиль, канон и Библия станут общими для томов. */
  sourceBook: Book | null;
  /** Хотя бы один том создан: менеджер сам решит, открывать ли его. */
  onCreated: (books: Book[]) => void;
}

function clampInt(value: string, min: number, max: number, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export const CreateSeriesDialog: React.FC<CreateSeriesDialogProps> = ({
  open,
  onOpenChange,
  sourceBook,
  onCreated,
}) => {
  const [volumes, setVolumes] = useState(3);
  const [chaptersPerVolume, setChaptersPerVolume] = useState(36);
  const [authorSheets, setAuthorSheets] = useState(15);
  const [answer, setAnswer] = useState('');
  const [plan, setPlan] = useState<SeriesPlan | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Свежий источник для префилла: диалог не должен сбрасывать уже введённые
  // значения на каждой перерисовке стора, поэтому эффект зависит от id.
  const sourceRef = useRef<Book | null>(sourceBook);
  useEffect(() => {
    sourceRef.current = sourceBook;
  }, [sourceBook]);

  useEffect(() => {
    if (!open) return;
    const source = sourceRef.current;
    setVolumes(3);
    setChaptersPerVolume(
      source?.generationConfig?.targetChapterCount &&
        source.generationConfig.targetChapterCount > 0
        ? Math.min(60, Math.max(24, source.generationConfig.targetChapterCount * 2))
        : 36
    );
    setAuthorSheets(15);
    setAnswer('');
    setPlan(null);
    setIsCreating(false);
    setError(null);
  }, [open, sourceBook?.id]);

  const prompt = useMemo(
    () =>
      sourceBook
        ? buildSeriesPlanPrompt(sourceBook, {
            volumes,
            chaptersPerVolume,
            authorSheetsPerVolume: authorSheets,
            sourceDigest: buildSeriesSourceDigest(sourceBook),
          })
        : '',
    [sourceBook, volumes, chaptersPerVolume, authorSheets]
  );

  const stats = plan ? seriesPlanStats(plan) : null;
  const expectedChapters = volumes * chaptersPerVolume;
  const expectedSheets = Math.round(
    ((expectedChapters * 2_300 * 6) / AUTHOR_SHEET_CHARS) * 10
  ) / 10;

  const handleAnswer = (value: string) => {
    setAnswer(value);
    const parsed = parseSeriesPlan(value, sourceBook?.title ? `${sourceBook.title}: серия` : '');
    setPlan(parsed);
    setError(parsed ? null : value.trim() ? 'План пока не разбирается: нужен JSON по формату.' : null);
  };

  const handleCreate = async () => {
    if (!sourceBook || !plan) return;
    setIsCreating(true);
    setError(null);
    try {
      const created = useBookStore.getState().createSeriesFromBook(sourceBook, plan);
      if (created.length === 0) {
        setError('Не удалось создать книги: хранилище не приняло запись.');
        return;
      }
      onCreated(created);
      onOpenChange(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось создать серию.');
    } finally {
      setIsCreating(false);
    }
  };

  const mismatch =
    plan &&
    (plan.volumes.length !== volumes ||
      plan.volumes.some(volume => volume.chapters.length !== chaptersPerVolume));

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      icon={<LIBRARY className="h-5 w-5" />}
      title="Превратить книгу в серию"
      description="Оригинал остаётся, рядом появляются новые книги с общими стилем, каноном и Библией"
      testId="create-series-dialog"
      footer={
        <>
          <Button
            variant="outline"
            className="rounded-xl text-xs"
            onClick={() => onOpenChange(false)}
          >
            Отмена
          </Button>
          <Button
            className="gap-1.5 rounded-xl text-xs"
            data-testid="create-series-submit"
            onClick={() => void handleCreate()}
            disabled={!plan || isCreating || !sourceBook}
          >
            {isCreating ? (
              <BUSY className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LIBRARY className="h-3.5 w-3.5" />
            )}
            {plan
              ? `Создать ${countLabel(plan.volumes.length, ['книгу', 'книги', 'книг'])}`
              : 'Создать серию'}
          </Button>
        </>
      }
    >
      {!sourceBook ? (
        <p className="text-xs text-muted-foreground">Книга-источник не выбрана.</p>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-muted/30 p-3 text-2xs">
            <p className="font-semibold text-zinc-800 dark:text-zinc-100">{sourceBook.title}</p>
            <p className="mt-1 leading-snug text-muted-foreground">
              {chaptersLabel(sourceBook.chapters.length)} ·{' '}
              {countWords(
                sourceBook.chapters.map(chapter => chapter.content).join('\n\n')
              ).toLocaleString('ru-RU')}{' '}
              слов. Текст оригинала не меняется; он получит метку серии и останется первым томом
              канона.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <Label className="text-2xs">Книг в серии</Label>
              <Input
                type="number"
                min={SERIES_VOLUMES_MIN}
                max={SERIES_VOLUMES_MAX}
                value={volumes}
                data-testid="series-volume-count"
                onChange={event =>
                  setVolumes(
                    clampInt(
                      event.target.value,
                      SERIES_VOLUMES_MIN,
                      SERIES_VOLUMES_MAX,
                      volumes
                    )
                  )
                }
                className="h-9 rounded-xl text-xs"
              />
            </label>
            <label className="space-y-1">
              <Label className="text-2xs">Глав в томе</Label>
              <Input
                type="number"
                min={SERIES_CHAPTERS_MIN}
                max={SERIES_CHAPTERS_MAX}
                value={chaptersPerVolume}
                data-testid="series-chapters-per-volume"
                onChange={event =>
                  setChaptersPerVolume(
                    clampInt(
                      event.target.value,
                      SERIES_CHAPTERS_MIN,
                      SERIES_CHAPTERS_MAX,
                      chaptersPerVolume
                    )
                  )
                }
                className="h-9 rounded-xl text-xs"
              />
            </label>
            <label className="space-y-1">
              <Label className="text-2xs">Авторских листов на том</Label>
              <Input
                type="number"
                min={1}
                max={40}
                value={authorSheets}
                data-testid="series-author-sheets"
                onChange={event =>
                  setAuthorSheets(clampInt(event.target.value, 1, 40, authorSheets))
                }
                className="h-9 rounded-xl text-xs"
              />
            </label>
          </div>

          <p className="text-2xs leading-snug text-muted-foreground">
            Ориентир плана: {volumes} × {chaptersPerVolume} = {expectedChapters} глав, около{' '}
            {expectedSheets} авторских листов. Фактический объём зависит от генерации.
          </p>

          <ChatPromptBlock
            prompt={prompt}
            label="Промпт для модели"
            testId="series-prompt-block"
            promptTestId="series-prompt"
            copyTestId="series-prompt-copy"
          />

          <label className="block space-y-1">
            <Label className="text-2xs">Ответ модели: JSON плана серии</Label>
            <textarea
              value={answer}
              data-testid="series-plan-answer"
              onChange={event => handleAnswer(event.target.value)}
              placeholder='{ "seriesTitle": "…", "volumes": [{ "title": "…", "synopsis": "…", "chapters": [{ "title": "…", "plan": "…" }] }] }'
              className="h-32 w-full resize-y rounded-xl border border-border bg-card p-2 font-mono text-2xs leading-relaxed"
            />
          </label>

          {error ? (
            <p
              className="flex items-start gap-1.5 rounded-xl border border-warning/40 bg-warning/10 p-2.5 text-2xs text-warning"
              data-testid="series-plan-error"
            >
              <WARNING className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0">{error}</span>
            </p>
          ) : null}

          {plan && stats ? (
            <div className="space-y-2" data-testid="series-plan-preview">
              <p className="text-2xs font-semibold text-zinc-700 dark:text-zinc-200">
                Разобрано: {stats.volumes} томов · {stats.chapters} глав · ≈ {stats.authorSheets}{' '}
                а.л.
              </p>
              {mismatch ? (
                <p className="text-2xs leading-snug text-muted-foreground">
                  План не совпадает с ориентиром по числу глав — это нормально: ориентир нужен
                  модели, а создаются книги по фактическому плану.
                </p>
              ) : null}
              <div className="grid gap-2 sm:grid-cols-2">
                {plan.volumes.map((volume, index) => (
                  <div
                    key={`${volume.title}:${index}`}
                    data-testid={`series-plan-volume-${index}`}
                    className={cn(
                      'rounded-2xl border border-border bg-card p-3 text-2xs',
                      'min-w-0'
                    )}
                  >
                    <p className="font-semibold text-zinc-800 dark:text-zinc-100">
                      {index + 1}. {volume.title}
                    </p>
                    {volume.synopsis ? (
                      <p className="mt-1 line-clamp-3 leading-snug text-muted-foreground">
                        {volume.synopsis}
                      </p>
                    ) : null}
                    <p className="mt-1.5 text-muted-foreground">
                      Глав: {volume.chapters.length}
                    </p>
                    <ul className="mt-1 space-y-0.5 text-muted-foreground">
                      {volume.chapters.slice(0, 3).map((chapter, chapterIndex) => (
                        <li key={`${chapter.title}:${chapterIndex}`} className="truncate">
                          · {chapter.title}
                        </li>
                      ))}
                      {volume.chapters.length > 3 ? (
                        <li>· ещё {volume.chapters.length - 3}…</li>
                      ) : null}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </ModalShell>
  );
};
