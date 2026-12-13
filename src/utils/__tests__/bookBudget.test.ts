import { describe, expect, it } from 'vitest';
import { readTokenBudget } from '../bookBudget';
import { emptyBookSpend } from '../bookSpend';
import { makeBook } from '../../test/factories';

const spend = (totalTokens: number) => ({ ...emptyBookSpend(), totalTokens });

describe('readTokenBudget', () => {
  it('без бюджета не считает превышение', () => {
    const status = readTokenBudget(makeBook(), spend(1000));
    expect(status.budget).toBe(0);
    expect(status.exceeded).toBe(false);
  });

  it('считает остаток и превышение', () => {
    const book = makeBook({ tokenBudget: 1000 });
    expect(readTokenBudget(book, spend(400))).toMatchObject({
      budget: 1000,
      spent: 400,
      remaining: 600,
      exceeded: false,
    });
    expect(readTokenBudget(book, spend(1200))).toMatchObject({
      remaining: -200,
      exceeded: true,
    });
    expect(readTokenBudget(book, spend(1000))).toMatchObject({
      remaining: 0,
      exceeded: false,
    });
  });

  it('битый бюджет игнорируется', () => {
    const book = makeBook({ tokenBudget: -5 });
    expect(readTokenBudget(book, spend(10)).budget).toBe(0);
  });
});
