import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Открыть Radix-меню мышью — без клавиатурного костыля.
 *
 * Почему `focus()` + `keyboard.press('Enter')` был костылём: после закрытия
 * соседнего слоя указатель оставался на триггере, и Radix получал `pointerdown`
 * «наружу» в тот же кадр — меню закрывалось. Здесь две части:
 *  1. `mouse.move(0, 0)` — сбрасывает hover, тултип триггера не висит над меню;
 *  2. `click({ force: true })` — клик не зависит от перекрытия и не ждёт
 *     стабильности элемента, которую ломает закрывающийся слой.
 * Дальше ждём именно `role=menu`: если гонка всё же случится, тест упадёт
 * внятно, а не «случайно».
 */
export async function openRadixMenu(page: Page, triggerTestId: string): Promise<Locator> {
  await page.mouse.move(0, 0);
  const trigger = page.getByTestId(triggerTestId);
  await expect(trigger).toBeVisible();
  await trigger.click({ force: true });

  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  return menu;
}

/** Открыть меню и выбрать пункт: самый частый сценарий в спеках. */
export async function pickMenuItem(
  page: Page,
  triggerTestId: string,
  itemTestId: string
): Promise<void> {
  const menu = await openRadixMenu(page, triggerTestId);
  const item = menu.getByTestId(itemTestId);
  await expect(item).toBeVisible();
  await item.click();
}
