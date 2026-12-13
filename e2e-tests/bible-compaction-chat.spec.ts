import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Сжатие Библии во внешнем чате.
 *
 * Раньше «Сжать описания (ИИ)» требовало ключ и молча шло в API — даже когда
 * автор выбрал внешний канал. Теперь кнопка доступна без ключа, а операция
 * ведёт по сущностям пошагово: «Применить и следующая» / «Пропустить».
 */

// Сводка длиннее `DESCRIPTION_SUMMARY_LIMIT` (300) — иначе сущность не попадает
// в цели сжатия и кнопка честно остаётся выключенной.
const LONG_DESCRIPTION =
  'Эрвин Кросс — навигатор в отставке, тридцать лет водил суда через Соляной порт, ' +
  'пережил два шторма и потерю команды, после чего оставил службу и поселился у маяка. ' +
  'Он знает каждую отмель на подходе к порту и не доверяет картам, нарисованным после войны. ' +
  'В порту его уважают, но в дом не приглашают: считают, что он привёз с последнего рейса не только груз. ' +
  'Сам Кросс об этом молчит и каждый вечер зажигает маяк, даже когда на рейде пусто.';

const BOOK: BookFixture = {
  id: 'bible-compaction-chat-book',
  title: 'Порт без команды',
  genre: 'Мистика',
  synopsis: 'Книга для проверки сжатия Библии во внешнем чате.',
  generationChannel: 'external',
  chapters: [
    {
      id: 'bible-compaction-chat-ch-1',
      number: 1,
      title: 'Прибытие',
      plan: 'Корабль приходит пустым.',
      content: 'Корабль пришёл пустым, и порт замолчал.',
    },
  ],
  entities: {
    characters: [
      {
        id: 'bible-compaction-char-1',
        name: 'Эрвин Кросс',
        description: LONG_DESCRIPTION,
        status: 'active',
      },
    ],
  },
};

test('сжатие описаний при внешнем канале доступно без ключа и идёт шагами по чату', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  const open = page.getByTestId('bible-compaction-open');
  await expect(open).toBeEnabled();
  await open.click();

  const dialog = page.getByRole('dialog', { name: 'Сжать описания (ИИ)' });
  await expect(dialog).toBeVisible();

  // Канал берётся из настройки книги (`external`) — сегмент это показывает,
  // а главное действие называется «в чате», не «Сжать».
  await expect(dialog.getByTestId('bible-compaction-channel')).toBeVisible();
  const startChat = dialog.getByRole('button', { name: /Начать в чате/ });
  await expect(startChat).toBeVisible();
  await startChat.click();

  const chat = page.getByTestId('bible-compaction-chat');
  await expect(chat).toBeVisible();
  // Прогресс прохода: одна сущность, шаг первый.
  await expect(chat.getByTestId('external-prompt-notice')).toContainText('Сущность 1 из 1');
  // «Пропустить» — единственный способ пройти дальше, не применяя ответ.
  await expect(chat.getByRole('button', { name: 'Пропустить' })).toBeVisible();
  await expect(chat.getByRole('button', { name: 'Применить и закончить' })).toBeVisible();

  await chat.getByRole('button', { name: 'Пропустить' }).click();

  // Проход закончился: данных не тронули, чат закрылся.
  await expect(page.getByTestId('bible-compaction-chat')).toHaveCount(0);
});
