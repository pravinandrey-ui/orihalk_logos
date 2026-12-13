import type { Book } from '../types/book';

/**
 * Секции «Библии мира» для выгрузок: персонажи, локации, предметы, сюжетные
 * линии. Один источник для TXT/Markdown/HTML/FB2/EPUB — иначе форматы показывали
 * бы разный набор сущностей и разный текст.
 */
export interface BibleSection {
  title: string;
  entries: Array<{ name: string; text: string }>;
}

/** Короткая сводка сущности: описание + канонические инварианты. */
function entityText(entity: { description?: string; canonFacts?: string[] }): string {
  const parts: string[] = [];
  if (entity.description?.trim()) parts.push(entity.description.trim());
  for (const fact of entity.canonFacts ?? []) {
    if (fact.trim()) parts.push(fact.trim());
  }
  return parts.join(' · ');
}

export function bibleSections(book: Book): BibleSection[] {
  const { characters, locations, items, plotLines } = book.entities;
  const sections: BibleSection[] = [
    { title: 'Персонажи', entries: characters.map(c => ({ name: c.name, text: entityText(c) })) },
    { title: 'Локации', entries: locations.map(l => ({ name: l.name, text: entityText(l) })) },
    { title: 'Предметы', entries: items.map(i => ({ name: i.name, text: entityText(i) })) },
    { title: 'Сюжетные линии', entries: plotLines.map(p => ({ name: p.name, text: entityText(p) })) },
  ];
  return sections.filter(section => section.entries.length > 0);
}
