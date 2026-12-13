import { describe, it, expect } from 'vitest';
import { GENRE_SET_IDS, PROMPT_SET_IDS } from '../../agents/prompts/sets/types';
import {
  GENRE_SET_GENRES,
  GENRE_SET_STAGE_CONTOUR,
  contourForPromptSet,
  genreCoveredBySet,
  genreSetStageHint,
  promptSetForGenres,
} from '../genreSets';
import { STEP_LABELS } from '../generationSteps';
import { CANONICAL_GENRES, canonicalizeGenres } from '../genreAliases';
import { GENRE_REFERENCE } from '../genreReference';
import { resolvePromptSetId, suggestedPromptSetId } from '../workTypes';

/**
 * Жанр → набор промптов.
 *
 * Здесь живут три правила, которые легко нарушить незаметно:
 *  1. каждый жанр набора существует каноном (иначе рекомендация не сработает);
 *  2. порядок приоритета решает спор «подходит два набора сразу»;
 *  3. жанр **не** переключает набор у существующей книги — только предлагается.
 */
describe('GENRE_SET_GENRES', () => {
  it('покрывает все восемнадцать наборов', () => {
    expect(Object.keys(GENRE_SET_GENRES).sort()).toEqual([...GENRE_SET_IDS].sort());
    for (const setId of GENRE_SET_IDS) {
      expect(GENRE_SET_GENRES[setId].length).toBeGreaterThan(0);
    }
  });

  it('ссылается только на канонические жанры справочника', () => {
    for (const [setId, genres] of Object.entries(GENRE_SET_GENRES)) {
      for (const genre of genres) {
        const canon = canonicalizeGenres([genre], { silent: true })[0];
        expect(canon, `${setId}: «${genre}» не канонизируется`).toBe(genre);
        expect(CANONICAL_GENRES, `${setId}: «${genre}» нет в канонах`).toContain(genre);
        expect(GENRE_REFERENCE[genre], `${setId}: у «${genre}» нет карточки`).toBeDefined();
      }
    }
  });

  it('не отдаёт один жанр двум наборам', () => {
    const seen = new Map<string, string>();
    for (const [setId, genres] of Object.entries(GENRE_SET_GENRES)) {
      for (const genre of genres) {
        expect(seen.get(genre), `«${genre}» в ${seen.get(genre)} и в ${setId}`).toBeUndefined();
        seen.set(genre, setId);
      }
    }
  });
});

describe('promptSetForGenres', () => {
  it('возвращает набор по канону жанра', () => {
    expect(promptSetForGenres(['Тёмное фэнтези'])).toBe('darkFantasy');
    expect(promptSetForGenres(['Хоррор'])).toBe('horror');
    expect(promptSetForGenres(['Сянься'])).toBe('easternFantasy');
  });

  it('понимает синонимы жанра', () => {
    expect(promptSetForGenres(['уся'])).toBe('easternFantasy');
    expect(promptSetForGenres(['гримдарк'])).toBe('darkFantasy');
  });

  it('научная фантастика достаётся твёрдой НФ, а не космоопере', () => {
    // Порядок приоритета задан порядком GENRE_SET_IDS: hardSciFi объявлен раньше.
    expect(promptSetForGenres(['Научная фантастика'])).toBe('hardSciFi');
    expect(promptSetForGenres(['Космоопера'])).toBe('spaceOpera');
  });

  it('берёт набор из первого подходящего жанра списка', () => {
    expect(promptSetForGenres(['Ситком в космосе', 'Киберпанк'])).toBe('cyberpunk');
  });

  it('без жанров не рекомендует ничего', () => {
    expect(promptSetForGenres([])).toBeUndefined();
    expect(promptSetForGenres(null)).toBeUndefined();
    expect(promptSetForGenres(['Ситком в космосе'])).toBeUndefined();
  });

  it('знает, покрыт ли жанр набором', () => {
    expect(genreCoveredBySet('Тёмное фэнтези')).toBe(true);
    expect(genreCoveredBySet('Ситком в космосе')).toBe(false);
  });

  it('контур прогона — ровно те этапы, которые добавляет кнопка', () => {
    // Подсказка и действие собираются из одного реестра: раньше строка обещала
    // «Непрерывность» и «Редактуру», которых в мастере нет вовсе.
    expect(genreSetStageHint('detective')).toBe(
      contourForPromptSet('detective')
        .map(step => STEP_LABELS[step])
        .join(' → ')
    );
    expect(genreSetStageHint('detective')).not.toContain('Непрерывность');
    expect(genreSetStageHint('detective')).not.toContain('Редактура');
  });
});

describe('GENRE_SET_STAGE_CONTOUR', () => {
  it('задан для каждого набора — и базового, и сборника, и всех жанровых', () => {
    expect(Object.keys(GENRE_SET_STAGE_CONTOUR).sort()).toEqual(
      [...PROMPT_SET_IDS].sort()
    );
    for (const setId of PROMPT_SET_IDS) {
      expect(contourForPromptSet(setId).length).toBeGreaterThan(0);
    }
  });

  it('«Мир» есть в каждом контуре и стоит последним', () => {
    for (const setId of PROMPT_SET_IDS) {
      const contour = contourForPromptSet(setId);
      expect(contour[contour.length - 1], `${setId}: «Мир» не последний`).toBe('world');
    }
  });

  it('подсказка совпадает с контуром **своего** набора', () => {
    for (const setId of GENRE_SET_IDS) {
      expect(genreSetStageHint(setId)).toBe(
        contourForPromptSet(setId)
          .map(step => STEP_LABELS[step])
          .join(' → ')
      );
    }
  });

  it('у разных наборов контур может отличаться — это данные, а не общий текст', () => {
    // Раньше подсказка была одной на все наборы: имя подставлялось, различие
    // обещалось, а в данных его не было.
    const contours = new Set(
      GENRE_SET_IDS.map(setId => contourForPromptSet(setId).join(','))
    );
    expect(contours.size).toBeGreaterThan(1);
    expect(contourForPromptSet('detective')).toContain('critique');
    expect(contourForPromptSet('horror')).not.toContain('critique');
  });
});

describe('resolvePromptSetId', () => {
  it('у сборника всегда свой набор', () => {
    expect(resolvePromptSetId({ kind: 'collection' })).toBe('collection');
    expect(resolvePromptSetId({ kind: 'collection', promptSetId: 'horror' })).toBe('collection');
  });

  it('запись в книге важнее жанра', () => {
    expect(resolvePromptSetId({ kind: 'book', promptSetId: 'detective', genre: 'Хоррор' })).toBe(
      'detective'
    );
  });

  it('жанр не переключает набор молча — существующая книга остаётся на базовом', () => {
    // Иначе у книги без поля пропали бы сохранённые правки базовых промптов.
    expect(resolvePromptSetId({ kind: 'book', genre: 'Хоррор' })).toBe('base');
    expect(resolvePromptSetId(null)).toBe('base');
  });

  it('неизвестный набор читается как базовый', () => {
    expect(resolvePromptSetId({ kind: 'book', promptSetId: 'нет-такого' as never })).toBe('base');
  });

  it('жанровая рекомендация живёт отдельно от решения', () => {
    expect(suggestedPromptSetId({ kind: 'book', genre: 'Хоррор' })).toBe('horror');
    expect(suggestedPromptSetId({ kind: 'collection' })).toBe('collection');
    expect(suggestedPromptSetId({ kind: 'book' })).toBeUndefined();
  });
});
