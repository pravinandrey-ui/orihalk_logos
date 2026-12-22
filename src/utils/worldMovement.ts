import type { Book } from '../types/book';
import type { Character, Item, Location, PlotLine } from '../types/entities';
import { splitSceneSegments, scenePreview } from './chapterScenes';
import { normalizeKey } from './strings';
import { sceneLinkAt } from './worldBoard';

/**
 * «Движение мира по сюжету»: производная карта без второго источника правды.
 *
 * Главы и сцены берутся из текста (`* * *`), места и POV — из карточки сцены /
 * главы, персонажи, локации и предметы — по упоминаниям имён в тексте сцены.
 * Если у сцены есть ручная связь (`Chapter.sceneLinks`), она заменяет
 * автоподсказки по персонажам/локациям/линиям. Ничего не пишется и не меняет
 * книгу само по себе.
 */
export interface MovementScene {
  index: number;
  preview: string;
  place: string;
  pov: string;
  characters: string[];
  locations: string[];
  items: string[];
  characterIds: string[];
  locationIds: string[];
  plotLines: string[];
  plotLineIds: string[];
  /** Связь задана вручную — можно вернуть автоподсказки. */
  manual: boolean;
}

export interface MovementChapter {
  chapterId: string;
  number: number;
  title: string;
  scenes: MovementScene[];
  characters: string[];
  locations: string[];
}

export interface MovementCharacter {
  id: string;
  name: string;
  location: string;
  firstAppearance: string;
  chapters: number[];
}

export interface MovementLocation {
  id: string;
  name: string;
  chapters: number[];
  inhabitants: string[];
}

export interface MovementItem {
  id: string;
  name: string;
  location: string;
  owner: string;
  chapters: number[];
}

export interface WorldMovement {
  chapters: MovementChapter[];
  characters: MovementCharacter[];
  locations: MovementLocation[];
  items: MovementItem[];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function isMentioned(name: string, haystack: string): boolean {
  const key = normalizeKey(name);
  return key.length >= 2 && haystack.includes(key);
}

function characterMatches(character: Character, textKey: string): boolean {
  return (
    isMentioned(character.name, textKey) ||
    (character.fullName ? isMentioned(character.fullName, textKey) : false) ||
    (character.addressForms ?? []).some(form => isMentioned(form, textKey))
  );
}

function itemMatches(item: Item, textKey: string): boolean {
  return isMentioned(item.name, textKey);
}

function plotLineSuggested(
  line: PlotLine,
  textKey: string,
  characterIds: string[],
  locationIds: string[]
): boolean {
  if (isMentioned(line.name, textKey)) return true;
  if ((line.involvedCharacters ?? []).some(id => characterIds.includes(id))) return true;
  if ((line.involvedLocations ?? []).some(id => locationIds.includes(id))) return true;
  return false;
}

export function buildWorldMovement(book: Book | null | undefined): WorldMovement {
  if (!book) return { chapters: [], characters: [], locations: [], items: [] };
  const charactersState: Character[] = book.entities?.characters ?? [];
  const locationsState: Location[] = book.entities?.locations ?? [];
  const itemsState: Item[] = book.entities?.items ?? [];
  const plotLinesState: PlotLine[] = book.entities?.plotLines ?? [];
  const characterById = new Map(charactersState.map(character => [character.id, character]));
  const locationById = new Map(locationsState.map(location => [location.id, location]));
  const plotLineById = new Map(plotLinesState.map(line => [line.id, line]));

  const characterChapters = new Map<string, Set<number>>();
  const locationChapters = new Map<string, Set<number>>();
  const itemChapters = new Map<string, Set<number>>();

  const chapters: MovementChapter[] = [...book.chapters]
    .sort((left, right) => left.number - right.number)
    .map(chapter => {
      const segments = splitSceneSegments(chapter.content);
      const scenes: MovementScene[] = segments.map(segment => {
        const textKey = normalizeKey(segment.text);
        const plan = chapter.scenePlan;
        const planPlace = segment.index === 0 ? plan?.place?.trim() ?? '' : '';
        const pov =
          chapter.scenePovs?.[segment.index]?.trim() ||
          (segment.index === 0 ? plan?.pov?.trim() ?? '' : '') ||
          chapter.pov?.trim() ||
          '';

        const autoLocations = locationsState
          .filter(location => isMentioned(location.name, textKey))
          .map(location => location.id);
        const autoCharacters = charactersState
          .filter(character => characterMatches(character, textKey))
          .map(character => character.id);
        const matchedItems = itemsState
          .filter(item => itemMatches(item, textKey))
          .map(item => item.name);
        const autoPlotLines = plotLinesState
          .filter(line => plotLineSuggested(line, textKey, autoCharacters, autoLocations))
          .map(line => line.id);

        const manualLink = sceneLinkAt(chapter, segment.index);
        const manual = Boolean(manualLink);
        const knownIds = (ids: string[], exists: (id: string) => boolean) =>
          unique(ids.filter(exists));
        const characterIds = manual
          ? knownIds(manualLink?.characterIds ?? [], id => characterById.has(id))
          : autoCharacters;
        const locationIds = manual
          ? knownIds(manualLink?.locationIds ?? [], id => locationById.has(id))
          : autoLocations;
        const plotLineIds = manual
          ? knownIds(manualLink?.plotLineIds ?? [], id => plotLineById.has(id))
          : autoPlotLines;

        const matchedCharacters = characterIds
          .map(id => characterById.get(id)?.name)
          .filter((name): name is string => Boolean(name));
        const matchedLocations = locationIds
          .map(id => locationById.get(id)?.name)
          .filter((name): name is string => Boolean(name));
        const matchedPlotLines = plotLineIds
          .map(id => plotLineById.get(id)?.name)
          .filter((name): name is string => Boolean(name));

        if (!manual) {
          const povCharacter = pov
            ? charactersState.find(character => normalizeKey(character.name) === normalizeKey(pov))
            : undefined;
          if (pov && povCharacter && !characterIds.includes(povCharacter.id)) {
            characterIds.unshift(povCharacter.id);
          }
          if (pov && !matchedCharacters.some(name => normalizeKey(name) === normalizeKey(pov))) {
            matchedCharacters.unshift(pov);
          }
        }

        for (const id of characterIds) {
          const set = characterChapters.get(id) ?? new Set<number>();
          set.add(chapter.number);
          characterChapters.set(id, set);
        }
        for (const id of locationIds) {
          const set = locationChapters.get(id) ?? new Set<number>();
          set.add(chapter.number);
          locationChapters.set(id, set);
        }
        for (const item of itemsState) {
          if (matchedItems.includes(item.name)) {
            const set = itemChapters.get(item.id) ?? new Set<number>();
            set.add(chapter.number);
            itemChapters.set(item.id, set);
          }
        }

        return {
          index: segment.index,
          preview: scenePreview(segment),
          place: manual
            ? matchedLocations[0] ?? ''
            : planPlace || matchedLocations[0] || '',
          pov,
          characters: unique(matchedCharacters),
          locations: unique(matchedLocations),
          items: unique(matchedItems),
          characterIds,
          locationIds,
          plotLines: unique(matchedPlotLines),
          plotLineIds,
          manual,
        };
      });

      return {
        chapterId: chapter.id,
        number: chapter.number,
        title: chapter.title?.trim() || `Глава ${chapter.number}`,
        scenes,
        characters: scenes.flatMap(scene => scene.characters).filter(uniqueFilter()),
        locations: scenes.flatMap(scene => scene.locations).filter(uniqueFilter()),
      };
    });

  return {
    chapters,
    characters: charactersState.map(character => {
      // Если в тексте имя не нашлось, пробуем привязку из `firstAppearance`
      // (например, «глава 2, сцена 1»), не выдумывая новые главы.
      const firstChapter = (character.firstAppearance?.match(/\d+/) ?? [])[0];
      const inferred = firstChapter ? Number(firstChapter) : undefined;
      const seen = characterChapters.get(character.id) ?? new Set<number>();
      const chaptersList = new Set<number>(seen);
      if (chaptersList.size === 0 && inferred && chapters.some(item => item.number === inferred)) {
        chaptersList.add(inferred);
      }
      return {
        id: character.id,
        name: character.name,
        location: character.location?.trim() || 'не указано',
        firstAppearance: character.firstAppearance?.trim() || '—',
        chapters: [...chaptersList].sort((a, b) => a - b),
      };
    }),
    locations: locationsState.map(location => ({
      id: location.id,
      name: location.name,
      chapters: [...(locationChapters.get(location.id) ?? [])].sort((a, b) => a - b),
      inhabitants: unique(
        (location.currentInhabitants ?? [])
          .map(id => characterById.get(id)?.name ?? id)
          .filter(Boolean)
      ),
    })),
    items: itemsState.map(item => ({
      id: item.id,
      name: item.name,
      location: item.locationId ? locationById.get(item.locationId)?.name ?? item.locationId : '—',
      owner: item.ownerId ? characterById.get(item.ownerId)?.name ?? item.ownerId : '—',
      chapters: [...(itemChapters.get(item.id) ?? [])].sort((a, b) => a - b),
    })),
  };
}

/** Уникальность по значению: `filter` без состояния, чтобы не заводить Set вокруг. */
function uniqueFilter(): (value: string, index: number, array: string[]) => boolean {
  return (value, index, array) => array.indexOf(value) === index;
}
