import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { Book } from '../../types/book';
import { API_HISTORY_LIMIT, useApiStatsStore } from '../../stores/useApiStatsStore';
import { formatExactTokens, formatTokens } from '../../utils/tokenFormat';
import { countLabel } from '../../utils/pluralize';
import { cn } from '@/lib/utils';
import { PANEL, CARD_TITLE, CARD_HINT } from './analyticsFormat';

/**
 * Экономия через внешние чаты: токены, не ушедшие в API. Считается по журналу
 * вызовов (`recordExternalCall`), разбивка — по номерам глав. Отбор — по
 * открытой книге: «Аналитика» читает одну книгу, а не всё приложение.
 */
export const ExternalSavingsCard: React.FC<{ book: Book }> = ({ book }) => {
  const history = useApiStatsStore(state => state.history);
  const external = history.filter(
    record => record.source === 'external' && record.bookId === book.id
  );

  const byChapter = new Map<number, { tokens: number; runs: number }>();
  for (const record of external) {
    const key = record.chapterNumber ?? 0;
    const entry = byChapter.get(key) ?? { tokens: 0, runs: 0 };
    entry.tokens += record.savedTokens ?? record.totalTokens ?? 0;
    entry.runs += 1;
    byChapter.set(key, entry);
  }
  const chapters = Array.from(byChapter.entries())
    .map(([chapterNumber, value]) => ({ chapterNumber, ...value }))
    .sort((a, b) => a.chapterNumber - b.chapterNumber);
  const totalTokens = chapters.reduce((sum, item) => sum + item.tokens, 0);
  const maxTokens = chapters.reduce((max, item) => Math.max(max, item.tokens), 0);

  return (
    <section
      data-testid="analytics-external-savings"
      className={cn(PANEL, 'space-y-3 p-5')}
      aria-labelledby="analytics-external-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="analytics-external-title" className={cn(CARD_TITLE, 'flex items-center gap-2')}>
          <ExternalLink className="h-4 w-4 text-muted-foreground" />
          Экономия через внешние чаты
        </h2>
        <span
          className="text-2xs text-muted-foreground tabular-nums"
          title={`${formatExactTokens(totalTokens)} токенов`}
        >
          внешние этапы · сэкономлено {formatTokens(totalTokens)} токенов
        </span>
      </div>

      {/* Разбивка по главам возможна только по журналу: агрегат книги (`byBook`)
          хранит суммы без номеров глав. Говорим это прямо, чтобы цифры на
          графике не читались как «вся экономия книги». */}
      <p className={CARD_HINT} data-testid="analytics-external-window-hint">
        Разбивка по главам — по последним {API_HISTORY_LIMIT} записям журнала вызовов: суммарная
        экономия книги хранится в агрегате без номеров глав.
      </p>

      {chapters.length === 0 ? (
      <div className="rounded-xl bg-zinc-50 px-4 py-6 text-center dark:bg-zinc-800/40">
          <p className={CARD_HINT}>
            Пока нет этапов, выполненных во внешних чатах. Переключите этап в режим «Внешний» или
            «Авто», чтобы начать экономить токены.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-100 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/40">
          <div className="flex min-h-32 items-end gap-2" style={{ minWidth: `${chapters.length * 56}px` }}>
            {chapters.map(item => (
              <div key={item.chapterNumber} className="flex flex-1 flex-col items-center gap-1.5">
                <span className="font-mono text-2xs font-bold text-success dark:text-success">
                  {formatTokens(item.tokens)}
                </span>
                <div
                  className="w-full max-w-[2.5rem] rounded-t-lg bg-success"
                  style={{
                    height: `${Math.max(6, maxTokens > 0 ? (item.tokens / maxTokens) * 110 : 6)}px`,
                  }}
                  title={`${formatExactTokens(item.tokens)} токенов · ${countLabel(item.runs, ['этап', 'этапа', 'этапов'])}`}
                />
                <span className="text-2xs text-muted-foreground">
                  {item.chapterNumber > 0 ? `Гл. ${item.chapterNumber}` : 'Без главы'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
