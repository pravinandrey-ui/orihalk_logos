import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '../../ui/tooltip';
import { PipelineStepper } from '../PipelineStepper';
import { stepModeLabel, stepModeName } from '../stageModeLabels';

/**
 * Причина выключенного чипса текущего этапа.
 *
 * `disabled`-кнопка не получает ни мыши, ни фокуса, поэтому тултип на ней самом
 * не откроется. Причина должна жить на фокусируемой обёртке (или в
 * `aria-describedby`), а не только в подсказке.
 */
function render(props: Partial<ComponentProps<typeof PipelineStepper>> = {}) {
  return renderToStaticMarkup(
    <TooltipProvider>
      <PipelineStepper status={{}} currentIndex={0} {...props} />
    </TooltipProvider>
  );
}

describe('PipelineStepper', () => {
  it('без текста главы объясняет отказ на фокусируемой обёртке', () => {
    const markup = render({ canRun: false, hasContent: false });
    const wrapper =
      markup.match(/<span[^>]*data-testid="pipeline-current-stage-blocked"[^>]*>/)?.[0] ?? '';

    expect(wrapper).toContain('tabindex="0"');
    expect(wrapper).toContain('aria-label="Сначала напишите текст главы — этап работает по нему."');
    // Сама кнопка остаётся честно выключенной.
    const button = markup.match(/<button[^>]*data-testid="action-bar-primary"[^>]*>/)?.[0] ?? '';
    expect(button).toContain('disabled=""');
  });

  it('во время чужого агента называет занятость, а не «Запустить»', () => {
    const markup = render({ isBusy: true, canRun: true, hasContent: true });
    expect(markup).toContain('Идёт другой агент — дождитесь его завершения.');
    expect(markup).not.toContain('Запустить · Cmd/Ctrl + Enter');
  });

  it('доступный чипс не получает лишнюю обёртку', () => {
    const markup = render({ canRun: true, hasContent: true });
    expect(markup).not.toContain('pipeline-current-stage-blocked');
  });

  it('«авто» без ключа называется чатом, а не общим «авто»', () => {
    // Сам тултип в статической разметке не рендерится, поэтому проверяем
    // подписи, которые он и бейдж списка используют.
    expect(stepModeLabel('auto', false)).toBe('Чат');
    expect(stepModeName('auto', false)).toBe('авто: ключа нет — внешний чат');
    expect(stepModeLabel('auto', true)).toBe('Авто');
    expect(stepModeName('auto', true)).toBe('авто: API, при лимите — чат');
    // Ключ неизвестен — подпись не выдумывает маршрут.
    expect(stepModeLabel('auto', undefined)).toBe('Авто');
  });
});
