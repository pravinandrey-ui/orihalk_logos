import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Жанровый набор промптов: умолчание по жанру в мастере, запись набора в книгу
 * и чек-лист «Качество промптов».
 *
 * Набор — это не косметика: от него зависит, какими текстами говорят писатель,
 * контролёр канона и критик. Поэтому проверяем три входа: мастер (умолчание по
 * жанру), «Детали → Агенты» (запись в книгу) и «Здоровье пайплайна» (deep-link
 * к правилу).
 */

const HORROR_BOOK: BookFixture = {
  id: 'genre-set-book-1',
  title: 'Тихий дом',
  genre: 'Мистика',
  synopsis: 'Смотритель слышит шаги в пустом крыле.',
  promptSetId: 'horror',
  chapters: [
    {
      id: 'genre-set-ch-1',
      number: 1,
      title: 'Глава 1: Крыло',
      content: 'Дом молчал, но кто-то считал ступени.',
    },
  ],
};

const WIZARD_SEED: BookFixture = {
  id: 'genre-set-wizard-seed',
  title: 'Тихий порт',
  genre: 'Мистика',
  synopsis: 'Книга для проверки мастера.',
  chapters: [{ id: 'genre-set-wizard-ch', number: 1, title: 'Глава 1', content: 'Море молчало.' }],
};

async function openWizard(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Книги', exact: true }).click();
  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await page.getByTestId('create-book-mode-wizard').click();
  await page.getByTestId('create-book-open-wizard').click();
  await expect(page.getByTestId('wizard-title-input')).toBeVisible();
}

async function openDetailsTab(page: Page, tab: 'Помощники' | 'Сценарии работы'): Promise<void> {
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-advanced').click();
  await page.getByRole('tab', { name: tab }).click();
}

test('мастер: набор промптов определяется по жанру и меняется вручную', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, WIZARD_SEED);
  await gotoApp(page);
  await openWizard(page);
  await page.getByTestId('wizard-mode-ai').click();

  // Без жанров книга идёт на базовом наборе.
  await expect(page.getByTestId('wizard-prompt-set')).toBeVisible();
  await expect(page.getByTestId('wizard-prompt-set-label')).toHaveText('Базовый (универсальный)');

  // Жанры выбираются в одном диалоге: «Популярные» + «Все по семействам»,
  // справочник и «Показать все» слились в него (отличие было только в кнопках).
  await page.getByTestId('wizard-genres-pick').click();
  await expect(page.getByTestId('genre-picker-dialog')).toBeVisible();

  // Описание открывается осознанно — кнопкой ⓘ у записи. «Панель пуста при
  // открытии» на широком экране не проверить: диалог появляется под курсором,
  // который уже стоит на строке, а наведение там описание показывает. Это
  // проверяет следующий сценарий на узком экране.
  await page.getByRole('button', { name: 'Что такое Мистика' }).click();
  await expect(page.getByTestId('genre-dialog-info-name')).toHaveText('Мистика');

  await page.getByTestId('genre-dialog-item-Мистика').click();
  await page.getByTestId('genre-dialog-done').click();

  // Выбрали «Мистику» — набор определился по жанру, а манера жанра подставилась
  // сама (отдельного тумблера «Манера жанра» больше нет — это тот же пресет).
  await expect(page.getByTestId('wizard-prompt-set-label')).toHaveText('Хоррор и мистика');
  await expect(page.getByTestId(/^manner-chip-/)).toBeVisible();

  // Ручная смена набора: автор важнее жанровой рекомендации.
  await page.getByTestId('wizard-prompt-set-select').click();
  await page.getByRole('option', { name: 'Детектив и процедурал' }).click();
  await expect(page.getByTestId('wizard-prompt-set-label')).toHaveText('Детектив и процедурал');

  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
  // Этапы живут на третьем шаге — они объединены с каналом и провайдером.
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }
  await expect(page.getByRole('button', { name: /Шаг 3 из 4/ })).toBeVisible();

  // Подсказка контура — про **этот** набор: имя, его этапы и разница с текущим
  // составом. Раньше подсказка была одной на все наборы и обещала то, чего в
  // данных не было. В выбранном «ИИ пишет» — полный контур, поэтому «не
  // хватает» нет: рекомендация набора уже выполнена.
  const contour = page.getByTestId('wizard-stage-contour');
  await expect(contour).toContainText('Набор «Детектив и процедурал» рекомендует');
  await expect(contour).toContainText('План → Текст → Критика → Ревизия → Мир');
  await expect(page.getByTestId('wizard-stage-contour-missing')).toHaveCount(0);

  // «Добавить этапы жанра» дополняет состав, а не перезаписывает: сняли
  // «Критику» руками — подсказка называет её, кнопка возвращает, и «Мир»
  // по-прежнему последний.
  await page.getByRole('button', { name: 'Убрать этап «Критика»' }).click();
  await expect(page.getByTestId('wizard-stage-contour-missing')).toContainText(
    'не хватает: Критика'
  );
  await page.getByTestId('wizard-apply-stage-hint').click();
  await expect(page.getByTestId('wizard-step-row-critique')).toBeVisible();
  await expect(page.getByTestId('wizard-world-last-badge')).toBeVisible();
  await expect(page.getByTestId('wizard-stage-contour-missing')).toHaveCount(0);
});

test('узкий экран: выбор жанра не раскрывает описание под строкой', async ({ page }) => {
  // Мастер открываем на широком экране («Книги» на телефоне живут в нижней
  // навигации), а сужаем уже внутри него: правило наведения зависит только от
  // ширины, и список должен пережить сужение без прыжков.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, WIZARD_SEED);
  await gotoApp(page);
  await openWizard(page);
  await page.getByTestId('wizard-details-toggle').click();
  await page.setViewportSize({ width: 390, height: 844 });

  await page.getByTestId('wizard-genres-pick').click();
  await expect(page.getByTestId('genre-picker-dialog')).toBeVisible();

  // Клик по строке только выбирает: на телефоне панель раскрывалась под строкой,
  // и список прыгал под пальцем на каждом из четырёх-пяти жанров подряд.
  await page.getByTestId('genre-dialog-item-Мистика').click();
  await expect(page.getByTestId('genre-dialog-item-Мистика')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.getByTestId('genre-picker-dialog')).not.toContainText('Ориентиры');

  // Описание по-прежнему открывается осознанно — кнопкой ⓘ.
  await page.getByRole('button', { name: 'Что такое Мистика' }).click();
  await expect(page.getByTestId('genre-picker-dialog')).toContainText('Ориентиры');
});

test('«Детали → Агенты»: раздел «Набор книги» показывает набор из документа', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, HORROR_BOOK);
  await gotoApp(page);

  await openDetailsTab(page, 'Помощники');

  // Набор книги — запись в документ, а не переключение просмотра: у раздела свой
  // заголовок с названием книги и строка «Сейчас: …».
  await expect(page.getByText('Набор книги · «Тихий дом»')).toBeVisible();
  await expect(page.getByText('Сейчас:').first()).toContainText('Хоррор и мистика');
  await expect(page.getByText('Смена применится ко всей книге')).toBeVisible();
  // Селектор просмотра открывается сразу на наборе книги: править логично его.
  await expect(page.getByTestId('agent-prompt-set')).toContainText('Хоррор и мистика');
  // Правок в базовом наборе нет — подсказка про копирование не показывается.
  await expect(page.getByTestId('agent-base-edits-hint')).toHaveCount(0);
});

test('«Детали → Агенты»: два раздела — что редактирую и набор книги', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, HORROR_BOOK);
  await gotoApp(page);
  await openDetailsTab(page, 'Помощники');

  // «Агенты» — под-вкладка с той же строкой-описанием, что и остальные три.
  await expect(page.getByTestId('agents-header')).toContainText(
    'Тексты агентов набора: команда, служебные и редактор промпта'
  );

  // Первый раздел отвечает на «что я правлю», и его сноска говорит, что правки
  // наборов не пересекаются.
  await expect(page.getByText('Набор, который я редактирую', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Правки хранятся в наборе и не пересекаются')).toBeVisible();

  // Второй — на каких текстах работает книга: это запись в документ, а не
  // переключение просмотра, поэтому у неё свой заголовок с названием книги.
  await expect(page.getByText('Набор книги · «Тихий дом»')).toBeVisible();

  // Смена набора книги меняет строку «Сейчас» — значит, запись ушла в документ.
  await page.getByTestId('book-prompt-set').click();
  await page.getByRole('option', { name: 'Детектив и процедурал' }).click();
  await expect(page.getByText('Сейчас:').first()).toContainText('Детектив и процедурал');

  // …и не трогает то, что вы редактируете: селектор просмотра остался прежним.
  await expect(page.getByTestId('agent-prompt-set')).toContainText('Хоррор и мистика');
});

test('«Здоровье пайплайна»: провал качества — одна строка и deep-link к правилу', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, HORROR_BOOK);
  await gotoApp(page);

  // Ломаем правило руками автора: стираем у писателя абзац про сенсорные якоря.
  // Правка идёт тем же путём, что у пользователя — текст агента набора книги.
  await openDetailsTab(page, 'Помощники');
  await page.getByTestId('agent-row-writer').click();
  await page.getByTestId('agent-system-prompt').fill('Ты писатель. Пиши выразительно.');

  await openDetailsTab(page, 'Сценарии работы');

  // Пайплайн в порядке, качество — нет: **одна** строка вместо отдельного блока
  // с бейджем и семью пунктами. «Все 7 пунктов в порядке» больше не существует.
  const health = page.getByTestId('pipeline-health');
  await expect(health).toBeVisible();
  await expect(health).toContainText(/Пайплайн согласован · качество промптов: \d+ из 9/);

  await health.getByRole('button', { name: 'Показать' }).click();
  const issues = page.getByTestId('prompt-quality-issues');
  await expect(issues).toBeVisible();
  // В раскрытии — только проваленные пункты: исправное не повторяется.
  await expect(page.getByTestId('prompt-quality-sensory-anchors')).toContainText(
    'сцены схлопнутся в описание'
  );
  await expect(page.getByTestId('prompt-quality-static-system')).toHaveCount(0);

  // Deep-link: правило живёт в тексте писателя — туда и ведёт кнопка.
  await page.getByTestId('prompt-quality-open-sensory-anchors').click();
  await expect(page.getByRole('tab', { name: 'Помощники' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('agent-system-prompt')).toHaveValue('Ты писатель. Пиши выразительно.');
});
