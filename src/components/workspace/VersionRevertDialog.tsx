import React, { useEffect, useState } from 'react';
import { Chapter, VersionSnapshot } from '../../types/book';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { cn } from '@/lib/utils';
import { DiffStats, DiffToken, diffStats } from '../../utils/textDiff';
import { diffWordsAsync } from '../../utils/textDiffWorker';
import { reportError } from '../../utils/errorReporter';
import { countLabel } from '../../utils/pluralize';
import { formatAbsoluteDateTime, formatRelativeTime } from '../../utils/time';
import { AlertTriangle, Loader2, RotateCcw } from 'lucide-react';

interface VersionRevertDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Номер и название главы — для подзаголовка. */
  chapter: Chapter;
  /** Версия, к которой откатываемся (левая колонка). */
  snapshot: VersionSnapshot | null;
  /**
   * Материализованный текст версии: в журнале он хранится патчем, поэтому
   * диалог получает готовую строку, а не читает `snapshot.content` напрямую.
   */
  snapshotText: string;
  /** Текущий текст главы (правая колонка). */
  currentText: string;
  /** Главы с текстом после текущей: их план и саммари писались по текущей версии. */
  subsequentChapters: Chapter[];
  /** Пока идёт откат — кнопки блокируются. */
  isReverting?: boolean;
  onConfirm: () => void;
}

function countWords(text: string): number {
  return text.trim() ? (text.match(/\S+/g) ?? []).length : 0;
}

/**
 * Подсветка diff внутри колонки. Левая колонка показывает всё, что было в
 * снапшоте (удалённые относительно текущей фрагменты — красным), правая —
 * текущий текст (добавленные — зелёным). Токены «чужой» стороны пропускаем,
 * так что колонки всегда складываются в полный исходный текст.
 */
const DiffText: React.FC<{ tokens: DiffToken[]; side: 'old' | 'new' }> = ({ tokens, side }) => (
  <>
    {tokens.map((token, index) => {
      if (token.type === 'equal') return <span key={index}>{token.text}</span>;
      if (token.type === (side === 'old' ? 'del' : 'add')) {
        return (
          <span
            key={index}
            className={cn(
              'rounded px-0.5',
              side === 'old'
                ? 'bg-danger/10 text-danger line-through decoration-danger/70 dark:bg-danger/15 dark:text-danger'
                : 'bg-success/10 text-success dark:bg-success/15 dark:text-success'
            )}
          >
            {token.text}
          </span>
        );
      }
      return null;
    })}
  </>
);

/** Скелетон на время расчёта: подпись «Считаю различия…» вместо пустого списка. */
const DiffSkeleton: React.FC = () => (
  <div data-testid="diff-skeleton" role="status" className="space-y-2 py-1">
    <span className="sr-only">Считаю различия…</span>
    {[92, 78, 86, 64, 74].map((width, index) => (
      <span
        key={index}
        className="block h-2.5 animate-pulse rounded-full bg-zinc-200/80 dark:bg-zinc-800"
        style={{ width: `${width}%` }}
      />
    ))}
  </div>
);

/**
 * Диалог отката главы к сохранённой версии. Перед применением показывает старую
 * и текущую редакции бок о бок с пословной подсветкой изменений и предупреждает,
 * что откат сдвинет вклад главы в Библию мира и может рассинхронизировать
 * планы/саммари последующих глав. Откат выполняется только по подтверждению.
 */
export const VersionRevertDialog: React.FC<VersionRevertDialogProps> = ({
  open,
  onOpenChange,
  chapter,
  snapshot,
  snapshotText,
  currentText,
  subsequentChapters,
  isReverting,
  onConfirm,
}) => {
  /** Diff считается в воркере: закрытие диалога отменяет расчёт. */
  const [diff, setDiff] = useState<{ tokens: DiffToken[]; stats: DiffStats } | null>(null);

  useEffect(() => {
    if (!open || !snapshot) {
      setDiff(null);
      return;
    }
    const controller = new AbortController();
    setDiff(null);
    diffWordsAsync(snapshotText, currentText, { signal: controller.signal })
      .then(tokens => setDiff({ tokens, stats: diffStats(tokens) }))
      .catch(error => {
        // Отмена — не ошибка: диалог просто закрыли. Сбой расчёта показываем
        // пустым diff, чтобы индикатор «Считаю различия…» не висел вечно, но
        // сам сбой пишем в журнал — иначе он исчезнет молча.
        if (controller.signal.aborted) return;
        setDiff({ tokens: [], stats: { added: 0, removed: 0 } });
        reportError(error, 'history.revert-diff', { silent: true });
      });
    return () => controller.abort();
  }, [open, snapshot, snapshotText, currentText]);

  const tokens = diff?.tokens ?? [];
  const stats = diff?.stats ?? null;

  const snapshotWords = snapshot ? countWords(snapshotText) : 0;
  const currentWords = countWords(currentText);

  const numbers = subsequentChapters.map(ch => ch.number).sort((a, b) => a - b);
  const numbersPreview = numbers.slice(0, 8).join(', ');
  const numbersMore = numbers.length > 8 ? ` и ещё ${numbers.length - 8}` : '';

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="3xl"
      bodyClassName="scrollbar-soft"
      icon={<RotateCcw className="h-5 w-5" />}
      iconTone="muted"
      title={snapshot ? `Откат к версии от ${new Date(snapshot.timestamp).toLocaleTimeString()}` : 'Откат версии'}
      description={
        <>
          Глава {chapter.number}
          {chapter.title ? (
            <>
              {' · '}
              <strong className="text-zinc-700 dark:text-zinc-300">{chapter.title}</strong>
            </>
          ) : null}
        </>
      }
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={isReverting}
            className="rounded-xl text-xs text-muted-foreground hover:text-zinc-800 dark:hover:text-zinc-100"
          >
            Отмена
          </Button>
          <Button
            onClick={onConfirm}
            disabled={isReverting || !snapshot}
            className="gap-1.5 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90"
          >
            {isReverting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Откатываем…
              </>
            ) : (
              <>
                <RotateCcw className="h-3.5 w-3.5" />
                Откатить версию
              </>
            )}
          </Button>
        </>
      }
    >
      {/* Легенда diff и объём изменений */}
      <div className="my-3 flex flex-wrap items-center gap-2 text-2xs">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2 py-1 font-medium text-success dark:bg-success/15 dark:text-success">
          <span className="h-2 w-2 rounded-full bg-success/10" />
          добавлено в текущей
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-danger/10 px-2 py-1 font-medium text-danger dark:bg-danger/15 dark:text-danger">
          <span className="h-2 w-2 rounded-full bg-danger/10" />
          удалено относительно старой
        </span>
        <span
          data-testid="version-diff-stats"
          className="ml-auto font-semibold tabular-nums text-muted-foreground dark:text-muted-foreground"
        >
          {stats ? (
            <>
              <span className="text-success dark:text-success">+{stats.added}</span>{' '}
              <span className="text-danger dark:text-danger">−{stats.removed}</span> слов
            </>
          ) : (
            'Считаю различия…'
          )}
        </span>
      </div>

      <div className="space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          {/* Снапшот: к нему откатываемся */}
          <div className="flex min-w-0 flex-col rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/40">
            <div className="mb-1.5 flex items-baseline justify-between gap-2">
              <span
                className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground"
                title={snapshot ? formatAbsoluteDateTime(snapshot.timestamp) : undefined}
              >
                {snapshot ? `Версия · ${formatRelativeTime(snapshot.timestamp)}` : 'Версия'}
              </span>
              <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                {countLabel(snapshotWords, ['слово', 'слова', 'слов'])}
              </span>
            </div>
            <div className="max-h-[45vh] min-h-[8rem] overflow-y-auto whitespace-pre-wrap font-serif text-xs leading-relaxed text-zinc-700 scrollbar-soft dark:text-zinc-300">
              {diff ? <DiffText tokens={tokens} side="old" /> : <DiffSkeleton />}
            </div>
          </div>

          {/* Текущий текст главы */}
          <div className="flex min-w-0 flex-col rounded-2xl border border-primary/25 bg-primary/10 p-3 dark:border-primary/30 dark:bg-primary/15">
            <div className="mb-1.5 flex items-baseline justify-between gap-2">
              <span className="text-2xs font-semibold uppercase tracking-wider text-primary dark:text-primary">
                Текущая версия
              </span>
              <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                {countLabel(currentWords, ['слово', 'слова', 'слов'])}
              </span>
            </div>
            <div className="max-h-[45vh] min-h-[8rem] overflow-y-auto whitespace-pre-wrap font-serif text-xs leading-relaxed text-zinc-700 scrollbar-soft dark:text-zinc-300">
              {diff ? <DiffText tokens={tokens} side="new" /> : <DiffSkeleton />}
            </div>
          </div>
        </div>

        {/* Последствия отката */}
        <div className="flex items-start gap-2.5 rounded-2xl border border-warning/25 bg-warning/10 p-3.5 text-xs leading-relaxed text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Откат изменит текст главы — изменится и её вклад в Библию мира. После отката
            Библия будет помечена как неактуальная.
            {numbers.length > 0 && (
              <>
                {' '}
                Планы и саммари глав {numbersPreview}
                {numbersMore} могли опираться на текущую версию — их стоит перепроверить.
              </>
            )}
          </span>
        </div>
      </div>
    </ModalShell>
  );
};
