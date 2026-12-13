import { describe, it, expect } from 'vitest';
import { META_AGENT_CONFIGS } from '../prompts/meta';
import { META_AGENT_IDS } from '../../types/agent';
import {
  buildBookIdeaExternalPrompt,
  buildBookIdeaUserPrompt,
  parseBookIdeaText,
} from '../runner';
import { AUDIENCE_AGE_OPTIONS, CONTENT_WARNING_TAGS } from '../../data/audienceOptions';
import { CANONICAL_GENRES } from '../../data/genreAliases';
import {
  CHAPTER_WORD_MAX,
  CHAPTER_WORD_MIN,
  MIN_BOOK_CHAPTERS_FOR_STRUCTURE,
  STORY_CHAPTER_COUNT_MAX,
} from '../../utils/chapterVolume';
import { workTypeProfile } from '../../data/workTypes';
import {
  COLLECTION_CHAPTERS_PER_STORY_MAX,
  COLLECTION_CHAPTERS_PER_STORY_MIN,
  COLLECTION_STORY_MAX,
  COLLECTION_STORY_MIN,
} from '../../utils/collectionLimits';
import { makeBook } from '../../test/factories';

/**
 * Мета-агент «Идея книги»: промпт, паритет каналов и разбор ответа.
 *
 * Согласованность идеи держится на двух опорах — текст промпта (списки и
 * требования) и нормализация ответа. Здесь проверяется первая опора и то, что
 * API и внешний чат собирают **один и тот же** user-промпт: разойтись в
 * требованиях каналы не могут по построению.
 */
const INPUT = {
  request: 'мрачное городское фэнтези про архивариуса, который слышит книги',
  current: { title: 'Тихий Архив', genres: [CANONICAL_GENRES[0]], kind: 'book' as const },
  knownGenres: [...CANONICAL_GENRES.slice(0, 12)],
};

describe('bookIdeaInventor: конфиг и промпт', () => {
  const config = META_AGENT_CONFIGS.bookIdeaInventor;

  it('зарегистрирован как служебный агент с JSON-ответом', () => {
    expect(META_AGENT_IDS).toContain('bookIdeaInventor');
    expect(config).toBeDefined();
    expect(config.meta).toBe(true);
    expect(config.responseFormat).toBe('json');
  });

  it('несёт блоки согласованности и формата вывода', () => {
    expect(config.systemPrompt).toContain('[СОГЛАСОВАННОСТЬ]');
    expect(config.systemPrompt).toContain('[ФОРМАТ ВЫВОДА]');
    expect(config.systemPrompt).toContain('chapterWordMax');
    expect(config.systemPrompt.indexOf('[ОБЪЁМ]')).toBeGreaterThan(
      config.systemPrompt.indexOf('[ФОРМАТ ВЫВОДА]')
    );
  });

  /**
   * Базовый промпт обслуживает только книгу и рассказ: тип «сборник» живёт в
   * наборе `collection` (`sets/collection/bookIdeaInventor.ts`), иначе две копии
   * правил разъезжались бы, а сборник терял бы счёт рассказов.
   */
  it('не знает сборника: он в наборе `collection`', () => {
    expect(config.systemPrompt).toContain('kind="book"');
    expect(config.systemPrompt).toContain('kind="story"');
    expect(config.systemPrompt).not.toContain('kind="collection"');
    expect(config.systemPrompt).not.toContain('(книги, рассказа или сборника)');
  });

  /**
   * Пожелание не валидируется: «чапвар» — не пустая строка, поэтому правило
   * «если пуст» не срабатывало и модель пыталась угадать скрытый смысл.
   */
  it('разрешает придумать идею при бессмысленном пожелании', () => {
    expect(config.systemPrompt).toContain('бессмысленное');
    expect(config.systemPrompt).toContain('не пытаясь угадать');
  });

  /**
   * «В пределах границ» читалось как «ближе к верхнему пределу»: правило 3
   * прямо разводит ориентир и предел, а сами числа печатает задание.
   */
  it('ставит ориентир выше предела и маркирует жестокость', () => {
    expect(config.systemPrompt).not.toContain('в пределах верхней границы');
    expect(config.systemPrompt).toContain('ориентир важнее предела');
    expect(config.systemPrompt).toContain('жестокость');
  });

  /**
   * Объёмы — факт задания, а не продуктовая константа промпта: числа приходят
   * из `chapterVolume`/профиля типа, иначе промпт и проверка ответа разъезжаются.
   */
  it('не несёт «книжных» числовых объёмов: их подставляет задание', () => {
    expect(config.systemPrompt).not.toMatch(/\d{2,5}\s*[–—-]\s*\d{2,5}\s*сл(?:ов|\.)/i);
  });

  /**
   * Стиль приезжает тем же ответом, что и идея: контракт `style` в промпте —
   * вторая половина этой правки (первая — строгая проверка в `normalizeBookIdea`).
   */
  it('требует профиль стиля v5 с теми же правилами, что в мастерской', () => {
    expect(config.systemPrompt).toContain('[СТИЛЬ]');
    expect(config.systemPrompt).toContain('antiPatterns');
    expect(config.systemPrompt).toContain('sampleQuote');
    expect(config.systemPrompt).toContain('«быстрый», «средний», «медленный», «переменный»');
    // Раздел стиля идёт до контракта ответа: сначала требования, потом JSON.
    expect(config.systemPrompt.indexOf('[СТИЛЬ]')).toBeLessThan(
      config.systemPrompt.indexOf('[ФОРМАТ ВЫВОДА]')
    );
    // В контракте ответа стиль — отдельный ключ, а не «дополнительное поле».
    expect(config.systemPrompt).toContain('"style"');
  });

  /**
   * Идея приезжает вместе с замыслом: автор получает готовую основу структуры
   * (конфликт, механизм, правила, цена, игра, арка, финал, повороты, крючки,
   * персонажи, локации), а не только логлайн. Без ключа `brief` в контракте
   * модель его не вернёт, и шаг «Запуск» снова остался бы без замысла.
   */
  it('приносит замысел из всех разделов в контракте ответа', () => {
    expect(config.systemPrompt).toContain('[ЗАМЫСЕЛ]');
    expect(config.systemPrompt).toContain('"brief"');
    for (const key of [
      'conflict',
      'mechanism',
      'rules',
      'cost',
      'game',
      'arc',
      'finale',
      'turningPoints',
      'hooks',
      'characters',
      'locations',
    ]) {
      expect(config.systemPrompt).toContain(`"${key}"`);
    }
    // Требования к замыслу стоят до контракта ответа: сначала правила, потом JSON.
    expect(config.systemPrompt.indexOf('[ЗАМЫСЕЛ]')).toBeLessThan(
      config.systemPrompt.indexOf('[ФОРМАТ ВЫВОДА]')
    );
  });
});

describe('buildBookIdeaUserPrompt: фактические списки', () => {
  const prompt = buildBookIdeaUserPrompt(INPUT);

  it('подставляет жанры, возрастные категории и теги предупреждений', () => {
    expect(prompt).toContain(INPUT.knownGenres[0]);
    expect(prompt).toContain(AUDIENCE_AGE_OPTIONS[0].label);
    expect(prompt).toContain(CONTENT_WARNING_TAGS[0]);
  });

  it('передаёт границы объёма числами из утилит, а не из промпта', () => {
    expect(prompt).toContain(String(CHAPTER_WORD_MIN));
    expect(prompt).toContain(String(STORY_CHAPTER_COUNT_MAX));
    expect(prompt).toContain(String(MIN_BOOK_CHAPTERS_FOR_STRUCTURE));
    expect(prompt).toContain(String(workTypeProfile('book').perKindLimits.maxChapters));
  });

  /**
   * Блок объёма читается однозначно: одна строка на тип («главы + ориентир
   * главы»), а не три строки с разными формулировками. Числа собираются из
   * профиля типа и `chapterVolume`, поэтому проверка повторяет тот же расчёт.
   *
   * У сборника к числу глав добавлен состав: рассказов и глав в рассказе —
   * иначе «1–48 глав» ничего не говорит о структуре книги.
   */
  it('печатает по строке объёма на каждый тип', () => {
    const expectedLine = (kind: 'book' | 'story' | 'collection', label: string) => {
      const profile = workTypeProfile(kind);
      const range = profile.defaults.chapterWordRange;
      const minChapters =
        kind === 'book'
          ? MIN_BOOK_CHAPTERS_FOR_STRUCTURE
          : kind === 'collection'
            ? COLLECTION_STORY_MIN * COLLECTION_CHAPTERS_PER_STORY_MIN
            : 1;
      const stories =
        kind === 'collection'
          ? ` (рассказов — от ${COLLECTION_STORY_MIN} до ${COLLECTION_STORY_MAX}, ` +
            `глав в рассказе — от ${COLLECTION_CHAPTERS_PER_STORY_MIN} до ${COLLECTION_CHAPTERS_PER_STORY_MAX})`
          : '';
      return (
        `${label}: ${minChapters}–${profile.perKindLimits.maxChapters} глав${stories}, ` +
        `ориентир главы — ${range.min}–${range.max} слов.`
      );
    };

    expect(prompt).toContain('[ГРАНИЦЫ ОБЪЁМА]');
    expect(prompt).toContain(expectedLine('book', 'Книга'));
    expect(prompt).toContain(expectedLine('story', 'Рассказ'));
    expect(prompt).toContain(expectedLine('collection', 'Сборник'));
    expect(prompt).toContain(
      `Жёсткие границы объёма главы в приложении: ${CHAPTER_WORD_MIN}–${CHAPTER_WORD_MAX} слов.`
    );
  });

  /**
   * Тип из мастера доезжает до задания словом: у сборника своя верхняя граница
   * числа глав (рассказы × главы в рассказе), и модель обязана её видеть.
   */
  it('называет тип и его границы — для сборника тоже', () => {
    const collection = buildBookIdeaUserPrompt({
      ...INPUT,
      current: { ...INPUT.current, kind: 'collection' },
    });

    expect(prompt).toContain('Тип: книга');
    expect(collection).toContain('Тип: сборник');
    expect(collection).toContain(
      String(workTypeProfile('collection').perKindLimits.maxChapters)
    );
  });

  it('передаёт уже выбранное как рамку, а не как черновик', () => {
    expect(prompt).toContain('Тихий Архив');
    expect(prompt).toContain('Не противоречь этим значениям');
  });

  it('называет профиль стиля по книге, а не отдельным именем', () => {
    expect(prompt).toContain('[ИМЯ СТИЛЯ]');
    expect(prompt).toContain('«Тихий Архив»');
  });
});

describe('каналы не расходятся', () => {
  it('внешний чат оборачивает тот же user-промпт, что и API', () => {
    const book = makeBook({ title: 'Тихий Архив' });
    const direct = buildBookIdeaUserPrompt(INPUT);
    const external = buildBookIdeaExternalPrompt(INPUT, book);

    expect(external.userPrompt).toBe(direct);
    expect(external.prompt).toContain(direct);
    expect(external.agentId).toBe('bookIdeaInventor');
  });
});

describe('parseBookIdeaText: разбор ответа модели', () => {
  it('битый JSON не бросает: пустое значение и предупреждение', () => {
    const parsed = parseBookIdeaText('извините, не могу');

    expect(parsed.value.title).toBe('');
    expect(parsed.warnings.length).toBeGreaterThan(0);
  });

  it('пустой ответ не бросает: пустое значение и предупреждение', () => {
    const parsed = parseBookIdeaText('   ');

    expect(parsed.value.genres).toEqual([]);
    expect(parsed.warnings[0]).toContain('пуст');
  });

  it('JSON в обёртке разбирается и нормализуется', () => {
    const parsed = parseBookIdeaText(
      '```json\n{"title":"Тихий Архив","kind":"story","chapterCount":25,"genres":["Космоопера"]}\n```',
      INPUT.knownGenres
    );

    expect(parsed.value.title).toBe('Тихий Архив');
    expect(parsed.value.chapterCount).toBe(STORY_CHAPTER_COUNT_MAX);
    expect(parsed.value.genres).toEqual([]);
    expect(parsed.fixes.length).toBeGreaterThan(0);
  });
});
