import { describe, it, expect } from 'vitest';
import type { Book, Chapter } from '../../types/book';
import { makeBook, makeChapter } from '../../test/factories';
import {
  addVariantToBook,
  ancestorsOf,
  buildNarrativeGraph,
  mainlineChapters,
  projectNumbersFor,
  removeBranchFromBook,
  setChapterPredecessors,
  validateGraph,
} from '../narrativeGraph';

/**
 * Граф повествования: главное обещание — **старая книга ведёт себя как раньше**.
 * Всё остальное (ветки, слияния, циклы) уточняет это поведение, а не заменяет
 * его, поэтому первый блок тестов — про линейную книгу без полей графа.
 */

function linearBook(count: number): Book {
  return makeBook({
    chapters: Array.from({ length: count }, (_, index) =>
      makeChapter({
        id: `ch${index + 1}`,
        number: index + 1,
        title: `Глава ${index + 1}`,
        content: `Текст ${index + 1}`,
      })
    ),
  });
}

/** Книга с веткой: источник → вариант, и общая «следующая» глава. */
function branchingBook(): Book {
  const chapters: Chapter[] = [
    makeChapter({ id: 'ch1', number: 1, title: 'Пролог' }),
    makeChapter({ id: 'ch2', number: 2, title: 'Развилка' }),
    makeChapter({ id: 'ch3', number: 3, title: 'Основная линия', predecessorIds: ['ch2'] }),
    makeChapter({
      id: 'ch4',
      number: 4,
      title: 'Вариант',
      branchId: 'br1',
      predecessorIds: ['ch2'],
    }),
    makeChapter({
      id: 'ch5',
      number: 5,
      title: 'Слияние',
      predecessorIds: ['ch3', 'ch4'],
    }),
  ];
  return makeBook({ chapters, branches: [{ id: 'br1', title: 'Ирис уходит', forkChapterId: 'ch2' }] });
}

describe('линейная книга без полей графа', () => {
  it('даёт линейный граф и те же номера', () => {
    const book = linearBook(4);
    const graph = buildNarrativeGraph(book);

    expect(graph.issues).toEqual([]);
    expect(graph.order.map(node => node.chapter.number)).toEqual([1, 2, 3, 4]);
    // Рёбра синтезированы из порядка массива: 1 → 2 → 3 → 4.
    expect(graph.nodes.map(node => node.predecessors)).toEqual([[], ['ch1'], ['ch2'], ['ch3']]);
    expect(graph.merges).toEqual([]);
  });

  it('не меняет массив глав и номера при проекции', () => {
    const book = linearBook(4);
    expect(projectNumbersFor(book.chapters, book.branches)).toBe(book.chapters);
  });

  it('номера стабильны между вызовами', () => {
    const book = linearBook(5);
    const first = projectNumbersFor(book.chapters).map(chapter => chapter.number);
    const second = projectNumbersFor(book.chapters).map(chapter => chapter.number);
    expect(second).toEqual(first);
  });

  it('основная линия — все главы книги', () => {
    const book = linearBook(3);
    expect(mainlineChapters(book).map(chapter => chapter.id)).toEqual(
      book.chapters.map(chapter => chapter.id)
    );
  });
});

describe('ветки и слияния', () => {
  it('вариант стоит в порядке чтения рядом со своей развилкой', () => {
    const graph = buildNarrativeGraph(branchingBook());
    // Основная линия раньше вариантов: 1, 2, 3, 4, слияние — 5.
    expect(graph.order.map(node => node.chapter.id)).toEqual(['ch1', 'ch2', 'ch3', 'ch4', 'ch5']);
    expect(validateGraph(branchingBook())).toEqual([]);
  });

  it('два предка — это слияние', () => {
    const graph = buildNarrativeGraph(branchingBook());
    expect(graph.merges).toEqual(['ch5']);
    expect(graph.edges.filter(edge => edge.to === 'ch5').map(edge => edge.from)).toEqual([
      'ch3',
      'ch4',
    ]);
  });

  it('хроника слияния видит обе линии', () => {
    const graph = buildNarrativeGraph(branchingBook());
    const ancestors = ancestorsOf(graph, 'ch5').map(node => node.chapter.id);
    expect(ancestors).toContain('ch3');
    expect(ancestors).toContain('ch4');
    expect(ancestors).toContain('ch2');
  });

  it('основная линия исключает варианты', () => {
    const book = branchingBook();
    expect(mainlineChapters(book).map(chapter => chapter.id)).toEqual(['ch1', 'ch2', 'ch3', 'ch5']);
  });

  it('вариант получает номер проекции, а не «номер в конце книги»', () => {
    const book = branchingBook();
    const numbers = projectNumbersFor(book.chapters, book.branches).map(chapter => ({
      id: chapter.id,
      number: chapter.number,
    }));
    expect(numbers).toEqual([
      { id: 'ch1', number: 1 },
      { id: 'ch2', number: 2 },
      { id: 'ch3', number: 3 },
      { id: 'ch4', number: 4 },
      { id: 'ch5', number: 5 },
    ]);
  });
});

describe('валидация структуры', () => {
  it('цикл ловится и не теряет главы', () => {
    const book = makeBook({
      chapters: [
        makeChapter({ id: 'a', number: 1, predecessorIds: ['c'] }),
        makeChapter({ id: 'b', number: 2, predecessorIds: ['a'] }),
        makeChapter({ id: 'c', number: 3, predecessorIds: ['b'] }),
      ],
    });
    const graph = buildNarrativeGraph(book);

    expect(graph.order).toHaveLength(3);
    expect(graph.issues.map(issue => issue.code)).toContain('cycle');
  });

  it('ссылка на несуществующую главу ловится, а не теряется молча', () => {
    const book = makeBook({
      chapters: [makeChapter({ id: 'a', number: 1, predecessorIds: ['нет-такой'] })],
    });
    const graph = buildNarrativeGraph(book);

    expect(graph.issues.map(issue => issue.code)).toContain('dangling-predecessor');
    expect(graph.byId.get('a')?.predecessors).toEqual([]);
  });

  it('ветка без главы-развилки ловится', () => {
    const book = makeBook({ branches: [{ id: 'br', title: 'Ветка', forkChapterId: 'нет-такой' }] });
    const graph = buildNarrativeGraph(book);

    expect(graph.issues.map(issue => issue.code)).toContain('branch-without-fork');
  });

  it('неизвестные предки отбрасываются при записи', () => {
    const book = makeBook({
      chapters: [
        makeChapter({ id: 'a', number: 1 }),
        makeChapter({ id: 'b', number: 2 }),
      ],
    });
    const updated = setChapterPredecessors(book, 'b', ['a', 'нет-такой', 'b']);

    expect(updated.chapters[1].predecessorIds).toEqual(['a']);
  });
});

describe('вариант от главы', () => {
  it('наследует предков источника и рассказ, номер — по проекции', () => {
    const book = branchingBook();
    const updated = addVariantToBook(book, 'ch3', 'Вариант: Ирис остаётся');

    expect(updated).not.toBeNull();
    const variant = updated!.chapters.find(chapter => chapter.title === 'Вариант: Ирис остаётся');
    expect(variant).toBeDefined();
    expect(variant!.predecessorIds).toEqual(['ch2']);
    expect(variant!.branchId).toBeDefined();
    // Номер — позиция в порядке чтения, а не «последний в массиве».
    const numbers = updated!.chapters.map(chapter => chapter.number).sort((a, b) => a - b);
    expect(numbers).toEqual(numbers.map((_, index) => index + 1));
  });

  it('удаление ветки убирает её главы и запись о ветке', () => {
    const book = branchingBook();
    const updated = removeBranchFromBook(book, 'br1');

    expect(updated).not.toBeNull();
    expect(updated!.chapters.some(chapter => chapter.branchId === 'br1')).toBe(false);
    expect(updated!.branches).toBeUndefined();
  });
});
