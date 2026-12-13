import { expect, type Page } from '@playwright/test';
import { pickMenuItem } from '../helpers/radixMenu';
import type { BookFixture } from './book';

/**
 * Общие данные и шаги мастера «Импорт книги из файла».
 *
 * Вынесено из спеков, потому что путей у мастера два (книга целиком и шаг
 * «Анализ»), а предусловия у них одни: книга «до импорта», рукопись и три
 * клика до нужного шага. Копия хелперов разошлась бы при первой же правке
 * мастера.
 *
 * Прогон идёт по оффлайн-каналу («Без ИИ») или внешним чатом: ни то, ни другое
 * не требует ключа API и не ходит в сеть, поэтому проверяется весь путь
 * мастера, а не мок модели. Текст рукописи подаётся через `setInputFiles` — как
 * настоящий файл с диска.
 */

/** Книга, которая была до импорта: мастер открывается внутри рабочей зоны. */
export const IMPORT_BOOK: BookFixture = {
  id: 'book-import-seed',
  title: 'Рабочая книга',
  genre: 'Драма',
  synopsis: 'Книга, которая была до импорта.',
  chapters: [
    {
      id: 'bi-ch-1',
      number: 1,
      title: 'Первая',
      content: 'Первый абзац главы.\n\nВторой абзац главы.',
    },
  ],
};

/** Рукопись: два заголовка и достаточно текста, чтобы главы не слиплись. */
export const MANUSCRIPT = [
  'Глава 1. Возвращение',
  '',
  'Сегодня Мария вернулась в город, из которого уехала десять лет назад. Улицы стали уже, '
    + 'дома ниже, а река всё так же пахла тиной и дымом. Она остановилась у моста и долго '
    + 'смотрела на воду, будто ждала, что та заговорит первой.',
  '',
  '***',
  '',
  'Глава 2. Разговор',
  '',
  'Утром Мария пришла в контору и положила на стол старую папку. Хозяин поднял глаза, '
    + 'но ничего не сказал: он ждал этого дня дольше, чем готов был признать. За окном '
    + 'шумел рынок, и казалось, что весь город слушает их молчание.',
].join('\n');

/**
 * HTML-рукопись: названия глав живут в `<h1>`. Раньше заголовок и следующий за
 * ним текст разбирались как две разные секции, и мастер показывал «Глава 1 /
 * Глава 2» без авторских названий.
 */
export const HTML_BOOK = [
  '<html><head><title>Тихий роман</title></head><body>',
  '<h1>Глава первая</h1><p>Мария вернулась в город, из которого уехала десять лет назад.</p>',
  '<h1>Глава вторая</h1><p>Утром она пришла в контору и положила на стол старую папку.</p>',
  '</body></html>',
].join('');

/** Абзац длиннее порога склейки (200 знаков): такая глава не слипается. */
export const LONG_PARAGRAPH =
  'Сегодня Мария вернулась в город, из которого уехала десять лет назад. Улицы стали уже, '
  + 'дома ниже, а река всё так же пахла тиной и дымом. Она остановилась у моста и долго '
  + 'смотрела на воду, будто ждала, что та заговорит первой.';

/** Одна фраза рукописи: из неё собираются главы нужного объёма. */
const FILLER = 'Мария шла по улице и молчала, а город шумел вокруг неё своим привычным шумом. ';

/** Диалог мастера. */
export const importDialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Импорт книги из файла' });

/**
 * Рукопись из `count` глав, каждая длиннее бюджета набора (`fullWindowChars`,
 * 18 000 знаков). В полном режиме такая глава занимает отдельный набор — так
 * проверяется прокрутка списка на шаге «Анализ» без опоры на усечение.
 */
export function bulkyManuscript(count: number): string {
  const body = FILLER.repeat(Math.ceil(19_000 / FILLER.length));
  return Array.from({ length: count }, (_entry, index) =>
    [`Глава ${index + 1}`, '', body].join('\n')
  ).join('\n\n');
}

/**
 * Открывает мастер из меню книги и настроек.
 *
 * Два решения, и оба — про честное ожидание, а не про «подождём подольше»:
 *
 *  1. Пункт меню берётся по `data-testid` через общий хелпер Radix
 *     (`pickMenuItem`): клик по доступному имени ловил гонку закрывающегося
 *     слоя, и меню могло закрыться, не открыв мастер, — тест падал на «диалога
 *     нет» без единой подсказки, что клик не сработал.
 *  2. Мастер — ленивый чанк (`BookImportHost` → `lazy`), поэтому первый вход в
 *     холодном прогоне платит за его сборку dev-сервером. Ждём 15 с: интерфейс
 *     исправен, это цена первой загрузки (в `E2E_SERVE=preview` её нет).
 */
export async function openImport(page: Page): Promise<void> {
  await pickMenuItem(page, 'header-profile-menu', 'header-book-import');
  await expect(importDialog(page)).toBeVisible({ timeout: 15_000 });
}

/** Загружает рукопись и переходит к шагу «Главы». */
export async function parseFile(
  page: Page,
  name: string,
  mimeType: string,
  text: string
): Promise<void> {
  await importDialog(page)
    .getByTestId('book-import-file-input')
    .setInputFiles({ name, mimeType, buffer: Buffer.from(text, 'utf-8') });
  await importDialog(page).getByTestId('book-import-rights').click();
  await importDialog(page).getByTestId('book-import-parse').click();
  await expect(importDialog(page).getByTestId('book-import-chapter-count')).toBeVisible();
}

/**
 * Вставка ответа в поле шага «Анализ». Событие собирается вручную: в headless-браузере
 * нет реального буфера обмена, а проверяется именно реакция шага на вставку
 * (`onPaste` разбирает ответ сразу, без нажатия кнопки).
 */
export async function pasteAnswer(page: Page, raw: string): Promise<void> {
  await importDialog(page)
    .getByTestId('book-import-external-response')
    .evaluate((element, text) => {
      const transfer = new DataTransfer();
      transfer.setData('text/plain', text);
      element.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: transfer,
          bubbles: true,
          cancelable: true,
        })
      );
    }, raw);
}

/** Доходит до шага «Анализ» внешним каналом: без ключа API и без сети. */
export async function reachExternalAnalysis(
  page: Page,
  name: string,
  text: string,
  mode: 'fast' | 'full' = 'fast'
): Promise<void> {
  await parseFile(page, name, 'text/plain', text);
  if (mode === 'full') await importDialog(page).getByTestId('book-import-mode-full').click();
  await importDialog(page).getByTestId('book-import-channel-external').click();
  await importDialog(page).getByTestId('book-import-to-style').click();
  await expect(importDialog(page).getByTestId('book-import-style')).toBeVisible();
  await importDialog(page).getByTestId('book-import-start').click();
  await expect(importDialog(page).getByTestId('book-import-answer-panel')).toBeVisible();
}
