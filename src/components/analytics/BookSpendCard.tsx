import React from 'react';
import { Clock, Coins, ExternalLink, Zap } from 'lucide-react';
import type { Book } from '../../types/book';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { formatTokens, tokenTitle } from '../../utils/tokenFormat';
import { readBookSpend, untaggedRequests } from '../../utils/bookSpend';
import { formatRelativeTime } from '../../utils/time';
import { countLabel } from '../../utils/pluralize';
import { formatGrouped } from '../../utils/volumeCounters';
import { cn } from '@/lib/utils';
import { PANEL, CARD_TITLE, CARD_HINT } from './analyticsFormat';

/**
 * Расход по открытой книге — только расход: токены, запросы, экономия внешних
 * чатов и время последнего вызова. Денег нет: единственная честная единица
 * учёта — токены.
 *
 * Факты рукописи (символы, изменения мира, сущности Библии) живут в «Объёме и
 * балансе»: раньше обе карточки называли одни и те же числа. Журнал вызовов
 * ограничен 30 записями, поэтому суммы берутся из персистентного агрегата
 * `byBook`, а не из истории.
 *
 * «Всего по приложению» — единственное место с общим итогом, и это
 * `Настройки → Статистика токенов`: здесь сознательно нет второго.
 */
export const BookSpendCard: React.FC<{ book: Book }> = ({ book }) => {
  const byBook = useApiStatsStore(state => state.byBook);
  const totalRequests = useApiStatsStore(state => state.totalRequests);

  const spend = readBookSpend(byBook, book.id);
  const untagged = untaggedRequests(totalRequests, byBook);

  const cards = [
    {
      id: 'tokens',
      label: 'Токены по книге',
      value: formatGrouped(spend.totalTokens),
      hint: countLabel(spend.requests, ['запрос', 'запроса', 'запросов']) + ' по книге',
      icon: <Zap className="h-4 w-4 text-muted-foreground" />,
    },
    {
      id: 'split',
      label: 'Вход и ответ',
      value: `${formatTokens(spend.promptTokens)} / ${formatTokens(spend.completionTokens)}`,
      hint: `вход / ответ · ${tokenTitle(spend.totalTokens)}`,
      icon: <Coins className="h-4 w-4 text-muted-foreground" />,
    },
    {
      id: 'external',
      label: 'Внешние этапы · сэкономлено',
      value: `${formatTokens(spend.savedTokens)} токенов`,
      hint:
        spend.externalRequests > 0
          ? countLabel(spend.externalRequests, ['этап', 'этапа', 'этапов']) + ' мимо API'
          : 'внешних этапов по книге ещё не было',
      icon: <ExternalLink className="h-4 w-4 text-muted-foreground" />,
    },
    {
      id: 'last',
      label: 'Последний вызов',
      value: spend.lastAt > 0 ? formatRelativeTime(spend.lastAt) : 'вызовов не было',
      hint:
        spend.failedRequests > 0
          ? `в том числе ${countLabel(spend.failedRequests, ['сбой', 'сбоя', 'сбоев'])}`
          : 'без сбоев',
      icon: <Clock className="h-4 w-4 text-muted-foreground" />,
    },
  ];

  return (
    <section
      data-testid="analytics-spend"
      className={cn(PANEL, 'space-y-3 p-5')}
      aria-labelledby="analytics-spend-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="analytics-spend-title" className={CARD_TITLE}>
          Расход по книге
        </h2>
        <span className={CARD_HINT}>Всего по приложению — Настройки → Статистика токенов</span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(card => (
          <div
            key={card.id}
            className="rounded-xl border border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800"
          >
            <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
              {card.icon}
              {card.label}
            </div>
            <div className="mt-1 text-base font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
              {card.value}
            </div>
            <p className={cn('mt-0.5', CARD_HINT)}>{card.hint}</p>
          </div>
        ))}
      </div>

      {/* Честные оговорки независимы: вызовы без метки книги и экономия внешних
          чатов — разные факты, и одна не должна прятать другую. Счётчик внешних
          вызовов берём по книге, а не общий по приложению. */}
      {untagged > 0 && (
        <p className={CARD_HINT} data-testid="analytics-spend-untagged">
          {countLabel(untagged, ['вызов', 'вызова', 'вызовов'])} без привязки к книге — сделаны до
          появления метки, книга не определена.
        </p>
      )}
      {spend.externalRequests > 0 && (
        <p className={CARD_HINT} data-testid="analytics-spend-external-note">
          {countLabel(spend.externalRequests, ['вызов', 'вызова', 'вызовов'])} этой книги прошли во
          внешних чатах — экономия видна в карточке ниже.
        </p>
      )}
    </section>
  );
};
