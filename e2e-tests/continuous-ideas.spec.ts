import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { openContextSection } from './fixtures/contextPanel';
import type { Pipeline } from '../src/types/pipeline';

/**
 * «Идеи в работу»: выбор идей главы N попадает в план главы N+1.
 *
 * Факт живёт в главе-источнике (`Chapter.ideasInWork`), поэтому проверяем два
 * видимых следствия: бейдж «в работе · глава N+1» в панели «Контекст» и блок
 * `[ИДЕИ В РАБОТУ (из главы N)]` в промпте планировщика. Блок в промпте — не
 * украшение: этап «План» перезаписывает план ответом модели, поэтому идеи,
 * дописанные в план, исчезли бы.
 */

const IDEAS_PIPELINE: Pipeline = {
  id: 'pipeline-ideas',
  name: 'План в чате',
  stages: [
    {
      id: 'plan',
      agentId: 'outliner',
      kind: 'plan',
      label: 'План',
      icon: 'plan',
      enabled: true,
      mode: 'external',
      externalChatId: 'deepseek',
    },
    {
      id: 'text',
      agentId: 'writer',
      kind: 'prose',
      label: 'Текст',
      icon: 'pen',
      enabled: true,
      mode: 'api',
    },
  ],
};

const IDEA = 'Осмотреть подвал маяка.';

const BOOK: BookFixture = {
  id: 'ideas-in-work-book',
  title: 'Соляной журнал',
  genre: 'Мистика',
  synopsis: 'Повесть о смотрителе, который перестал зажигать маяк.',
  pipeline: IDEAS_PIPELINE,
  chapters: [
    {
      id: 'ideas-ch-1',
      number: 1,
      title: 'Ночная смена',
      plan: 'Смотритель гаснет свет и уходит в подвал.',
      content: 'Маяк включился сам, хотя смотритель спал.',
      summary: 'Маяк включился без смотрителя.',
      continuationSuggestions: [IDEA, 'Найти дневник смотрителя.'],
      ideasInWork: [IDEA],
    },
    { id: 'ideas-ch-2', number: 2, title: 'Пустой причал', plan: '', content: '' },
  ],
};

test('идеи, взятые в работу, видны бейджем в панели «Контекст»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Активна первая глава: её идеи и их судьба живут в ней же. Значок раздела
  // несёт сводку в подсказке — бейдж «в работе» виден ещё до открытия.
  const ideasIcon = page.getByTestId('context-rail-ideas');
  await expect(ideasIcon).toHaveAttribute('title', /1 в работе/);

  // Сам бейдж живёт в содержимом раздела: открываем его значком.
  await openContextSection(page, /Идеи для продолжения/);
  const badge = page.getByTestId('idea-in-work-badge');
  await expect(badge).toHaveCount(1);
  await expect(badge).toHaveText('в работе · глава 2');
});

test('выбранные идеи попадают в промпт плана следующей главы', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Делаем активной пустую главу 2 — её текущий этап «План».
  const tree = page.getByTestId('chapter-tree');
  await tree.getByText('Пустой причал').click();

  // План этой главы выполняется во внешнем чате: главная кнопка сразу открывает
  // готовый промпт. Диалог выбора канала есть только у CTA прозы — здесь его нет.
  await page.getByTestId('action-bar-primary').click();

  // Промпт по умолчанию свёрнут; «По частям» — те же секции, и обе свёрнуты:
  // раскрываем задание и контекст, чтобы прочитать служебный блок.
  await page.getByRole('tab', { name: 'По частям' }).click();

  const prompt = page.getByTestId('external-prompt-sections');
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: /Задача и контекст/ }).click();
  await expect(prompt).toContainText('[ИДЕИ В РАБОТУ (из главы 1)]');
  await expect(prompt).toContainText(`1. ${IDEA}`);
  // Вторая идея в работу не бралась — в плане её нет.
  await expect(prompt).not.toContainText('Найти дневник смотрителя.');
});

test('своя идея автора добавляется, помечается и уходит в работу', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openContextSection(page, /Идеи для продолжения/);

  const own = 'Закопать журнал у причала.';
  await page.getByTestId('author-idea-input').fill(own);
  await page.getByTestId('author-idea-add').click();

  const row = page.getByTestId('author-idea-row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(own);
  await expect(page.getByTestId('author-idea-badge')).toBeVisible();

  // Своя идея участвует в том же переносе, что и подсказки модели.
  await page.getByRole('button', { name: /В работу → план главы 2/ }).click();

  // Перенос открыл план главы 2 — её «План» выполняется во внешнем чате, и в
  // промпте виден блок идей, куда попала авторская строка.
  await page.getByTestId('action-bar-primary').click();
  await page.getByRole('tab', { name: 'По частям' }).click();
  const prompt = page.getByTestId('external-prompt-sections');
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: /Задача и контекст/ }).click();
  await expect(prompt).toContainText('[ИДЕИ В РАБОТУ (из главы 1)]');
  await expect(prompt).toContainText(own);
});

test('своя идея — многострочная: Enter переносит строку, добавляет Cmd/Ctrl+Enter', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openContextSection(page, /Идеи для продолжения/);

  const input = page.getByTestId('author-idea-input');
  await expect(input).toHaveAttribute('rows', '3');
  await expect(input).toHaveAttribute('aria-label', 'Своя идея');
  const box = await input.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThan(60);

  const long = [
    'Осмотреть подвал маяка и найти дневник смотрителя.',
    'В дневнике — ответ на вопрос, кто гасил свет; добавить сцену на причале,',
    'чтобы читатель увидел следы верёвки и понял, что смотритель вернётся.',
  ].join('\n');
  await input.fill(long);
  // Длинные строки переносятся внутри поля, а не обрезаются по ширине.
  const metrics = await input.evaluate(el => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 2);
  expect(metrics.scrollHeight).toBeGreaterThanOrEqual(metrics.clientHeight);

  // Простой Enter остаётся переносом: строка ещё не добавлена.
  await input.press('Enter');
  await expect(input).toHaveValue(`${long}\n`);
  await expect(page.getByTestId('author-idea-row')).toHaveCount(0);

  await input.press('Control+Enter');
  const row = page.getByTestId('author-idea-row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('В дневнике — ответ на вопрос');
  await expect(row).toContainText('чтобы читатель увидел следы верёвки');
  await expect(input).toHaveValue('');

  // Пробелы не считаются идеей: ни кнопкой, ни горячей клавишей.
  await input.fill('   ');
  await expect(page.getByTestId('author-idea-add')).toBeDisabled();
  await input.press('Control+Enter');
  await expect(row).toHaveCount(1);

});

test('мостик не отмечает ориентиры, уже переданные в работу', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('chapter-tree').getByText('Пустой причал').click();
  await openContextSection(page, /План и ориентиры/);

  // Идея из `ideasInWork` главы 1 приезжает планировщику блоком [ИДЕИ В РАБОТУ],
  // поэтому «мостик» её не отмечает и говорит об этом бейджем.
  const carried = page.getByTestId('bridge-idea-row').filter({ hasText: IDEA });
  await expect(carried.getByTestId('bridge-idea-in-work-badge')).toBeVisible();
  await expect(carried.getByRole('checkbox')).not.toBeChecked();

  // Свободный ориентир отмечен по умолчанию: он в работу ещё не шёл.
  const free = page
    .getByTestId('bridge-idea-row')
    .filter({ hasText: 'Найти дневник смотрителя.' });
  await expect(free.getByRole('checkbox')).toBeChecked();
});

test('мастер запуска предлагает передать все идеи в работу', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();

  const row = page.getByTestId('generation-pass-all-ideas');
  await expect(row).toBeVisible();
  await expect(row).toContainText('Передавать все идеи в работу');

  const checkbox = row.getByRole('checkbox');
  await expect(checkbox).not.toBeChecked();
  await checkbox.click();
  await expect(checkbox).toBeChecked();
});

test('мастер запуска читается сверху вниз: поле с подсказкой, идеи, пауза', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();

  const input = page.getByLabel('Сколько глав сгенерировать');
  const hint = page.getByTestId('generation-chapters-hint');
  await expect(hint).toContainText('До финала осталось 1 глава');

  // Подсказка — в одной строке с полем, справа от него: не отдельный абзац под полем.
  // Замер повторяется: диалог приезжает с анимацией, и первый кадр может быть
  // ещё не финальной раскладкой (под нагрузкой 2 воркеров это ловилось).
  await expect
    .poll(async () => {
      const inputBox = await input.boundingBox();
      const hintBox = await hint.boundingBox();
      if (!inputBox || !hintBox) return false;
      return (
        hintBox.x > inputBox.x + inputBox.width - 1 &&
        Math.abs(hintBox.y - inputBox.y) < inputBox.height
      );
    })
    .toBe(true);

  // Пауза уехала под «Передавать все идеи в работу»: обе настройки — про то,
  // как прогон идёт по главам.
  await expect
    .poll(async () => {
      const ideasBox = await page.getByTestId('generation-pass-all-ideas').boundingBox();
      const pauseBox = await page.getByTestId('generation-pause-between').boundingBox();
      if (!ideasBox || !pauseBox) return false;
      return pauseBox.y > ideasBox.y + ideasBox.height - 1;
    })
    .toBe(true);
});
