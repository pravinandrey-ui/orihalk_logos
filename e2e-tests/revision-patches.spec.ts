import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook } from './fixtures/book';
import { makeBook, makeChapter, makePipeline, makeStage } from '../src/test/factories';

/**
 * Ревизия возвращает патчи, а не текст главы.
 *
 * Контракт ответа ревизора — `{ "replacements": [{ "find", "replace" }] }`, где
 * `find` — дословная цитата из исходника. Применяет их `utils/patchApplier.ts`
 * локально: соседние абзацы не дрейфуют, а глава не переписывается целиком ради
 * одной фразы.
 *
 * Второй случай — целостность: если якорь не найден, не применяется НИЧЕГО
 * (никаких «полуприменённых» правок), диалог остаётся открытым и объясняет
 * причину. Третий — ответ не по контракту патчей: он не подменяет текст главы, а
 * показывается предложением (`utils/revisionAccept.ts`). Внешний чат тут удобен
 * как канал: весь путь проверяется без ключа API.
 */

const ORIGINAL =
  'Тьма сгущалась над лесом, и фонарь погас. Виктор шагнул в темноту и услышал вой.';

const BOOK = makeBook({
  id: 'revision-patches-book',
  title: 'Правка патчами',
  genre: 'Мистика',
  synopsis: 'Ревизия выполняется во внешнем чате и возвращает патчи.',
  pipeline: makePipeline({
    id: 'revision-patches-pipeline',
    name: 'Правка патчами',
    stages: [
      makeStage({
        id: 'plan',
        agentId: 'outliner',
        kind: 'plan',
        label: 'План',
        icon: 'plan',
        mode: 'api',
      }),
      makeStage({ id: 'text', agentId: 'writer', kind: 'prose', label: 'Текст', mode: 'api' }),
      makeStage({
        id: 'revision',
        agentId: 'reviser',
        // Вид этапа решает, как применяется ответ: у `revision` он идёт через
        // патчи, у `prose` — как новый текст главы.
        kind: 'revision',
        label: 'Ревизия',
        icon: 'wand',
        mode: 'external',
        externalChatId: 'kimi',
      }),
    ],
  }),
  chapters: [
    makeChapter({
      id: 'revision-patches-ch-1',
      number: 1,
      title: 'Ночь',
      plan: 'Герой идёт в лес и слышит вой.',
      content: ORIGINAL,
    }),
  ],
});

/** Текст главы в любом режиме редактора: поле разметки или DOM «как в книге». */
async function readChapterText(page: Page): Promise<string> {
  return page.getByTestId('chapter-text-frame').evaluate(el => {
    const area = el.querySelector('textarea') as HTMLTextAreaElement | null;
    return area ? area.value : el.textContent || '';
  });
}

async function openRevisionChat(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  // Внешний чат — канал сессии, а не пункт меню: один вход у одного действия.
  await page.getByTestId('stage-channel-external').click();
  await page.getByTestId('action-bar-primary').click();
  await expect(page.getByPlaceholder('Вставьте сюда ответ из чата…')).toBeVisible();
}

test('патчи ревизии применяются к главе точечно', async ({ page }) => {
  await openRevisionChat(page);

  await page
    .getByPlaceholder('Вставьте сюда ответ из чата…')
    .fill(
      JSON.stringify({
        replacements: [
          {
            find: 'фонарь погас. Виктор шагнул',
            replace: 'фонарь захлебнулся и умер. Виктор шагнул',
            reason: 'штамп вместо образа',
          },
        ],
      })
    );
  await page.getByRole('button', { name: 'Применить', exact: true }).click();

  await expect.poll(() => readChapterText(page)).toContain('фонарь захлебнулся и умер');
  const text = await readChapterText(page);
  // Остальное — дословно как было: патч правит только свою цитату.
  expect(text).toContain('Тьма сгущалась над лесом');
  expect(text).toContain('и услышал вой.');
});

test('сырой ответ не становится главой: он предложен как текст', async ({ page }) => {
  await openRevisionChat(page);

  // Не JSON с патчами, а «вот глава целиком»: такой ответ не пишется молча —
  // автор видит предложение текста и решает сам.
  await page
    .getByPlaceholder('Вставьте сюда ответ из чата…')
    .fill('Вот исправленная глава целиком: тьма отступила, и вой стих.');
  await page.getByRole('button', { name: 'Применить', exact: true }).click();

  await expect(page.getByText(/Предложение текста от/)).toBeVisible();
  expect(await readChapterText(page)).toBe(ORIGINAL);
});

test('ненайденный якорь не меняет главу и объясняет причину', async ({ page }) => {
  await openRevisionChat(page);

  await page
    .getByPlaceholder('Вставьте сюда ответ из чата…')
    .fill(
      JSON.stringify({
        replacements: [
          { find: 'Такой фразы в этом тексте нет совсем.', replace: 'Что-то другое.' },
        ],
      })
    );
  await page.getByRole('button', { name: 'Применить', exact: true }).click();

  await expect(page.getByText(/Правка не применилась/)).toBeVisible();
  expect(await readChapterText(page)).toBe(ORIGINAL);
});
