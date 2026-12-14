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
import { ExternalChatCards } from '../external/ExternalChatCards';
import { SegmentedControl } from '../ui/segmented-control';
import { DEFAULT_EXTERNAL_CHAT_ID } from '../../data/externalChats';
import { getString, setString } from '../../utils/localStore';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import { sessionOrDefaultChannel } from '../../utils/launchChannel';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { buildSeriesPlanExternalPrompt } from '../../agents/runner';
import { runSeriesPlan } from '../../agents/runner';
import { useBookStore } from '../../stores/useBookStore';
import {
  AUTHOR_SHEET_CHARS,
  SERIES_CHAPTERS_MAX,
  SERIES_CHAPTERS_MIN,
  SERIES_VOLUMES_MAX,
  SERIES_VOLUMES_MIN,
  parseSeriesPlan,
  seriesPlanStats,
  seriesPlanWarnings,
  type SeriesPlan,
} from '../../utils/bookSeries';
import { countWords } from '../../utils/words';
import { chaptersLabel, countLabel } from '../../utils/pluralize';
import { cn } from '@/lib/utils';
import { LIBRARY } from '../icons/semantics';
import { BUSY, WARNING } from '../icons/uiGlyphs';

type SeriesChannel = 'manual' | 'api' | 'external';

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
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [channel, setChannel] = useState<SeriesChannel>('manual');
  const [chatId, setChatId] = useState(DEFAULT_EXTERNAL_CHAT_ID);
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
    setIsGenerating(false);
    setError(null);
    setNotice(null);
    const savedChat = getString(STORAGE_KEYS.externalFavoriteChat) || DEFAULT_EXTERNAL_CHAT_ID;
    setChatId(savedChat);
    const store = useSettingsStore.getState();
    const wantsApi = sessionOrDefaultChannel() === 'api';
    setChannel(
      wantsApi && store.hasKeyForProvider(store.getActiveConfig().provider)
        ? 'api'
        : 'external'
    );
  }, [open, sourceBook?.id]);

  const externalPrompt = useMemo(
    () =>
      sourceBook
        ? buildSeriesPlanExternalPrompt(
            sourceBook,
            {
              volumes,
              chaptersPerVolume,
              authorSheetsPerVolume: authorSheets,
            },
            chatId
          ).prompt
        : '',
    [sourceBook, volumes, chaptersPerVolume, authorSheets, chatId]
  );

  const stats = plan ? seriesPlanStats(plan, { authorSheetsPerVolume: authorSheets }) : null;
  const warnings = useMemo(() => (plan ? seriesPlanWarnings(plan) : []), [plan]);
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

  const selectChannel = (next: SeriesChannel) => {
    setChannel(next);
    setError(null);
    setNotice(null);
  };

  const selectChat = (next: string) => {
    setChatId(next);
    setString(STORAGE_KEYS.externalFavoriteChat, next);
  };

  const generateWithApi = async () => {
    if (!sourceBook) return;
    setIsGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const generated = await runSeriesPlan(sourceBook, {
        volumes,
        chaptersPerVolume,
        authorSheetsPerVolume: authorSheets,
      });
      if (!generated) {
        setError('Модель вернула план, который не разобрался. Попробуйте ещё раз или вставьте JSON вручную.');
        return;
      }
      const serialized = JSON.stringify(generated, null, 2);
      setAnswer(serialized);
      setPlan(generated);
      setNotice(`План готов: ${generated.volumes.length} томов. Проверьте даты и канон перед созданием.`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось получить план серии.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCreate = async () => {
    if (!sourceBook || !plan) return;
    setIsCreating(true);
    setError(null);
    try {
      const created = useBookStore.getState().createSeriesFromBook(sourceBook, plan, {
        authorSheetsPerVolume: authorSheets,
      });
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

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-2xs font-semibold text-muted-foreground">Как заполнить план</span>
            <SegmentedControl
              value={channel}
              onChange={selectChannel}
              ariaLabel="Канал плана серии"
              size="sm"
              options={[
                { id: 'manual', label: 'Сам', testId: 'series-channel-manual' },
                { id: 'api', label: 'API', testId: 'series-channel-api' },
                { id: 'external', label: 'Чат', testId: 'series-channel-external' },
              ]}
            />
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

          {channel === 'api' ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-border bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-2xs leading-snug text-muted-foreground">
                Модель соберёт весь план серии: тома, даты, канон и голоса. Проверьте даты и
                сущности перед созданием.
              </p>
              <Button
                size="sm"
                className="shrink-0 gap-1 rounded-lg text-2xs"
                data-testid="series-generate-api"
                disabled={isGenerating || !sourceBook}
                onClick={() => void generateWithApi()}
              >
                {isGenerating ? <BUSY className="h-3 w-3 animate-spin" /> : null}
                {isGenerating ? 'Собираю…' : 'Собрать план'}
              </Button>
            </div>
          ) : null}

          {channel === 'external' ? (
            <>
              <ChatPromptBlock
                prompt={externalPrompt}
                label="Промпт для модели"
                testId="series-prompt-block"
                promptTestId="series-prompt"
                copyTestId="series-prompt-copy"
              />
              <ExternalChatCards
                selectedChatId={chatId}
                onSelect={selectChat}
                title="Рекомендованные чаты"
                defaultExpanded
                hideSearch={false}
              />
            </>
          ) : null}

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

          {notice ? (
            <p
              className="rounded-xl border border-success/40 bg-success/10 p-2.5 text-2xs text-success"
              data-testid="series-plan-notice"
            >
              {notice}
            </p>
          ) : null}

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
              {warnings.length > 0 ? (
                <ul
                  className="space-y-1 rounded-xl border border-warning/40 bg-warning/10 p-2.5 text-2xs text-warning"
                  data-testid="series-plan-warnings"
                >
                  {warnings.map(warning => (
                    <li key={warning}>· {warning}</li>
                  ))}
                </ul>
              ) : null}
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
                      {volume.period ? ` · период: ${volume.period}` : ''}
                    </p>
                    {volume.canonEntities ? (
                      <p className="mt-0.5 text-muted-foreground">
                        Канон: персонажей {volume.canonEntities.characters?.length ?? 0}, мест{' '}
                        {volume.canonEntities.locations?.length ?? 0}, предметов{' '}
                        {volume.canonEntities.items?.length ?? 0}
                      </p>
                    ) : null}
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
