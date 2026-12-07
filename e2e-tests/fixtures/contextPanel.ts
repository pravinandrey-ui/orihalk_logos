import { expect, type Page } from '@playwright/test';

/**
 * Раздел правой области.
 *
 * Справа больше нет «слайд-бара» с вкладками: там полоса значков, а по нажатию
 * открывается содержимое **одного** раздела. Тест, которому нужен раздел,
 * нажимает его значок — идемпотентно: уже открытый раздел клика не требует
 * (повторное нажатие его закрывает).
 */
export async function openContextSection(page: Page, name: RegExp | string): Promise<void> {
  const rail = page.getByTestId('context-rail');
  const button = rail.getByRole('button', { name });
  await expect(button).toBeVisible();
  if ((await button.getAttribute('aria-pressed')) !== 'true') {
    await button.click();
  }
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}
