import { EntitiesState, isPlotLineClosedStatus, type PlotLine } from '../types/entities';
import { CompactEntityRef, EntityIndex } from './entityRelevance';

/** Сколько символов «как закрыта» показываем агентам в контексте Библии. */
const SUMMARY_IN_CONTEXT_LIMIT = 200;

/**
 * Бюджет справочного индекса «прочих» сущностей — **в символах**, не в штуках.
 *
 * Почему не кап на вид, как было раньше: кап в штуках не ограничивал объём.
 * Двенадцать персонажей с длинными именами и двенадцать коротких — это разные
 * промпты, а в зрелой книге индекс всё равно раздувался до 6–10 КБ на каждый
 * вызов. Символьный потолок делает стоимость предсказуемой и не зависит от
 * длины имён. 900 символов ≈ 250 токенов: достаточно, чтобы помнить о мире, и
 * мало, чтобы конкурировать с лором сущностей «в кадре».
 *
 * Бюджет — часть контракта агента (`stageContracts.indexBudget`): агенты,
 * которые ищут изменения, а не мир, просят меньше.
 */
export const INDEX_CHAR_BUDGET = 900;

/**
 * Сколько закрытых линий показываем в контексте. Линии нужны как «уже случилось»,
 * и свежие развязки важнее давних, поэтому берём последние по главе закрытия.
 */
const CLOSED_LINES_LIMIT = 8;

/** Строка-чипы с инвариантами сущности для промпта. */
function renderFacts(canonFacts?: string[]): string {
  const facts = (canonFacts || []).map(f => f.trim()).filter(Boolean);
  if (facts.length === 0) return '';
  return ` | Инварианты: ${facts.join('; ')}`;
}

/**
 * Полный лор сущности (усечённый до капа) отдельной строкой.
 *
 * `details` приходит из книги, а книга бывает импортированной или мигрированной:
 * не-строку (массив, объект из ручного JSON) считаем «лора нет» вместо падения
 * на `.trim()`.
 */
function renderDetails(details: unknown, cap: number): string {
  const text = typeof details === 'string' ? details.trim() : '';
  if (!text) return '';
  const sliced = text.length > cap ? `${text.slice(0, cap).trim()}…` : text;
  return `\n  Лор: ${sliced}`;
}

/**
 * Секции Библии для промпта: персонажи, локации, предметы и сюжетные линии
 * (открытые и закрытые отдельно). Используются и для всего мира, и для
 * релевантного подмножества.
 */
export function buildEntitySections(
  entities: EntitiesState,
  detailsCap: number,
  /**
   * Откуда брать закрытые линии для секции «не переигрывай развязку». По
   * умолчанию — сам мир; в `focused` режиме приходит Библия книги целиком,
   * потому что закрытых линий в отобранном подмножестве может не быть вовсе.
   */
  closedSource?: PlotLine[]
): {
  charactersSection: string;
  locationsSection: string;
  itemsSection: string;
  plotLinesSection: string;
  closedPlotLinesSection: string;
} {
  // Карты id → сущность: в большой Библии линейный `find` на каждую локацию и
  // предмет давал сотни тысяч сравнений на одну сборку контекста.
  const characterById = new Map(entities.characters.map(character => [character.id, character]));
  const locationById = new Map(entities.locations.map(location => [location.id, location]));

  const charactersSection =
    entities.characters.length > 0
      ? `[АКТУАЛЬНЫЕ ПЕРСОНАЖИ («БИБЛИЯ КНИГИ»)]\n` +
        entities.characters
          .map(c => {
            const statusLabel =
              c.status === 'deceased'
                ? '💀 ПОГИБ/МЕРТВ'
                : c.status === 'lost'
                ? '❓ ПРОПАЛ'
                : '🟢 АКТИВЕН';
            const loc = c.location ? ` | Локация: ${c.location}` : '';
            const full = c.fullName && c.fullName !== c.name ? ` | Полное имя: ${c.fullName}` : '';
            const forms =
              c.addressForms && c.addressForms.length > 0
                ? ` | Обращение: ${c.addressForms.join('; ')}`
                : '';
            const age = c.age ? ` | Возраст: ${c.age}` : '';
            const grade = c.grade || c.class;
            const classInfo = grade ? ` | Класс: ${grade}` : '';
            const school = c.school ? ` | Школа: ${c.school}` : '';
            const inv =
              c.inventory && c.inventory.length > 0
                ? ` | Инвентарь: ${c.inventory.join(', ')}`
                : '';
            const goals = c.goals ? ` | Цель: ${c.goals}` : '';
            const fears = c.fears ? ` | Страх: ${c.fears}` : '';
            const knows =
              c.knowledge && c.knowledge.length > 0
                ? ` | Знает: ${c.knowledge.join('; ')}`
                : '';
            const facts = renderFacts(c.canonFacts);
            return `- ${c.name} [${statusLabel}${full}${forms}${age}${classInfo}${school}${loc}${inv}${goals}${fears}${knows}${facts}]: ${c.description}${renderDetails(c.details, detailsCap)}`;
          })
          .join('\n')
      : '[ПЕРСОНАЖИ: Пока не добавлены в Библию]';

  const locationsSection =
    entities.locations.length > 0
      ? `[КЛЮЧЕВЫЕ ЛОКАЦИИ]\n` +
        entities.locations
          .map(l => {
            const statusLabel = l.status === 'destroyed' ? '💥 РАЗРУШЕНА' : '🏛 ДОСТУПНА';
            // Обитатели — факт «кто здесь сейчас», а не лор: без него агент селил
            // персонажа в локацию, из которой тот уже ушёл.
            const inhabitants = (l.currentInhabitants || [])
              .map(id => characterById.get(id)?.name)
              .filter((name): name is string => !!name);
            const people = inhabitants.length > 0 ? ` | Обитатели: ${inhabitants.join(', ')}` : '';
            return `- ${l.name} [${statusLabel}${people}${renderFacts(l.canonFacts)}]: ${l.description}${renderDetails(l.details, detailsCap)}`;
          })
          .join('\n')
      : '';

  const itemsSection =
    entities.items.length > 0
      ? `[ВАЖНЫЕ ПРЕДМЕТЫ И АРТЕФАКТЫ]\n` +
        entities.items
          .map(it => {
            const owner = it.ownerId
              ? characterById.get(it.ownerId)?.name || 'Неизвестный'
              : 'Ничей / В локации';
            // `locationId` — единственный след того, где предмет лежит: без него
            // предмет без владельца был просто «ничей» в любом месте книги.
            const place = it.locationId
              ? locationById.get(it.locationId)?.name
              : undefined;
            const where = place ? `, Находится: ${place}` : '';
            return `- ${it.name} [Статус: ${it.status}, Владелец: ${owner}${where}${renderFacts(it.canonFacts)}]: ${it.description}${renderDetails(it.details, detailsCap)}`;
          })
          .join('\n')
      : '';

  // Закрытые линии не исчезают из контекста: писатель не должен переигрывать
  // уже случившуюся развязку, а Хранитель мира — закрывать линию повторно.
  const renderPlotLine = (p: (typeof entities.plotLines)[number]): string => {
    const closed = isPlotLineClosedStatus(p.status);
    const chapter =
      closed && typeof p.resolutionChapter === 'number'
        ? `, глава закрытия: ${p.resolutionChapter}`
        : '';
    const summary = closed ? (p.resolutionSummary || '').trim() : '';
    const summaryNote = summary
      ? `; как закрыта: ${summary.length > SUMMARY_IN_CONTEXT_LIMIT ? `${summary.slice(0, SUMMARY_IN_CONTEXT_LIMIT).trimEnd()}…` : summary}`
      : closed
        ? '; как закрыта: неизвестно'
        : '';
    const scope = p.scope === 'series' ? '; сквозная линия серии' : '';
    return `- ${p.name} [Статус: ${p.status}${scope}${chapter}${summaryNote}${renderFacts(p.canonFacts)}]: ${p.description}${renderDetails(p.details, detailsCap)}`;
  };
  const openLines = entities.plotLines.filter(p => !isPlotLineClosedStatus(p.status));
  const closedLines = (closedSource ?? entities.plotLines).filter(p =>
    isPlotLineClosedStatus(p.status)
  );
  const plotLinesSection =
    openLines.length > 0
      ? `[АКТИВНЫЕ СЮЖЕТНЫЕ ЛИНИИ]\n` + openLines.map(renderPlotLine).join('\n')
      : '';
  // Свежие развязки важнее давних: линия, закрытая 20 глав назад, уже не держит
  // запрет «не переигрывай», а место в промпте занимает.
  const recentClosed = [...closedLines].sort(
    (a, b) => (b.resolutionChapter ?? -1) - (a.resolutionChapter ?? -1)
  );
  const shownClosed = recentClosed.slice(0, CLOSED_LINES_LIMIT);
  const hiddenClosed = closedLines.length - shownClosed.length;
  const closedPlotLinesSection =
    closedLines.length > 0
      ? `[ЗАКРЫТЫЕ СЮЖЕТНЫЕ ЛИНИИ — не переигрывай их развязку]\n` +
        shownClosed.map(renderPlotLine).join('\n') +
        (hiddenClosed > 0
          ? `\n…и ещё ${hiddenClosed} закрытых линий — они в Библии книги.`
          : '')
      : '';

  return { charactersSection, locationsSection, itemsSection, plotLinesSection, closedPlotLinesSection };
}

/** Краткий статус сущности для справочного индекса. */
function compactStatus(
  entityType: 'characters' | 'locations' | 'items' | 'plotLines',
  status: string
): string {
  switch (entityType) {
    case 'characters':
      return status === 'deceased'
        ? 'погиб'
        : status === 'lost'
        ? 'пропал'
        : status === 'active'
        ? 'активен'
        : status;
    case 'locations':
      return status === 'destroyed' ? 'разрушена' : status === 'active' ? 'доступна' : status;
    case 'items':
      return status === 'lost'
        ? 'утерян'
        : status === 'destroyed'
        ? 'уничтожен'
        : status === 'active'
        ? 'активен'
        : status;
    case 'plotLines':
      return status === 'in_progress'
        ? 'в развитии'
        : status === 'planned'
        ? 'запланирована'
        : status === 'resolved'
        ? 'завершена'
        : status === 'abandoned'
        ? 'отложена'
        : status;
    default:
      return status;
  }
}

/** Статусы, при которых персонаж уже не действует в кадре. */
const INACTIVE_CHARACTER_STATUSES = new Set(['deceased', 'lost']);

interface IndexGroup {
  label: string;
  refs: CompactEntityRef[];
  type: 'characters' | 'locations' | 'items' | 'plotLines';
  /**
   * Разделитель перечисления. У обычных видов — `; `, потому что статус в
   * скобках уже содержит запятую смысла («Иван (погиб)»); у сводки неактивных
   * персонажей — запятая: это одно перечисление, а не два утверждения.
   */
  separator: string;
}

/**
 * Секция компактного индекса «прочих» сущностей (имя + статус).
 *
 * Сборка идёт **по приоритету**, а не по видам в порядке словаря: пока в бюджет
 * влезает, добавляется следующая строка; как только строка перестаёт помещаться,
 * вид обрывается счётчиком «…и ещё N». Счётчик сохраняется всегда — это
 * защита от дублей: агент должен знать, что скрытая сущность существует, даже
 * если её имени в промпте нет.
 *
 * Приоритет: активные персонажи → локации → предметы → неактивные персонажи
 * (одной сводкой) → сюжетные линии. Погибшие и пропавшие персонажи не исчезают
 * из промпта, но и не занимают по строке на каждого.
 */
export function buildIndexSection(index: EntityIndex, opts: { budgetChars?: number } = {}): string {
  const budget = Math.max(0, Math.round(opts.budgetChars ?? INDEX_CHAR_BUDGET));
  const header = '[ПРОЧИЕ СУЩНОСТИ МИРА (индекс)]';

  const activeCharacters: CompactEntityRef[] = [];
  const inactiveCharacters: CompactEntityRef[] = [];
  for (const ref of index.characters) {
    if (INACTIVE_CHARACTER_STATUSES.has(ref.status)) inactiveCharacters.push(ref);
    else activeCharacters.push(ref);
  }

  const allGroups: IndexGroup[] = [
    { label: 'Персонажи', refs: activeCharacters, type: 'characters', separator: '; ' },
    { label: 'Локации', refs: index.locations, type: 'locations', separator: '; ' },
    { label: 'Предметы', refs: index.items, type: 'items', separator: '; ' },
    { label: 'Неактивные', refs: inactiveCharacters, type: 'characters', separator: ', ' },
    { label: 'Сюжетные линии', refs: index.plotLines, type: 'plotLines', separator: '; ' },
  ];
  const groups = allGroups.filter(group => group.refs.length > 0);

  if (groups.length === 0) return '';

  const lengthOf = (lines: string[]): number => header.length + 1 + lines.join('\n').length;
  const lines: string[] = [];

  for (const group of groups) {
    const entries: string[] = [];
    for (const ref of group.refs) {
      const entry = `${ref.name} (${compactStatus(group.type, ref.status)})`;
      const rest = group.refs.length - entries.length - 1;
      const candidate = `${group.label}: ${[...entries, entry].join(group.separator)}${
        rest > 0 ? `${group.separator}…и ещё ${rest}` : ''
      }`;
      if (lengthOf([...lines, candidate]) > budget) break;
      entries.push(entry);
    }

    if (entries.length > 0) {
      const rest = group.refs.length - entries.length;
      lines.push(
        `${group.label}: ${entries.join(group.separator)}${
          rest > 0 ? `${group.separator}…и ещё ${rest}` : ''
        }`
      );
      continue;
    }

    // Ни одно имя не влезло — но счётчик важнее имён: строка «…и ещё 5» держит
    // решение create/update, а пустой вид молча сообщал бы «таких нет».
    const counterOnly = `${group.label}: …и ещё ${group.refs.length}`;
    if (lengthOf([...lines, counterOnly]) <= budget) lines.push(counterOnly);
  }

  if (lines.length === 0) return '';
  return `${header}\n${lines.join('\n')}`;
}
