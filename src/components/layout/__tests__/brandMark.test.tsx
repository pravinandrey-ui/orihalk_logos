import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { BrandMark, type BrandMarkSize, type BrandMarkMotion } from '../BrandMark';

/**
 * Знак бренда — inline SVG, а не картинка.
 *
 * Проверяем разметку строкой (`renderToStaticMarkup`, окружение `node`): jsdom в
 * проекте нет (docs/TESTING.md §2), а инварианты здесь текстовые — какие слои и
 * классы попали в разметку. Главный из них: **кольцо** может вращаться,
 * **буква** — никогда. Это смысл знака, а не вкус, поэтому он закреплён здесь и
 * в e2e.
 */

function render(size?: BrandMarkSize, motion?: BrandMarkMotion, className?: string): string {
  return renderToStaticMarkup(
    <BrandMark size={size} motion={motion} className={className} />
  );
}

/** Тег `<svg data-testid="…">` целиком: по нему видно, что попало в слой. */
function openingTag(markup: string, testId: string): string {
  const start = markup.indexOf(`data-testid="${testId}"`);
  expect(start, testId).toBeGreaterThanOrEqual(0);
  const from = markup.lastIndexOf('<', start);
  const to = markup.indexOf('>', start);
  return markup.slice(from, to + 1);
}

describe('BrandMark', () => {
  it('рисует знак слоями: кольцо и буква, без <img>', () => {
    const markup = render();

    expect(markup).toContain('data-testid="brand-mark-ring"');
    expect(markup).toContain('data-testid="brand-mark-letter"');
    // Растровых ассетов в разметке больше нет: знак — единственный источник.
    expect(markup).not.toContain('<img');
  });

  it('знак декоративный: обёртка скрыта от скринридера', () => {
    const markup = render();

    expect(markup).toContain('data-testid="brand-mark"');
    expect(markup).toContain('aria-hidden="true"');
  });

  it('вращает кольцо и никогда — букву', () => {
    const markup = render();

    // Выбранная скорость — «12 секунд на виток» для обеих лент; класс стоит на
    // группе колец, потому что направление у встречной ленты своё.
    expect(openingTag(markup, 'brand-mark-ring-group')).toContain('animate-spin-mid');
    expect(openingTag(markup, 'brand-mark-letter')).not.toContain('animate-');
  });

  it('по просьбе ставит знак в статичную позу', () => {
    const markup = render('sm', 'never');

    expect(markup).not.toContain('animate-spin');
  });

  it('размер задаёт обёртка: 36px в шапке, 56px на заставке', () => {
    expect(render('sm')).toContain('h-9 w-9');
    expect(render('sm')).not.toContain('h-14 w-14');
    expect(render('lg')).toContain('h-14 w-14');
    expect(render('lg')).not.toContain('h-9 w-9');
  });

  it('рисует выбранный знак: номер проставлен, каталога выбора больше нет', () => {
    // «Лента двойная» — единственный знак приложения (`brand/chosenMark.ts`):
    // номера в хранилище нет, и это и есть проверка, что подписки не осталось.
    expect(render()).toContain('data-logo-variant="51"');
  });

  it('красит знак CSS-переменными, а не цветом в разметке', () => {
    const markup = render();

    // Палитра знака живёт в globals.css: тема перекрашивает его сама.
    expect(markup).toContain('var(--logo-5)');
    expect(markup).toContain('var(--logo-1)');
    // Буква читает свою пару, а не рампу кольца.
    expect(markup).toContain('var(--logo-ink-1)');
    expect(markup).not.toMatch(/fill="#[0-9a-fA-F]{3}/);
  });

  it('внешний класс доезжает до обёртки (наведение в шапке)', () => {
    expect(render('sm', 'auto', 'group-hover:scale-[1.04]')).toContain('group-hover:scale-[1.04]');
  });

});
