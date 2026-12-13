import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SegmentedControl, type SegmentedOption } from '../segmented-control';

/**
 * Markup-контракт `SegmentedControl` — без jsdom и без кликов: компонент
 * рендерится в строку (`renderToStaticMarkup`), а инварианты проверяются по
 * разметке. Так держимся правил `docs/TESTING.md` §2/§7: jsdom в проекте нет.
 */

const OPTIONS: SegmentedOption<'authors' | 'genres'>[] = [
  { id: 'authors', label: 'Авторы', count: 240, countTestId: 'tab-count-authors' },
  { id: 'genres', label: 'Жанры', count: 12, countTestId: 'tab-count-genres' },
];

function render(
  props: Partial<ComponentProps<typeof SegmentedControl<'authors' | 'genres'>>> = {}
) {
  return renderToStaticMarkup(
    <SegmentedControl
      value="authors"
      onChange={() => undefined}
      options={OPTIONS}
      ariaLabel="Под-вкладки"
      {...props}
    />
  );
}

/** Каждая кнопка-сегмент отдельной строкой: проще проверять классы поштучно. */
function segments(markup: string): string[] {
  return markup.match(/<button[\s\S]*?<\/button>/g) ?? [];
}

describe('SegmentedControl', () => {
  it('заливает активный сегмент подложкой primary/10 с акцентным текстом', () => {
    const [active] = segments(render());
    expect(active).toContain('bg-primary/10');
    expect(active).toContain('text-primary');
    expect(active).toContain('font-semibold');
    expect(active).toContain('aria-pressed="true"');
  });

  it('оставляет неактивный сегмент без заливки', () => {
    const [, inactive] = segments(render());
    expect(inactive).toContain('aria-pressed="false"');
    expect(inactive).not.toContain('bg-primary/10');
    expect(inactive).toContain('text-muted-foreground');
  });

  it('не заливает ни один сегмент сплошным primary', () => {
    for (const markup of [render(), render({ value: 'genres' })]) {
      for (const segment of segments(markup)) {
        expect(segment).not.toMatch(/bg-primary(?![-/\w])/);
      }
    }
  });

  it('прячет счётчик от доступного имени и красит его только у активного', () => {
    const [active, inactive] = segments(render());
    expect(active).toContain('data-testid="tab-count-authors"');
    expect(active).toContain('aria-hidden="true"');
    expect(active).toContain('text-primary');
    expect(inactive).toContain('text-muted-foreground');
    expect(render()).not.toContain('Авторы 240');
  });

  it('в режиме tabs отдаёт роли tablist/tab и aria-selected', () => {
    const markup = render({ semantics: 'tabs' });
    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('role="tab"');
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain('aria-selected="false"');
  });

  it('по умолчанию остаётся группой кнопок и всегда ставит aria-pressed', () => {
    const markup = render();
    expect(markup).toContain('role="group"');
    expect(markup).not.toContain('role="tablist"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('aria-pressed="false"');
  });

  it('выключает disabled-сегмент', () => {
    const markup = renderToStaticMarkup(
      <SegmentedControl
        value="authors"
        onChange={() => undefined}
        options={[{ id: 'authors', label: 'Авторы', disabled: true }]}
        ariaLabel="Под-вкладки"
      />
    );
    expect(markup).toContain('disabled=""');
    expect(markup).toContain('disabled:opacity-50');
  });

  it('переключает плотность кегля по size', () => {
    expect(render({ size: 'xs' })).toContain('h-7');
    expect(render({ size: 'sm' })).toContain('text-2xs');
    expect(render({ size: 'md' })).toContain('text-xs');
  });

  it('размер xxs собирает контрол высотой 28px — как чипс пайплайна', () => {
    const markup = render({ size: 'xxs' });
    const [active] = segments(markup);
    // Дорожка `p-0.5` (2px) + сегмент `h-6` (24px) = 28px в сборе.
    expect(markup).toContain('p-0.5');
    expect(active).toContain('h-6');
    expect(active).toContain('text-2xs');
  });

  it('размер xs держит сегмент в строке рабочей зоны', () => {
    const [active, inactive] = segments(render({ size: 'xs' }));
    for (const segment of [active, inactive]) {
      expect(segment).toContain('h-7');
      expect(segment).toContain('text-2xs');
    }
    expect(active).toContain('aria-pressed="true"');
    expect(inactive).toContain('aria-pressed="false"');
  });

  it('связывает причину выключенного сегмента с кнопкой, а не только с title', () => {
    const markup = renderToStaticMarkup(
      <SegmentedControl
        value="authors"
        onChange={() => undefined}
        options={[
          {
            id: 'authors',
            label: 'Авторы',
            disabled: true,
            title: 'Нужен ключ API',
          },
        ]}
        ariaLabel="Под-вкладки"
      />
    );
    const describedBy = markup.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(describedBy, 'у выключенного сегмента должна быть связь с причиной').toBeTruthy();
    expect(markup).toContain(`id="${describedBy}"`);
    expect(markup).toContain('Нужен ключ API');
    expect(markup).toContain('sr-only');
  });

  it('пробрасывает data-testid полосы и сегментов — e2e-локаторы не ломаются', () => {
    const markup = renderToStaticMarkup(
      <SegmentedControl
        value="api"
        onChange={() => undefined}
        options={[
          { id: 'api', label: 'API', testId: 'stage-channel-api' },
          { id: 'external', label: 'Чат', testId: 'stage-channel-external' },
        ]}
        ariaLabel="Канал запуска этапа"
        testId="stage-channel-switch"
        size="xs"
      />
    );
    expect(markup).toContain('data-testid="stage-channel-switch"');
    expect(markup).toContain('data-testid="stage-channel-api"');
    expect(markup).toContain('data-testid="stage-channel-external"');
    expect(markup).toContain('aria-pressed="true"');
  });
});
