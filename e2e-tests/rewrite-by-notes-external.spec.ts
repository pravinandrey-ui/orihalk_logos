import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { openContextSection } from './fixtures/contextPanel';

/**
 * «Переписать по замечаниям» уважает канал этапа ревизии.
 *
 * Раньше кнопка шла мимо пайплайна и всегда вызывала `runReviser`, даже когда
 * этап «Ревизия» настроен на внешний чат: автор платил ключом за то, что мог
 * сделать бесплатно. Теперь канал решает этап (`resolveAgentChannel`), а при
 * «Внешнем чате» открывается тот же диалог этапа с уже собранным промптом —
 * паспорт правок из меток главы и заметки автора к стилю.
 */

const CONTENT =
  'Тьма сгущалась над лесом, и фонарь погас. Виктор шагнул в темноту и услышал вой.';

const BOOK: BookFixture = {
  id: 'rewrite-external-book',
  title: 'Ревизия в чате',
  genre: 'Мистика',
  synopsis: 'Этап «Ревизия» выполняется во внешнем чате.',
  pipeline: {
    id: 'rewrite-external-pipeline',
    name: 'Ревизия в чате',
    stages: [
      {
        id: 'plan',
        agentId: 'outliner',
        kind: 'plan',
        label: 'План',
        icon: 'plan',
        enabled: true,
        mode: 'api',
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
      {
        id: 'revision',
        agentId: 'reviser',
        kind: 'revision',
        label: 'Ревизия',
        icon: 'wand',
        enabled: true,
        mode: 'external',
        externalChatId: 'kimi',
      },
    ],
  },
  chapters: [
    {
      id: 'rewrite-ch-1',
      number: 1,
      title: 'Ночь',
      plan: 'Герой идёт в лес и слышит вой.',
      content: CONTENT,
      // Метка автора — из неё собирается «паспорт правок» чат-ревизии.
      styleFeedback: {
        marks: [
          {
            id: 'rewrite-mark-1',
            verdict: 'bad',
            quote: 'фонарь погас',
            note: 'Штамп финала',
            createdAt: Date.now(),
          },
        ],
        notes: [],
      },
    },
  ],
};

test('«Переписать по замечаниям» при внешнем этапе открывает чат и не тратит API', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);

  // Считаем только POST к провайдеру/прокси: это и есть расход ключа.
  const apiCalls: string[] = [];
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    const url = request.url();
    if (/api\.deepseek\.com|api\.openai\.com|openrouter\.ai|\/api\/proxy|\/api\/chat/i.test(url)) {
      apiCalls.push(url);
    }
  });

  await gotoApp(page);

  // Раздел «Замечания и правки» открывается значком справа — проверяем, что
  // метка на месте (без неё кнопка ревизии выключена).
  await openContextSection(page, /Замечания и правки/);
  const section = page.getByTestId('context-style-section');
  await expect(section).toBeVisible();
  await expect(section).toContainText('Штамп финала');

  // Кнопка живёт в том же блоке секции, но вне списка меток (`context-style-section`
  // — только карточки), поэтому ищем её на странице.
  await page.getByRole('button', { name: /Переписать по замечаниям/ }).click();

  // Открылся диалог внешнего этапа, а не запрос в API: в шапке — «Внешний чат»,
  // плашка объясняет, что ревизия бесплатная и ответ вставляется обратно.
  await expect(page.getByText(/Внешний чат:/).first()).toBeVisible();
  const notice = page.getByTestId('external-prompt-notice');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('внешнем чате');

  expect(apiCalls).toEqual([]);

  // Авторские цитаты приходят ревизору **один раз** — блоком, а не ещё и
  // пунктом паспорта правок: один факт, одно место.
  await page.getByRole('tab', { name: 'По частям' }).click();
  const prompt = page.getByTestId('external-prompt-sections');
  await prompt.getByRole('button', { name: /Задача и контекст/ }).click();
  await expect(prompt).toContainText('[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]');
  await expect(prompt).toContainText('фонарь погас');
  // Паспорт больше не печатает авторских пунктов: ни секции «Указания автора»,
  // ни дубля сводки «Так плохо: …».
  await expect(prompt).not.toContainText('[1] Указания автора главы');
  await expect(prompt).not.toContainText('Так плохо:');
});
