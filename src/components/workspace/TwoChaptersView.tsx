import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Chapter } from '../../types/book';
import { ChapterEditor } from './ChapterEditor';
import { ChapterDiffStrip } from './ChapterDiffStrip';
import { ChapterIndicator } from './ChapterIndicator';
import { Button } from '../ui/button';
import { cn } from '@/lib/utils';

const chapterLabel = (chapter: Chapter) =>
  `Глава ${chapter.number}${chapter.title ? `. ${chapter.title}` : ''}`;

/**
 * Режим двух глав: две независимые колонки с редакторами, подсветкой различий
 * и синхронной прокруткой. Глобальная строка действий и ИИ-прогон остаются у
 * основной (левой) главы; вторую можно поменять местами или закрыть режим.
 */
const DIVIDER_RATIO_MIN = 0.25;
const DIVIDER_RATIO_MAX = 0.75;
const STACK_BELOW_WIDTH = 760;

const clampRatio = (value: number) =>
  Math.min(DIVIDER_RATIO_MAX, Math.max(DIVIDER_RATIO_MIN, value));

export const TwoChaptersView: React.FC<{
  primary: Chapter;
  secondary: Chapter | undefined;
  chapters: Chapter[];
  onSelectPrimary: (chapterId: string) => void;
  onSelectSecondary: (chapterId: string) => void;
  onSwap: () => void;
  onClose: () => void;
}> = ({ primary, secondary, chapters, onSelectPrimary, onSelectSecondary, onSwap, onClose }) => {
  const [showDiff, setShowDiff] = useState(true);
  const leftHostRef = useRef<HTMLElement | null>(null);
  const rightHostRef = useRef<HTMLElement | null>(null);
  const [hostsVersion, setHostsVersion] = useState(0);

  // Ширина самой области сравнения, а не окна: при открытых боковых панелях
  // две колонки на 1024px становились бы слишком узкими и переключались в
  // вертикальный стек.
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(() =>
    typeof window === 'undefined' ? 1024 : window.innerWidth
  );
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const measure = () => setContainerWidth(element.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const wideLayout = containerWidth >= STACK_BELOW_WIDTH;

  // Ручной разделитель колонок: как у боковой панели и заметок, тяжёлая
  // геометрия не пересчитывает редакторы на каждый кадр — меняется только
  // flex-basis левой колонки.
  const [ratio, setRatio] = useState(0.5);
  const dividerDragRef = useRef<{ startX: number; startRatio: number; width: number } | null>(
    null
  );

  const onDividerPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!wideLayout) return;
    event.preventDefault();
    const width = containerRef.current?.getBoundingClientRect().width ?? 0;
    if (width <= 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dividerDragRef.current = { startX: event.clientX, startRatio: ratio, width };
  };

  const onDividerPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dividerDragRef.current;
    if (!drag) return;
    setRatio(clampRatio(drag.startRatio + (event.clientX - drag.startX) / drag.width));
  };

  const onDividerPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dividerDragRef.current;
    if (!drag) return;
    const next = clampRatio(drag.startRatio + (event.clientX - drag.startX) / drag.width);
    dividerDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setRatio(next);
  };

  const onDividerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.1 : 0.02;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setRatio(value => clampRatio(value - step));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setRatio(value => clampRatio(value + step));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setRatio(DIVIDER_RATIO_MIN);
    } else if (event.key === 'End') {
      event.preventDefault();
      setRatio(DIVIDER_RATIO_MAX);
    }
  };

  const setLeftHost = useCallback((element: HTMLElement | null) => {
    leftHostRef.current = element;
    setHostsVersion(version => version + 1);
  }, []);
  const setRightHost = useCallback((element: HTMLElement | null) => {
    rightHostRef.current = element;
    setHostsVersion(version => version + 1);
  }, []);

  useEffect(() => {
    const left = leftHostRef.current;
    const right = rightHostRef.current;
    if (!left || !right) return;
    let syncing = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const sync = (source: HTMLElement, target: HTMLElement) => () => {
      if (syncing) return;
      const sourceMax = source.scrollHeight - source.clientHeight;
      const targetMax = target.scrollHeight - target.clientHeight;
      if (sourceMax <= 0 || targetMax <= 0) return;
      syncing = true;
      target.scrollTop = Math.max(0, Math.min(targetMax, (source.scrollTop / sourceMax) * targetMax));
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        syncing = false;
      }, 60);
    };
    const onLeft = sync(left, right);
    const onRight = sync(right, left);
    left.addEventListener('scroll', onLeft, { passive: true });
    right.addEventListener('scroll', onRight, { passive: true });
    return () => {
      left.removeEventListener('scroll', onLeft);
      right.removeEventListener('scroll', onRight);
      if (timer) clearTimeout(timer);
    };
  }, [hostsVersion, primary.id, secondary?.id]);

  const primaryOptions = useMemo(
    () =>
      chapters.map(chapter => (
        <option key={chapter.id} value={chapter.id}>
          {chapterLabel(chapter)}
        </option>
      )),
    [chapters]
  );
  const secondaryOptions = useMemo(
    () =>
      chapters
        .filter(chapter => chapter.id !== primary.id)
        .map(chapter => (
          <option key={chapter.id} value={chapter.id}>
            {chapterLabel(chapter)}
          </option>
        )),
    [chapters, primary.id]
  );

  const renderPane = (chapter: Chapter, role: 'primary' | 'secondary') => (
    <section
      data-testid={role === 'primary' ? 'two-chapters-primary' : 'two-chapters-secondary'}
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
      style={
        wideLayout && role === 'primary'
          ? { flex: `0 0 ${(ratio * 100).toFixed(3)}%` }
          : undefined
      }
    >
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-zinc-200/80 bg-background px-3 dark:border-zinc-800">
        <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-primary">
          {role === 'primary' ? 'Основная' : 'Вторая'}
        </span>
        <select
          value={chapter.id}
          onChange={event =>
            role === 'primary'
              ? onSelectPrimary(event.target.value)
              : onSelectSecondary(event.target.value)
          }
          aria-label={role === 'primary' ? 'Основная глава' : 'Вторая глава'}
          data-testid={role === 'primary' ? 'two-chapters-primary-select' : 'two-chapters-secondary-select'}
          className="h-7 min-w-0 flex-1 rounded-lg border border-border bg-background px-2 text-2xs text-foreground"
        >
          {role === 'primary' ? primaryOptions : secondaryOptions}
        </select>
        <ChapterIndicator chapter={chapter} />
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <ChapterEditor
          key={`${role}-${chapter.id}`}
          chapter={chapter}
          toolbarInBar={false}
          hideNotesPanel
          onScrollHost={role === 'primary' ? setLeftHost : setRightHost}
        />
      </div>
    </section>
  );

  return (
    <div
      ref={containerRef}
      data-testid="two-chapters-view"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 bg-background px-3 py-1.5 dark:border-zinc-800">
        <span className="text-xs font-semibold text-foreground">Две главы</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowDiff(value => !value)}
            data-testid="two-chapters-diff-toggle"
            className="h-7 rounded-lg px-2 text-2xs"
          >
            {showDiff ? 'Скрыть различия' : 'Показать различия'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onSwap}
            disabled={!secondary}
            data-testid="two-chapters-swap"
            className="h-7 rounded-lg px-2 text-2xs"
          >
            Поменять главы
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            data-testid="two-chapters-close"
            className="h-7 rounded-lg px-2 text-2xs"
          >
            Закрыть сравнение
          </Button>
        </div>
      </div>

      {showDiff && (
        <ChapterDiffStrip
          leftTitle={chapterLabel(primary)}
          rightTitle={secondary ? chapterLabel(secondary) : 'Вторая глава не выбрана'}
          leftText={primary.content ?? ''}
          rightText={secondary?.content ?? ''}
        />
      )}

      <div
        className={cn(
          'flex min-h-0 flex-1 gap-px bg-zinc-200/80 dark:bg-zinc-800',
          wideLayout ? 'flex-row' : 'flex-col'
        )}
      >
        {renderPane(primary, 'primary')}
        {wideLayout && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Разделитель глав"
            aria-valuemin={Math.round(DIVIDER_RATIO_MIN * 100)}
            aria-valuemax={Math.round(DIVIDER_RATIO_MAX * 100)}
            aria-valuenow={Math.round(ratio * 100)}
            tabIndex={0}
            data-testid="two-chapters-divider"
            title="Потяните, чтобы изменить ширину колонок"
            onPointerDown={onDividerPointerDown}
            onPointerMove={onDividerPointerMove}
            onPointerUp={onDividerPointerUp}
            onPointerCancel={onDividerPointerUp}
            onDoubleClick={() => setRatio(0.5)}
            onKeyDown={onDividerKeyDown}
            className="group relative z-10 my-1.5 w-3 shrink-0 cursor-col-resize touch-none rounded-full bg-background outline-none focus-visible:bg-primary/10"
          >
            <span
              aria-hidden
              className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-zinc-300 transition-colors group-hover:bg-primary/50 group-focus-visible:bg-primary/60 dark:bg-zinc-700"
            />
          </div>
        )}
        {secondary ? (
          renderPane(secondary, 'secondary')
        ) : (
          <section
            data-testid="two-chapters-secondary-empty"
            className={cn(
              'flex min-h-0 min-w-0 flex-col items-center justify-center gap-2 bg-background p-6 text-center text-xs text-muted-foreground',
              wideLayout && 'flex-1'
            )}
          >
            {chapters.some(chapter => chapter.id !== primary.id) ? (
              <>
                <p>Выберите вторую главу для сравнения.</p>
                <select
                  aria-label="Вторая глава"
                  value=""
                  onChange={event => {
                    if (event.target.value) onSelectSecondary(event.target.value);
                  }}
                  data-testid="two-chapters-secondary-empty-select"
                  className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                >
                  <option value="">Выбрать главу…</option>
                  {secondaryOptions}
                </select>
              </>
            ) : (
              <p>В книге пока одна глава — добавьте ещё, чтобы сравнивать их рядом.</p>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
