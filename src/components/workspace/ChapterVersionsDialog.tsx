// icon-allow-file: HISTORY и UNDO осознанно повторяются в заголовке, пустом состоянии и кнопках отката
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Chapter, VersionSnapshot } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { BUSY, HISTORY, TRANSFER, UNDO } from '../icons/semantics';
import { countLabel, versionsLabel } from '../../utils/pluralize';
import { diffStats, type DiffStats, type DiffToken } from '../../utils/textDiff';
import { diffWordsAsync } from '../../utils/textDiffWorker';
import { materializeSnapshot } from '../../utils/chapterHistory';
import { splitDiffTokensByScenes, sceneWordCount, type VersionDiffSide } from '../../utils/versionDiff';
import { countWords } from '../../utils/words';
import { formatAbsoluteDateTime, formatRelativeTime } from '../../utils/time';
import { askConfirm } from '../../utils/confirmAction';
import { showActionToast, showError, showSuccess } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
import { reportError } from '../../utils/errorReporter';
import { actualizeBible } from '../../utils/bibleActualization';
import { launchWorldChannel } from '../../utils/launchChannel';
import { toast } from 'sonner';

const SOURCE_LABELS: Record<string, string> = {
  manual: 'ручная',
  ai: 'ИИ',
  revert: 'откат',
};

interface VersionOption {
  id: string;
  text: string;
  words: number;
  timestamp: number | null;
  label: string;
  isCurrent: boolean;
  snap: VersionSnapshot | null;
}

const CURRENT_ID = 'current';

/** Нормальный вид пустой истории: одна ссылка на массив, без пересборки на рендер. */
const EMPTY_HISTORY: VersionSnapshot[] = [];

function versionOptionLabel(version: VersionOption): string {
  if (version.isCurrent) return `Текущая версия · ${countLabel(version.words, ['слово', 'слова', 'слов'])}`;
  const time = version.timestamp
    ? new Date(version.timestamp).toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';
  return `${version.label}${time ? ` · ${time}` : ''} · ${countLabel(version.words, ['слово', 'слова', 'слов'])}`;
}

function VersionMeta({ version }: { version: VersionOption }) {
  if (version.isCurrent || !version.snap) {
    return (
      <span className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
        <span>сейчас в редакторе</span>
        <span>•</span>
        <span>{countLabel(version.words, ['слово', 'слова', 'слов'])}</span>
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
      <span title={formatAbsoluteDateTime(version.snap.timestamp)}>
        {formatRelativeTime(version.snap.timestamp)}
      </span>
      <span>•</span>
      <span>{countLabel(version.words, ['слово', 'слова', 'слов'])}</span>
      {version.snap.source && (
        <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-muted-foreground">
          {SOURCE_LABELS[version.snap.source] ?? version.snap.source}
        </span>
      )}
    </span>
  );
}

/**
 * Сравнение двух версий одной главы по сценам.
 *
 * Вместо двух отдельных модалок «история → откат» здесь один экран: выбираются
 * два варианта одной главы (текущий и любой сохранённый срез), сцены идут
 * параллельными карточками с подсветкой изменений, а откат выполняется только
 * явной кнопкой с подтверждением.
 */
export const ChapterVersionsDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chapter: Chapter;
  /** Текущий текст редактора: он может опережать запись из-за debounce. */
  content: string;
}> = ({ open, onOpenChange, chapter, content }) => {
  const revertChapterVersion = useBookStore(state => state.revertChapterVersion);
  const currentBook = useBookStore(state => state.currentBook);
  const isHistoryLoading = useBookStore(state => state.historyLoading[chapter.id] ?? false);
  const loadChapterHistory = useBookStore(state => state.loadChapterHistory);

  const [leftId, setLeftId] = useState<string>(CURRENT_ID);
  const [rightId, setRightId] = useState<string>(CURRENT_ID);
  const [diff, setDiff] = useState<{ tokens: DiffToken[]; stats: DiffStats } | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [revertingId, setRevertingId] = useState<string | null>(null);
  const initializedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initializedRef.current = null;
      return;
    }
    void loadChapterHistory(chapter.id);
  }, [open, chapter.id, loadChapterHistory]);

  const history = chapter.contentHistory ?? EMPTY_HISTORY;
  const historyCount = Math.max(history.length, chapter.historyCount ?? 0);

  const versions = useMemo<VersionOption[]>(() => {
    const current: VersionOption = {
      id: CURRENT_ID,
      text: content,
      words: countWords(content),
      timestamp: null,
      label: 'Текущая версия',
      isCurrent: true,
      snap: null,
    };
    const snapshots = [...history]
      .sort((a, b) => b.timestamp - a.timestamp)
      .map(snap => {
        const text = materializeSnapshot(history, snap.id);
        if (text === null) return null;
        const option: VersionOption = {
          id: snap.id,
          text,
          words: countWords(text),
          timestamp: snap.timestamp,
          label: snap.description || 'Версия',
          isCurrent: false,
          snap,
        };
        return option;
      })
      .filter((item): item is VersionOption => item !== null);
    return [current, ...snapshots];
  }, [content, history]);

  const snapshotVersions = versions.filter(version => !version.isCurrent);

  // По умолчанию сравниваем последнюю сохранённую версию с текущей. Повторно
  // сбрасываем выбор при новом открытии или после подгрузки журнала.
  useEffect(() => {
    if (!open) return;
    if (isHistoryLoading && snapshotVersions.length === 0) return;
    const key = `${chapter.id}:${snapshotVersions.length}:${isHistoryLoading}`;
    if (initializedRef.current === key) return;
    initializedRef.current = key;
    setLeftId(snapshotVersions[0]?.id ?? CURRENT_ID);
    setRightId(CURRENT_ID);
  }, [open, chapter.id, isHistoryLoading, snapshotVersions]);

  const leftVersion = versions.find(version => version.id === leftId) ?? versions[0];
  const rightVersion = versions.find(version => version.id === rightId) ?? versions[0];

  useEffect(() => {
    if (!open || !leftVersion || !rightVersion) {
      setDiff(null);
      setDiffLoading(false);
      return;
    }
    const controller = new AbortController();
    setDiff(null);
    setDiffLoading(true);
    diffWordsAsync(leftVersion.text, rightVersion.text, { signal: controller.signal })
      .then(tokens => setDiff({ tokens, stats: diffStats(tokens) }))
      .catch(error => {
        if (controller.signal.aborted) return;
        setDiff({ tokens: [], stats: { added: 0, removed: 0 } });
        reportError(error, 'history.compare-diff', { silent: true });
      })
      .finally(() => {
        if (!controller.signal.aborted) setDiffLoading(false);
      });
    return () => controller.abort();
  }, [open, leftVersion, rightVersion]);

  const leftScenes = useMemo(
    () => (diff ? splitDiffTokensByScenes(diff.tokens, 'left') : []),
    [diff]
  );
  const rightScenes = useMemo(
    () => (diff ? splitDiffTokensByScenes(diff.tokens, 'right') : []),
    [diff]
  );

  const subsequentChapters = useMemo(() => {
    if (!currentBook) return [];
    return currentBook.chapters
      .filter(ch => ch.number > chapter.number && ch.content?.trim())
      .sort((a, b) => a.number - b.number);
  }, [currentBook, chapter.number]);

  const handleActualizeBible = async () => {
    const book = useBookStore.getState().currentBook;
    const target = book?.chapters.find(ch => ch.id === chapter.id);
    if (!book || !target) return;
    if (launchWorldChannel(book) === 'external') {
      toast.info('Библию обновляет этап «Мир» во внешнем чате — запустите его в чипсах пайплайна.');
      return;
    }
    try {
      await actualizeBible(book, [target]);
      showSuccess('Библия обновлена и синхронизирована');
    } catch (error) {
      showError(getErrorMessage(error, 'Ошибка обновления Библии'));
    }
  };

  const revertTo = async (version: VersionOption) => {
    if (version.isCurrent || !version.snap) return;
    const numbers = subsequentChapters.map(ch => ch.number).sort((a, b) => a - b);
    const numbersPreview = numbers.slice(0, 8).join(', ');
    const numbersMore = numbers.length > 8 ? ` и ещё ${numbers.length - 8}` : '';
    const confirmed = await askConfirm({
      title: `Откатить главу к версии от ${new Date(version.snap.timestamp).toLocaleTimeString()}?`,
      description: `Текущий текст главы будет заменён выбранной версией. Библия будет помечена как неактуальная.${
        numbers.length > 0
          ? ` Планы и саммари глав ${numbersPreview}${numbersMore} могли опираться на текущую версию — их стоит перепроверить.`
          : ''
      }`,
      confirmLabel: 'Откатить версию',
      danger: true,
    });
    if (!confirmed) return;
    setRevertingId(version.id);
    try {
      revertChapterVersion(chapter.id, version.snap.id);
    } finally {
      setRevertingId(null);
    }
    onOpenChange(false);
    if (subsequentChapters.length > 0) {
      showActionToast('Версия восстановлена', {
        description: 'Библию и последующие главы стоит перепроверить.',
        actionLabel: 'Обновить Библию',
        onAction: () => void handleActualizeBible(),
      });
    } else {
      showSuccess('Версия восстановлена. Библию стоит перепроверить.');
    }
  };

  const renderSelect = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    testId: string
  ) => (
    <label className="flex min-w-0 flex-1 flex-col gap-1 text-2xs text-muted-foreground">
      <span>{label}</span>
      <select
        value={value}
        onChange={event => onChange(event.target.value)}
        data-testid={testId}
        className="h-8 w-full min-w-0 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
      >
        {versions.map(version => (
          <option key={version.id} value={version.id}>
            {versionOptionLabel(version)}
          </option>
        ))}
      </select>
    </label>
  );

  const renderColumn = (side: VersionDiffSide, version: VersionOption) => {
    const scenes = side === 'left' ? leftScenes : rightScenes;
    const tone =
      side === 'left'
        ? 'border-zinc-200/80 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-900/40'
        : 'border-primary/25 bg-primary/[0.04] dark:border-primary/30 dark:bg-primary/10';
    return (
      <section data-testid={`version-compare-${side}`} className="min-w-0">
        <div className="sticky top-0 z-10 border-b border-border bg-card/95 px-3 py-2.5 backdrop-blur">
          <div className="flex items-center gap-2">
            <span
              className={
                side === 'left'
                  ? 'rounded-full bg-muted px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground'
                  : 'rounded-full bg-primary/10 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-primary'
              }
            >
              Вариант {side === 'left' ? 'A' : 'B'}
            </span>
            <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground" title={version.label}>
              {version.isCurrent ? 'Сейчас в редакторе' : version.label}
            </span>
          </div>
          <div className="mt-1">
            <VersionMeta version={version} />
          </div>
        </div>

        <div className="space-y-2 p-2.5">
          {scenes.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-2xs text-muted-foreground">
              В этой версии нет текста.
            </p>
          ) : (
            scenes.map((scene, index) => (
              <article
                key={index}
                data-testid={`version-compare-${side}-scene-${index}`}
                className={`rounded-xl border ${tone}`}
              >
                <header className="flex items-center justify-between gap-2 border-b border-border/70 px-2.5 py-1.5">
                  <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Сцена {index + 1}
                  </span>
                  <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                    {countLabel(sceneWordCount(scene), ['слово', 'слова', 'слов'])}
                  </span>
                </header>
                <div className="whitespace-pre-wrap break-words px-3 py-2 font-serif text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
                  {scene.map((token, tokenIndex) => {
                    if (token.type === 'equal') {
                      return <React.Fragment key={tokenIndex}>{token.text}</React.Fragment>;
                    }
                    const changed =
                      (side === 'left' && token.type === 'del') ||
                      (side === 'right' && token.type === 'add');
                    if (!changed) return null;
                    return (
                      <span
                        key={tokenIndex}
                        className={
                          side === 'left'
                            ? 'rounded bg-danger/10 px-0.5 text-danger line-through decoration-danger/60 dark:bg-danger/15'
                            : 'rounded bg-success/15 px-0.5 text-success dark:bg-success/20'
                        }
                      >
                        {token.text}
                      </span>
                    );
                  })}
                </div>
              </article>
            ))
          )}
        </div>
      </section>
    );
  };

  const leftSnapshot = leftVersion && !leftVersion.isCurrent ? leftVersion : null;
  const rightSnapshot = rightVersion && !rightVersion.isCurrent ? rightVersion : null;

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="4xl"
      bodyClassName="scrollbar-soft p-4 sm:p-5"
      icon={<HISTORY className="h-5 w-5" />}
      title="Сравнение версий главы"
      description={
        <>
          Глава {chapter.number}
          {chapter.title ? (
            <>
              {' · '}
              <strong className="text-zinc-700 dark:text-zinc-300">{chapter.title}</strong>
            </>
          ) : null}
          <span className="mt-0.5 block">
            {historyCount > 0
              ? `Хранятся последние 5 автоматических срезов: ${versionsLabel(historyCount)}. Два варианта показываются по сценам.`
              : 'История пока пуста — сравнение появится после первого среза текста.'}
          </span>
        </>
      }
      testId="chapter-versions-dialog"
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={!!revertingId}
            className="rounded-xl text-xs text-muted-foreground hover:text-zinc-800 dark:hover:text-zinc-100"
          >
            Закрыть
          </Button>
          {leftSnapshot && (
            <Button
              variant="outline"
              onClick={() => void revertTo(leftSnapshot)}
              disabled={!!revertingId}
              data-testid="version-compare-revert-left"
              className="gap-1.5 rounded-xl text-xs"
            >
              <UNDO className="h-3.5 w-3.5" />
              Откатить к варианту A
            </Button>
          )}
          {rightSnapshot && (
            <Button
              variant="outline"
              onClick={() => void revertTo(rightSnapshot)}
              disabled={!!revertingId}
              data-testid="version-compare-revert-right"
              className="gap-1.5 rounded-xl text-xs"
            >
              <UNDO className="h-3.5 w-3.5" />
              Откатить к варианту B
            </Button>
          )}
          {!leftSnapshot && !rightSnapshot && (
            <Button disabled className="gap-1.5 rounded-xl text-xs">
              <UNDO className="h-3.5 w-3.5" /> Нет версии для отката
            </Button>
          )}
        </>
      }
    >
      {isHistoryLoading && snapshotVersions.length === 0 ? (
        <div
          data-testid="chapter-history-loading"
          className="flex min-h-[320px] flex-col items-center justify-center gap-2 text-xs text-muted-foreground"
        >
          <BUSY className="h-5 w-5 animate-spin" />
          Загружаю журнал версий…
        </div>
      ) : snapshotVersions.length === 0 ? (
        <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
          <HISTORY className="h-5 w-5 text-muted-foreground" />
          Сохранённых версий пока нет. Внесите правку — приложение снимет срез «до изменений»,
          и здесь появится сравнение по сценам.
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-border bg-muted/20 p-3">
            {renderSelect(
              'Вариант A',
              leftVersion?.id ?? CURRENT_ID,
              setLeftId,
              'version-compare-left-select'
            )}
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => {
                setLeftId(rightVersion?.id ?? CURRENT_ID);
                setRightId(leftVersion?.id ?? CURRENT_ID);
              }}
              aria-label="Поменять варианты местами"
              title="Поменять варианты местами"
              data-testid="version-compare-swap"
              className="mb-0.5 h-8 w-8 shrink-0 rounded-lg"
            >
              <TRANSFER className="h-3.5 w-3.5" />
            </Button>
            {renderSelect(
              'Вариант B',
              rightVersion?.id ?? CURRENT_ID,
              setRightId,
              'version-compare-right-select'
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-2xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-danger/10 px-2 py-1 font-medium text-danger dark:bg-danger/15">
              <span className="h-2 w-2 rounded-full bg-danger/40" />
              удалено из A
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2 py-1 font-medium text-success dark:bg-success/15">
              <span className="h-2 w-2 rounded-full bg-success/40" />
              добавлено в B
            </span>
            <span
              data-testid="version-compare-stats"
              className="ml-auto font-semibold tabular-nums text-muted-foreground"
            >
              {leftVersion?.id === rightVersion?.id ? (
                'выбраны одинаковые версии'
              ) : diffLoading || !diff ? (
                'Считаю различия…'
              ) : (
                <>
                  <span className="text-success dark:text-success">+{diff.stats.added}</span>{' '}
                  <span className="text-danger dark:text-danger">−{diff.stats.removed}</span> слов
                </>
              )}
            </span>
          </div>

          {leftVersion && rightVersion && (
            <div
              data-testid="version-compare-scenes"
              className="max-h-[56vh] overflow-y-auto rounded-2xl border border-border bg-card scrollbar-soft"
            >
              <div className="grid grid-cols-1 divide-y divide-border md:grid-cols-2 md:divide-x md:divide-y-0">
                {renderColumn('left', leftVersion)}
                {renderColumn('right', rightVersion)}
              </div>
            </div>
          )}

          <p className="text-2xs leading-relaxed text-muted-foreground">
            Откат заменит текущий текст выбранной версией и пометит Библию как неактуальную.
            Изменения применяются только по кнопке с подтверждением.
          </p>
        </div>
      )}
    </ModalShell>
  );
};
