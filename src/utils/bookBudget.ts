/**
 * Мягкий бюджет книги: сколько потрачено, сколько осталось, превышен ли он.
 *
 * Это не лимит прогона и не второй счётчик расхода: бюджет — надстройка над
 * `readBookSpend`, которая только объясняет, когда автор вышел за свою же
 * границу. Остановка прогона по бюджету — отдельный слой, его здесь нет.
 */
import type { Book } from '../types/book';
import type { BookSpend } from './bookSpend';

export interface TokenBudgetStatus {
  budget: number;
  spent: number;
  remaining: number;
  /** Доля израсходованного 0..1+; без бюджета — 0. */
  ratio: number;
  exceeded: boolean;
}

export function readTokenBudget(book: Book | null | undefined, spend: BookSpend): TokenBudgetStatus {
  const raw = book?.tokenBudget;
  const budget = Number.isFinite(raw) && (raw ?? 0) > 0 ? Math.round(raw!) : 0;
  const spent = Math.max(0, Math.round(spend.totalTokens || 0));
  if (budget === 0) {
    return { budget: 0, spent, remaining: 0, ratio: 0, exceeded: false };
  }
  return {
    budget,
    spent,
    remaining: budget - spent,
    ratio: spent / budget,
    exceeded: spent > budget,
  };
}
