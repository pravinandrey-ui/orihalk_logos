import { test, expect } from './fixtures/app';
import { type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import {
  gotoApp,
  readRecordValue,
  registerStorageCleanup,
  seedBook,
  type BookFixture,
} from './fixtures/book';

/**
 * «Детали → Библиотека → Манеры».
 *
 * Вкладка показывает **два вида записей в одном списке**: встроенные жанровые
 * пресеты (15, только чтение) и свои из оверлея. Встроенное неизменяемо, поэтому у
 * жанровых записей есть ровно два действия — «Применить к книге» (тот же путь
 * записи, что у селектора стиля: `applyPresetToBookStyle` → `updateBookStyle`) и
 * «Создать копию» (в свои, через `useLibraryStore.addPreset`); оба стоят в строке,
 * а операторы, образец и антипаттерны читаются в панели.
 *
 * Массовые операции — только про свои и только в режиме выбора: у жанровых
 * чекбокса нет, «Выбрать все свои» считает свои строки.
 */

/** Встроенный пресет, который применяем и копируем: первый в каталоге. */
const GENRE = {
  id: 'genre-dark-fantasy',
  name: 'Тёмное фэнтези: тяжёлая кровь',
};

/** Своих пресетов у чистой установки нет — по одному на жанровый набор (18). */
const GENRE_COUNT = 18;

/** Свой пресет сеем в оверлей Библиотеки: каталог и шаблоны — один стор. */
const PRESET = {
  id: 'preset_suhoj_nuar',
  name: 'Сухой нуар',
  genre: 'Детектив',
  style: {
    syntax: 'Короткие рубленые фразы без вводных',
    lexicon: 'Городская лексика, минимум эпитетов',
    metaphor: 'Скупые сравнения на один образ',
    pov: 'Первое лицо, настоящее время',
    tonality: 'Холодная отстранённость',
    tempo: 'быстрый',
    quoteSource: 'paraphrase',
    antiPatterns: ['пафос', 'цветистые метафоры'],
  },
};

const OVERLAY_WITH_PRESET = {
  customGenres: [],
  hiddenGenres: [],
  popularGenres: null,
  stylePresets: [PRESET],
  genreDetails: {},
};

/** Книга, к которой применяем пресет: стиля у неё ещё нет. */
const BOOK: BookFixture = {
  id: 'presets-e2e-book',
  title: 'Книга пресетов',
  genre: 'Тёмное фэнтези',
  synopsis: 'Книга для проверки жанровых пресетов в Библиотеке.',
  chapters: [
    {
      id: 'presets-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Снег лежал на плече, как чужая рука.',
    },
  ],
};

async function openLibraryPresets(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoApp(page);
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-advanced').click();
  await page.getByRole('tab', { name: 'Библиотека' }).click();
  await page.getByRole('button', { name: /^Манеры/ }).click();
  await expect(page.getByRole('tab', { name: 'Библиотека' })).toHaveAttribute('aria-selected', 'true');
}

async function seedPreset(page: Page): Promise<void> {
  registerStorageCleanup({ localKeys: [STORAGE_KEYS.library] });
  await page.addInitScript(
    ([key, raw]) => {
      window.localStorage.setItem(key as string, raw as string);
    },
    [
      STORAGE_KEYS.library,
      JSON.stringify({ state: { overlay: OVERLAY_WITH_PRESET }, version: 3 }),
    ] as [string, string]
  );
}

test('вкладка не пустая: жанровые записи на каждый набор и сортировка «Сначала жанровые»', async ({
  page,
}) => {
  await openLibraryPresets(page);

  // Вид по умолчанию — встроенные жанровые: вкладка не может открыться пустой.
  await expect(page.getByTestId('library-presets-sort')).toContainText('Сначала жанровые', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('library-presets-summary')).toContainText(
    `Показано ${GENRE_COUNT} из ${GENRE_COUNT}`
  );
  await expect(page.getByTestId('library-tab-count-presets')).toHaveText(String(GENRE_COUNT));

  const row = page.getByTestId(`library-presets-row-${GENRE.id}`);
  await expect(row).toBeVisible();
  await expect(row).toContainText(GENRE.name);
  // Пометки источника в строке нет: состояние несут «Свой» и панель.
  await expect(row).not.toContainText('встроенный');
  // Строка несёт только опознание записи: действий в ней нет.
  await expect(page.getByTestId(`library-presets-apply-${GENRE.id}`)).toHaveCount(0);
  await expect(page.getByTestId(`library-presets-copy-${GENRE.id}`)).toHaveCount(0);

  // Панель показывает операторы, образец, антипаттерны и действия записи.
  await row.click();
  const detail = page.getByTestId('library-presets-detail');
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('Избегать');
  await expect(detail.getByTestId(`library-presets-apply-${GENRE.id}`)).toBeVisible();
  await expect(detail.getByTestId(`library-presets-copy-${GENRE.id}`)).toBeVisible();

  // Встроенное неизменяемо: у жанровой записи нет ни чекбокса, ни правки, ни удаления.
  await expect(page.getByTestId(`library-presets-select-${GENRE.id}`)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Изменить пресет' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Удалить пресет' })).toHaveCount(0);

  // Своих пока нет — пустое состояние говорит именно это, а не «пресетов нет».
  await expect(page.getByTestId('library-presets-no-custom')).toBeVisible();
});

test('«Применить к книге» пишет стиль книги через updateBookStyle', async ({ page }) => {
  await seedBook(page, BOOK);
  await openLibraryPresets(page);

  // Действия живут в панели описания: фокус строки открывает панель.
  await page.getByTestId(`library-presets-row-${GENRE.id}`).click();
  const apply = page
    .getByTestId('library-presets-detail')
    .getByTestId(`library-presets-apply-${GENRE.id}`);
  // Подпись и подсказка — из реестра действий, поэтому читаются и у иконки строки панели.
  await expect(apply).toHaveAttribute('aria-label', 'Применить к книге');
  await apply.click();

  // Комбинации у книги не было — подтверждение не спрашивается, но путь записи
  // один: `updateBookStyle` с пресетом как единственным «автором» веса 100.
  await expect
    .poll(() => readRecordValue(page, 'books', BOOK.id), { timeout: 10_000 })
    .toContain(GENRE.name);
  await expect(
    page.locator('[data-sonner-toast]').filter({ hasText: `Пресет «${GENRE.name}» применён` })
  ).toBeVisible();
});

test('«Создать копию» добавляет запись в свои пресеты', async ({ page }) => {
  await openLibraryPresets(page);

  await page.getByTestId(`library-presets-row-${GENRE.id}`).click();
  await page
    .getByTestId('library-presets-detail')
    .getByTestId(`library-presets-copy-${GENRE.id}`)
    .click();

  // Копия сразу видна в списке: встроенный набор не меняется, правки живут в оверлее.
  await expect(
    page.locator('[data-sonner-toast]').filter({ hasText: 'Копия пресета создана' })
  ).toBeVisible();
  await expect(page.getByTestId('library-presets-summary')).toContainText(
    `Показано ${GENRE_COUNT + 1} из ${GENRE_COUNT + 1}`
  );
  await expect(page.getByTestId('library-tab-count-presets')).toHaveText(String(GENRE_COUNT + 1));
  await expect(page.getByTestId('library-presets-no-custom')).toHaveCount(0);
  await expect(page.getByText(`${GENRE.name} (копия)`)).toBeVisible();
});

test('свой пресет считается вместе с жанровыми и открывается на правку', async ({ page }) => {
  await seedPreset(page);
  await openLibraryPresets(page);

  // Счётчик и сводка — каталог + оверлей, а не «сколько стилей в мире».
  await expect(page.getByTestId('library-tab-count-presets')).toHaveText(
    String(GENRE_COUNT + 1),
    { timeout: 30_000 }
  );
  await expect(page.getByTestId('library-presets-summary')).toContainText(
    `Показано ${GENRE_COUNT + 1} из ${GENRE_COUNT + 1}`
  );

  const row = page.getByTestId(`library-presets-row-${PRESET.id}`);
  await expect(row).toBeVisible();
  await expect(row).toContainText('Свой');

  // Антипаттерны своего пресета читаются в панели: в строке только тон и темп.
  await row.click();
  const detail = page.getByTestId('library-presets-detail');
  await expect(detail).toContainText('пафос');
  await expect(detail).toContainText('цветистые метафоры');

  // Чекбокс своего пресета существует только в режиме выбора.
  await expect(page.getByTestId(`library-presets-select-${PRESET.id}`)).toHaveCount(0);
  await page.getByTestId('library-presets-select-mode').click();
  await expect(page.getByTestId(`library-presets-select-${PRESET.id}`)).toBeVisible();

  // «Выбрать все свои» берёт только свои записи: жанровый каталог не выбирается.
  await page.getByTestId('library-presets-select-all').click();
  await expect(page.getByTestId('library-presets-selected-count')).toHaveText('выбрано: 1');

  await page.getByRole('button', { name: 'Изменить пресет' }).click();
  await expect(page.getByRole('heading', { name: `Пресет «${PRESET.name}»` })).toBeVisible();
  await expect(page.getByTestId('style-preset-name')).toHaveValue(PRESET.name);
});
