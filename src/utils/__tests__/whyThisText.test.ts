import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter, TEST_NOW } from '../../test/factories';
import { buildWhyThisTextModel, buildWhyThisTextSummary } from '../whyThisText';
import type { Book } from '../../types/book';

const SENSORY_TEXT =
  'Кухня пахла остывшим чаем и тем специфическим, ни с чем не спутаемым запахом усталости ' +
  '— смесью линолеума, чужой пыли и надежды, что завтра будет лучше.';

function bookWithChapter(chapter: ReturnType<typeof makeChapter>, extra: Partial<Book> = {}): Book {
  return makeBook({
    chapters: [chapter],
    generationConfig: { steps: ['plan', 'text'], targetChapterCount: 4, pauseBetweenChapters: false },
    ...extra,
  });
}

describe('buildWhyThisTextModel', () => {
  it('без открытой главы показывает профиль книги, но не выдумывает главу', () => {
    const book = makeBook({ genre: 'Детектив' });
    const model = buildWhyThisTextModel(book, null);

    expect(model.chapter).toBeNull();
    expect(model.stages.length).toBeGreaterThan(0);
    expect(model.style.genres).toContain('Детектив');
    expect(model.style.budgets.abstractSensory).toBe('ban');
    expect(model.quality.words).toBe(0);
    expect(model.lastRun).toEqual([]);
  });

  it('собирает главу: объём, провенанс, модель этапа и замечания прозы', () => {
    const chapter = makeChapter({
      number: 2,
      title: 'Вторая смена',
      content: SENSORY_TEXT,
      scenePlan: {
        goal: 'Получить ключ',
        obstacle: 'Страж не пускает',
        turn: 'Ключ поддельный',
        decision: 'Идти к Дорну',
        cost: 'Теряет право входа',
      },
      run: {
        textUpdatedAt: TEST_NOW,
        wordRange: { min: 1_200, max: 1_800 },
        styleFingerprint: 'Мистика|',
        stages: [
          {
            agentId: 'writer',
            agentName: 'Писатель',
            kind: 'prose',
            channel: 'api',
            finishedAt: TEST_NOW,
            meta: {
              provider: 'openai',
              model: 'gpt-test',
              promptOverride: false,
              promptVersion: 52,
            },
          },
        ],
      },
    });
    const model = buildWhyThisTextModel(bookWithChapter(chapter), chapter.id);

    expect(model.chapter?.number).toBe(2);
    expect(model.chapter?.words).toBeGreaterThan(20);
    expect(model.chapter?.target).toEqual({ min: 1_200, max: 1_800 });
    expect(model.lastRun[0]).toMatchObject({
      agentName: 'Писатель',
      model: 'gpt-test',
      promptVersion: 52,
      channel: 'api',
    });
    expect(model.scenePlan?.goal).toBe('Получить ключ');
    expect(model.quality.issues.length).toBeGreaterThan(0);
    // Стилевой отпечаток прогона не совпал с текущим — это видно автору.
    expect(model.style.fingerprint.same).toBe(false);
  });

  it('показывает запреты главы из плана завершения', () => {
    const chapter = makeChapter({ number: 1, content: 'Текст первой главы.' });
    const book = bookWithChapter(chapter, {
      finaleConfig: {
        mode: 'closed',
        lastPlan: {
          mode: 'closed',
          completeness: 60,
          verdict: 'План есть',
          suggestions: [],
          threads: [],
          chapters: [
            {
              number: 4,
              title: 'Финал',
              plan: 'Закрыть тайну архива',
              closes: ['Тайна архива'],
              kind: 'existing',
            },
          ],
          chapterCountDelta: 0,
        },
      },
    });

    const model = buildWhyThisTextModel(book, chapter.id);
    expect(model.contract.mustNotResolve).toContain('Тайна архива');
    expect(model.contract.mayResolve).not.toContain('Тайна архива');
    expect(model.finale.target).toBe(4);
  });

  it('показывает нарушения канона и непринятые записи мира', () => {
    const chapter = makeChapter({
      content: 'Формула $x^2$ осталась на доске.',
      worldRejected: [
        {
          category: 'charactersToUpdate',
          name: 'Марта',
          reason: 'quote-not-found',
          record: { name: 'Марта' },
        },
      ],
    });

    const model = buildWhyThisTextModel(bookWithChapter(chapter), chapter.id);
    expect(model.canonIssues.some(issue => issue.kind === 'latex-math')).toBe(true);
    expect(model.rejectedWorld).toEqual([
      { name: 'Марта', reason: 'quote-not-found', category: 'charactersToUpdate' },
    ]);
  });
});

describe('buildWhyThisTextSummary', () => {
  it('пересказывает снимок так, чтобы его можно было отправить в чат', () => {
    const chapter = makeChapter({ number: 3, title: 'Третья', content: SENSORY_TEXT });
    const model = buildWhyThisTextModel(bookWithChapter(chapter), chapter.id);
    const text = buildWhyThisTextSummary(model);

    expect(text).toContain('Почему текст такой');
    expect(text).toContain('Глава 3. Третья');
    expect(text).toContain('Контракт главы');
    expect(text).toContain('Блоки промпта');
    expect(text).toContain('Последний прогон');
    expect(text).toContain('Проверки текста');
    expect(text).toContain('Мир: непринятых записей нет.');
  });
});
