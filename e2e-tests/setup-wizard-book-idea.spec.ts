import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * «Придумать с ИИ» в мастере книги: канал внешнего чата → разбор ответа →
 * превью с исправлениями → заполнение мастера.
 *
 * Путь через внешний чат выбран намеренно: он не требует ключа провайдера и
 * проходит ровно те же шаги, что и API-канал — один промпт, один разбор, одна
 * нормализация. Поэтому тест проверяет поведение целиком, а не мок модели.
 */

const BOOK: BookFixture = {
  id: 'wizard-idea-book-1',
  title: 'Тихий порт',
  genre: 'Мистика',
  synopsis: 'Книга для проверки «Придумать с ИИ».',
  chapters: [
    {
      id: 'wizard-idea-ch-1',
      number: 1,
      title: 'Глава 1: Прилив',
      content: 'Море молчало всю ночь.',
    },
  ],
};

/** Ответ модели с намеренными расхождениями: рассказ на 25 глав и чужой тег. */
const MODEL_ANSWER = JSON.stringify({
  title: 'Архив тишины',
  kind: 'story',
  logline: 'Архивариус слышит книги и должен замолчать сам, чтобы спасти город.',
  synopsis:
    'В городе, где книги говорят, архивариус слышит каждый том. Он находит рукопись, которая ещё не написана, и понимает, что её автор — он сам.',
  genres: [],
  age: 'adult',
  tone: 'Сухой, точный, с долгими паузами',
  chapterCount: 25,
  chapterWordMin: 900,
  chapterWordMax: 500,
  contentWarnings: ['Насилие', 'Психологическое давление'],
  // Профиль стиля v5 приезжает тем же ответом: карточка превью и своя галочка.
  style: {
    genres: { primary: 'Мистика', market: [], techniques: [] },
    style: {
      syntax: 'Короткие фразы, много пауз.',
      lexicon: 'Сухая, без украшений.',
      metaphor: 'Редкая и точная.',
      tempo: 'медленный',
      pov: 'Третье лицо, ограниченное.',
      tonality: 'Тревожная тишина.',
      sampleQuote: 'Пример фраз в этой манере, пересказ своими словами.',
      quoteSource: 'paraphrase',
      antiPatterns: ['пафос', 'штампы', 'длинные отступления'],
    },
    notable_works: [],
  },
});

/** Открывает мастер настройки новой книги из раздела «Книги». */
async function openWizard(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Книги', exact: true }).click();
  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await page.getByTestId('create-book-mode-wizard').click();
  await page.getByTestId('create-book-open-wizard').click();
  await expect(page.getByTestId('wizard-title-input')).toBeVisible();
}

test('«Придумать с ИИ»: разбор ответа чата заполняет мастер', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);

  // Кнопка живёт в шапке мастера и доступна на любом шаге.
  await page.getByTestId('wizard-book-idea-open').click();
  await expect(page.getByRole('heading', { name: 'Придумать с ИИ' })).toBeVisible();

  // Внешний чат: тот же промпт, но ответ вставляется вручную. Промпт — транспорт:
  // тело свёрнуто, поэтому сначала раскрываем блок, затем читаем текст.
  await page.getByTestId('book-idea-channel-external').click();
  await page
    .getByTestId('book-idea-prompt-block')
    .getByRole('button', { name: /Промпт для чата/ })
    .click();
  const prompt = page.getByTestId('book-idea-prompt');
  await expect(prompt).toContainText(/ЗАПРОС АВТОРА/);

  // Границы объёма приходят заданием, по строке на тип: числа не живут в
  // системном промпте, поэтому ломается этот блок — ломается и ориентир.
  await expect(prompt).toContainText(/\[ГРАНИЦЫ ОБЪЁМА\]/);
  await expect(prompt).toContainText(/\nКнига: \d+–\d+ глав, ориентир главы — \d+–\d+ слов\./);
  await expect(prompt).toContainText(/\nСборник: \d+–\d+ глав/);

  // Ссылка на сервис и справочник чатов живут внизу диалога, как у внешнего этапа.
  await expect(page.getByTestId('book-idea-open-chat')).toHaveAttribute('href', /^https:\/\//);
  await expect(page.getByTestId('external-chat-card').first()).toBeVisible();

  // Разбор запускается сам: набора достаточно, кнопку жать не нужно. Строка
  // состояния говорит, сколько полей распознано, — это же и есть подтверждение,
  // что ответ понят без второго действия.
  await page.getByTestId('book-idea-response').fill(MODEL_ANSWER);
  await expect(page.getByTestId('book-idea-parse-status')).toContainText(/Распознано \d+ из \d+/);

  // Превью: идея видна, а расхождения показаны чипами, а не подменены молча.
  const preview = page.getByTestId('book-idea-preview');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('Архив тишины');
  await expect(preview).toContainText('Рассказ');
  await expect(
    page.getByTestId('book-idea-fix').filter({ hasText: 'Глав: 25 → 3 (рассказ)' })
  ).toBeVisible();

  // Стиль из того же ответа: карточка с операторами v5 и своей галочкой.
  const styleCard = page.getByTestId('book-idea-style');
  await expect(styleCard).toBeVisible();
  await expect(styleCard).toContainText('Архив тишины');
  await expect(styleCard).toContainText('медленный');
  await expect(page.getByTestId('book-idea-group-style')).toBeChecked();

  await page.getByTestId('book-idea-apply').click();

  // Мастер вернулся на первый шаг и заполнен идеей.
  await expect(page.getByRole('button', { name: /Шаг 1 из 1/ })).toBeVisible();
  await expect(page.getByTestId('wizard-title-input')).toHaveValue('Архив тишины');
  const kindGroup = page.getByRole('radiogroup', { name: 'Тип произведения' });
  await expect(kindGroup.getByRole('radio', { name: 'Рассказ' })).toHaveAttribute(
    'aria-checked',
    'true'
  );

  // Объём тоже приехал: в полном режиме рассказ сжат до трёх глав.
  await page.getByTestId('wizard-mode-ai').click();
  await page.getByRole('button', { name: 'Далее' }).click();
  await expect(page.getByTestId('wizard-chapter-count')).toHaveValue('3');
});
