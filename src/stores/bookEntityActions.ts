/**
 * Слой сущностей Библии: персонажи, локации, предметы, линии и применение диффа
 * «Мира».
 *
 * Вынесен из `useBookStore` по шву «сущности», а не «красиво»: все действия
 * делают одно и то же — собирают новую книгу, инвалидируют кэш контекста,
 * пишут в хранилище и кладут её в стор. Запись остаётся одна: фабрика получает
 * `set`/`get` того же стора, поэтому второго пути записи нет.
 *
 * `BookState` импортируется только как тип: рантайм-цикла между файлами нет.
 */
import type { StoreApi } from 'zustand';
import type { ExtractedEntityDiff } from '../types/agent';
import type { Book } from '../types/book';
import type { Character, Item, Location, PlotLine } from '../types/entities';
import type { BookState } from './useBookStore';
import { cloneEntities, mergeEntities, type EntityApplySnapshot } from '../utils/entityDiffMerge';
import {
  appendCharacterHistory,
  buildCharacterHistoryEntries,
  characterHistoryChanges,
  type CharacterHistoryMeta,
} from '../utils/characterHistory';
import { generateId } from '../utils/ids';
import { storyIdOfChapter } from '../utils/storyStructure';
import { commitBook } from './commitBook';

/** Записать в историю книги изменения персонажа при ручной/адресованной правке. */
function recordCharacterUpdate(
  book: Book,
  before: Character | undefined,
  after: Character,
  meta: Omit<CharacterHistoryMeta, 'source'>
): Book {
  const changes = characterHistoryChanges(before, after);
  if (changes.length === 0) return book;
  return appendCharacterHistory(book, [
    {
      id: generateId(),
      characterId: after.id,
      characterName: after.name,
      ...(meta.chapterId ? { chapterId: meta.chapterId } : {}),
      ...(meta.chapterNumber !== undefined ? { chapterNumber: meta.chapterNumber } : {}),
      timestamp: meta.timestamp ?? Date.now(),
      source: 'manual',
      changes,
      ...(meta.note ? { note: meta.note } : {}),
    },
  ]);
}

type EntityActionKey =
  | 'addCharacter'
  | 'updateCharacter'
  | 'addLocation'
  | 'updateLocation'
  | 'addItem'
  | 'updateItem'
  | 'addPlotLine'
  | 'updatePlotLine'
  | 'deleteEntityCascade'
  | 'applyEntityDiff'
  | 'setChapterWorldRejected';

type EntityActions = Pick<BookState, EntityActionKey>;

export function createEntityActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): EntityActions {
  return {
    addCharacter: charData => {
      const current = get().currentBook!;
      const char: Character = { ...charData, id: generateId() };
      const updated: Book = {
        ...current,
        entities: {
          ...current.entities,
          characters: [...current.entities.characters, char],
        },
        updatedAt: Date.now(),
      };
      commitBook(set, get, updated);
      return char;
    },

    updateCharacter: character => {
      const current = get().currentBook;
      if (!current) return;
      const before = current.entities.characters.find(c => c.id === character.id);
      if (!before) return;
      const characters = current.entities.characters.map(c =>
        c.id === character.id ? character : c
      );
      const chapterId = get().activeChapterId ?? undefined;
      const chapter = current.chapters.find(ch => ch.id === chapterId);
      let updated: Book = {
        ...current,
        entities: { ...current.entities, characters },
        updatedAt: Date.now(),
      };
      updated = recordCharacterUpdate(updated, before, character, {
        chapterId,
        chapterNumber: chapter?.number,
      });
      commitBook(set, get, updated);
    },

    addLocation: locData => {
      const current = get().currentBook!;
      const loc: Location = { ...locData, id: generateId() };
      const updated: Book = {
        ...current,
        entities: {
          ...current.entities,
          locations: [...current.entities.locations, loc],
        },
        updatedAt: Date.now(),
      };
      commitBook(set, get, updated);
      return loc;
    },

    updateLocation: location => {
      const current = get().currentBook;
      if (!current) return;
      const locations = current.entities.locations.map(l =>
        l.id === location.id ? location : l
      );
      const updated: Book = {
        ...current,
        entities: { ...current.entities, locations },
        updatedAt: Date.now(),
      };
      commitBook(set, get, updated);
    },

    addItem: itemData => {
      const current = get().currentBook!;
      const item: Item = { ...itemData, id: generateId() };
      const updated: Book = {
        ...current,
        entities: {
          ...current.entities,
          items: [...current.entities.items, item],
        },
        updatedAt: Date.now(),
      };
      commitBook(set, get, updated);
      return item;
    },

    updateItem: item => {
      const current = get().currentBook;
      if (!current) return;
      const items = current.entities.items.map(i => (i.id === item.id ? item : i));
      const updated: Book = {
        ...current,
        entities: { ...current.entities, items },
        updatedAt: Date.now(),
      };
      commitBook(set, get, updated);
    },

    addPlotLine: plData => {
      const current = get().currentBook!;
      const pl: PlotLine = { ...plData, id: generateId() };
      const updated: Book = {
        ...current,
        entities: {
          ...current.entities,
          plotLines: [...current.entities.plotLines, pl],
        },
        updatedAt: Date.now(),
      };
      commitBook(set, get, updated);
      return pl;
    },

    updatePlotLine: plotLine => {
      const current = get().currentBook;
      if (!current) return;
      const plotLines = current.entities.plotLines.map(p =>
        p.id === plotLine.id ? plotLine : p
      );
      const updated: Book = {
        ...current,
        entities: { ...current.entities, plotLines },
        updatedAt: Date.now(),
      };
      commitBook(set, get, updated);
    },

    /**
     * Удаляет сущность и чистит ссылки на неё у остальных: висячий id в связях,
     * инвентаре или обитателях локации выглядел бы как «призрак» в Библии.
     */
    deleteEntityCascade: (entityType, entityId) => {
      const current = get().currentBook;
      if (!current) return;

      let { characters, locations, items, plotLines } = current.entities;

      if (entityType === 'characters') {
        characters = characters.filter(c => c.id !== entityId);
        // Очищаем связи у остальных персонажей
        characters = characters.map(c => ({
          ...c,
          relationships: (c.relationships || []).filter(r => r.characterId !== entityId),
        }));
        // Очищаем владельца у предметов
        items = items.map(it => (it.ownerId === entityId ? { ...it, ownerId: undefined } : it));
        // Очищаем обитателей в локациях
        locations = locations.map(l => ({
          ...l,
          currentInhabitants: (l.currentInhabitants || []).filter(id => id !== entityId),
        }));
        // Очищаем из сюжетных линий
        plotLines = plotLines.map(pl => ({
          ...pl,
          involvedCharacters: (pl.involvedCharacters || []).filter(id => id !== entityId),
        }));
      } else if (entityType === 'locations') {
        locations = locations.filter(l => l.id !== entityId);
        // Очищаем локацию у персонажей, если совпадает
        characters = characters.map(c =>
          c.location === entityId ? { ...c, location: undefined } : c
        );
        // Очищаем locationId у предметов
        items = items.map(it => (it.locationId === entityId ? { ...it, locationId: undefined } : it));
      } else if (entityType === 'items') {
        items = items.filter(it => it.id !== entityId);
        // Удаляем предмет из инвентаря персонажей
        characters = characters.map(c => ({
          ...c,
          inventory: (c.inventory || []).filter(inv => inv !== entityId),
        }));
      } else if (entityType === 'plotLines') {
        plotLines = plotLines.filter(p => p.id !== entityId);
      }

      const updated: Book = {
        ...current,
        entities: { characters, locations, items, plotLines },
        updatedAt: Date.now(),
      };
      commitBook(set, get, updated);
    },

    setChapterWorldRejected: (chapterId, rejected) => {
      const current = get().currentBook;
      if (!current) return;
      let found = false;
      const chapters = current.chapters.map(ch => {
        if (ch.id !== chapterId) return ch;
        found = true;
        return {
          ...ch,
          worldRejected: rejected.length > 0 ? rejected : undefined,
        };
      });
      if (!found) return;
      const updated: Book = { ...current, chapters, updatedAt: Date.now() };
      commitBook(set, get, updated);
    },

    applyEntityDiff: (
      chapterId,
      diff: ExtractedEntityDiff,
      options?: { actualize?: boolean }
    ) => {
      const current = get().currentBook;
      if (!current) return;

      const chapterBefore = current.chapters.find(ch => ch.id === chapterId);
      const chapterNumber = chapterBefore?.number ?? 0;
      // Снимок отмены берём до слияния: массивы копируются, иначе откат «поедет».
      const snapshot: EntityApplySnapshot = {
        bookId: current.id,
        chapterId,
        entities: cloneEntities(current.entities),
        characterHistory: current.characterHistory
          ? [...current.characterHistory]
          : undefined,
        bibleUpdatedAt: current.bibleUpdatedAt,
        bibleActualizedThroughChapter: current.bibleActualizedThroughChapter,
        bibleActualizedChapterIds: current.bibleActualizedChapterIds
          ? [...current.bibleActualizedChapterIds]
          : undefined,
        chapterEntitiesChanged: chapterBefore?.entitiesChanged ?? [],
        chapterEmotionalScore: chapterBefore?.emotionalScore,
      };

      const now = Date.now();
      // Область сущностей: в сборнике дифф принадлежит рассказу главы, поэтому
      // одинаковые имена из разных рассказов не склеиваются.
      const storyScope = storyIdOfChapter(current, chapterBefore);
      const { entities, logs } = mergeEntities(current.entities, diff, {
        chapterNumber,
        now,
        storyId: storyScope,
      });

      const chapters = current.chapters.map(ch =>
        ch.id === chapterId
          ? {
              ...ch,
              entitiesChanged: [...(ch.entitiesChanged || []), ...logs],
              emotionalScore:
                typeof diff.emotionalScore === 'number' ? diff.emotionalScore : ch.emotionalScore,
              // «Мир» не меняет текст, поэтому `pendingRun` не промоутится
              // записью главы. Если версия текста та же, фиксируем прогон
              // здесь: иначе `hasWorldRun` и аналитика считают, что мира не было.
              ...(ch.pendingRun?.textUpdatedAt === ch.contentUpdatedAt
                ? { run: ch.pendingRun, pendingRun: undefined }
                : {}),
            }
          : ch
      );

      // Точный провенанс по `chapterId`: номер главы меняется при перестановке,
      // id — нет. У старой книги списка нет: достраиваем его из номерного
      // маркера/меток времени один раз, чтобы уже учтённые главы не стали
      // «отставшими» после первого применения.
      const legacyThrough = current.bibleActualizedThroughChapter;
      const bibleWasAt = current.bibleUpdatedAt ?? 0;
      const actualizedChapterIds =
        options?.actualize === false
          ? current.bibleActualizedChapterIds
          : (() => {
              const ids = current.bibleActualizedChapterIds
                ? [...current.bibleActualizedChapterIds]
                : current.chapters
                    .filter(
                      ch =>
                        ch.id === chapterId ||
                        (!!ch.content?.trim() &&
                          (ch.contentUpdatedAt ?? 0) <= bibleWasAt &&
                          (legacyThrough === undefined || ch.number <= legacyThrough))
                    )
                    .map(ch => ch.id);
              if (!ids.includes(chapterId)) ids.push(chapterId);
              return ids;
            })();

      const historyEntries = buildCharacterHistoryEntries(
        current.entities.characters,
        entities.characters,
        {
          source: 'world',
          chapterId,
          chapterNumber,
          timestamp: now,
          note: diff.summaryOfEvents,
        }
      );
      const withHistory = appendCharacterHistory(current, historyEntries);

      const updated: Book = {
        ...current,
        characterHistory: withHistory.characterHistory,
        entities,
        chapters,
        bibleUpdatedAt: now,
        // Маркер закрывает главу только после реального разбора: если ответ
        // Хранителя мира целиком отброшен проверкой цитат, «учтено» было бы
        // ложью, и глава больше не попала бы в очередь актуализации.
        ...(options?.actualize === false
          ? {}
          : {
              bibleActualizedThroughChapter: Math.max(
                current.bibleActualizedThroughChapter ?? 0,
                chapterNumber
              ),
              bibleActualizedChapterIds: actualizedChapterIds,
            }),
        updatedAt: now,
      };

      commitBook(set, get, updated, { extra: { lastEntityApply: snapshot } });
    },
  };
}
