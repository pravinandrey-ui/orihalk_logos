import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '../../ui/tooltip';
import { ContinuousRunButton } from '../ContinuousRunButton';

/**
 * «Непрерывная генерация» в контуре «Я пишу сам»: кнопка выключена, но причина
 * обязана читаться и без тултипа на `disabled`-кнопке.
 */
function render(disabledReason?: string | null) {
  return renderToStaticMarkup(
    <TooltipProvider>
      <ContinuousRunButton
        onClick={() => undefined}
        finaleHint={null}
        disabledReason={disabledReason}
      />
    </TooltipProvider>
  );
}

describe('ContinuousRunButton', () => {
  it('держит причину отказа на фокусируемой обёртке', () => {
    const markup = render('В этом контуре прогонять по главам нечего');
    const wrapper =
      markup.match(/<span[^>]*data-testid="action-bar-continuous-reason"[^>]*>/)?.[0] ?? '';

    expect(wrapper).toContain('tabindex="0"');
    expect(wrapper).toContain('aria-label="В этом контуре прогонять по главам нечего"');
    const button = markup.match(/<button[^>]*data-testid="action-bar-continuous"[^>]*>/)?.[0] ?? '';
    expect(button).toContain('disabled=""');
  });

  it('доступная кнопка обходится без обёртки', () => {
    const markup = render(null);
    expect(markup).not.toContain('action-bar-continuous-reason');
    expect(markup).toContain('data-testid="action-bar-continuous"');
  });
});
