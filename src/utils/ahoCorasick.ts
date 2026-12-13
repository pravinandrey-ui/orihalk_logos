/**
 * Поиск имён сущностей в тексте главы — деревом по словам.
 *
 * Раньше каждое имя проверялось отдельным `RegExp` по всему тексту главы: на
 * сотне персонажей и полусотне локаций это сотни проходов по одному и тому же
 * тексту. Здесь дерево строится один раз по всем именам сразу, а текст
 * читается одним проходом (слово за словом).
 *
 * Семантика совпадений:
 *  - регистронезависимо;
 *  - граница слова — «не буква и не цифра» (`\p{L}` / `\p{N}`), поэтому «Иван»
 *    находится в «(Иван)», но не в «Ивановский»;
 *  - имена короче двух символов игнорируются;
 *  - **русское словоизменение**: имя ищется по основе, поэтому «Маяк Свободы»
 *    находится в «У «Маяка Свободы»», а «Пётр» — в «к Петру». Основу даёт
 *    отсечение падежного окончания (`stemWord`), причём короткие слова не
 *    трогаются: «Иван» не должен растворяться в «Ивановский»;
 *  - **длинное имя важнее короткого**: если короткое имя целиком накрыто
 *    найденным длинным («Иван» внутри «Иван Иванович»), оно не считается
 *    отдельным упоминанием — иначе сущность-омоним попадала бы в кадр главы
 *    из-за чужого имени. У короткого имени остаётся шанс: его самостоятельное
 *    упоминание в том же тексте сохраняет совпадение.
 */

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Символ — буква или цифра (граница слова — всё остальное). */
export function isWordChar(char: string): boolean {
  return char.length > 0 && WORD_CHAR.test(char);
}

/**
 * Падежные окончания, которые отсекаются, чтобы «Маяка» и «Маяк» были одной
 * основой. Список закрытый и длинные окончания идут первыми: это не морфология
 * ради морфологии, а минимальная нормализация под русские имена.
 */
const CASE_ENDINGS = [
  'ами', 'ями', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими',
  'ах', 'ях', 'ам', 'ям', 'ой', 'ей', 'ом', 'ем', 'ов', 'ев', 'ий', 'ый',
  'ая', 'ое', 'ые', 'ую', 'юю', 'а', 'я', 'ы', 'и', 'у', 'ю', 'е', 'о',
];

/**
 * Основа слова: отсечённое падежное окончание. Слова короче пяти символов не
 * трогаются — иначе «Иван» превращался бы в «Ива» и находился в «Ивановском».
 */
function stemWord(word: string): string {
  if (word.length < 5) return word;
  for (const ending of CASE_ENDINGS) {
    if (word.length - ending.length < 4) continue;
    if (word.endsWith(ending)) return word.slice(0, -ending.length);
  }
  return word;
}

/** Слово вместе с позицией: так совпадение получает границы в тексте. */
interface TextWord {
  stem: string;
  start: number;
  end: number;
}

const TEXT_WORD = /[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu;

function tokenize(text: string): TextWord[] {
  const words: TextWord[] = [];
  for (const match of text.matchAll(TEXT_WORD)) {
    const start = match.index ?? 0;
    words.push({ stem: stemWord(match[0].toLowerCase()), start, end: start + match[0].length });
  }
  return words;
}

interface WordNode {
  readonly next: Map<string, WordNode>;
  /** Полное имя (в нижнем регистре), заканчивающееся на этом слове. */
  output: string | null;
}

function createNode(): WordNode {
  return { next: new Map(), output: null };
}

export interface NameMatcher {
  /** Нормализованные (обрезка + нижний регистр) имена, найденные в тексте. */
  find(text: string): Set<string>;
  /** Имена, по которым построено дерево (нормализованные). */
  readonly names: readonly string[];
}

/** Все имена, пригодные для поиска: обрезка, длина ≥ 2, нижний регистр. */
function normalizeNames(names: Iterable<string>): string[] {
  const unique = new Set<string>();
  for (const raw of names) {
    const key = (raw || '').trim().toLowerCase();
    if (key.length < 2) continue;
    unique.add(key);
  }
  return [...unique];
}

/** Слова имени по основам: имя может быть многословным. */
function nameStems(name: string): string[] {
  return tokenize(name).map(word => word.stem);
}

/**
 * Строит матчер по набору имён. Дерево одно на набор: текст читается один раз,
 * а не по разу на каждое имя.
 */
export function buildNameMatcher(names: Iterable<string>): NameMatcher {
  const normalized = normalizeNames(names);
  const root = createNode();
  let longestName = 1;

  for (const name of normalized) {
    const stems = nameStems(name);
    if (stems.length === 0) continue;
    longestName = Math.max(longestName, stems.length);
    let node = root;
    for (const stem of stems) {
      let next = node.next.get(stem);
      if (!next) {
        next = createNode();
        node.next.set(stem, next);
      }
      node = next;
    }
    node.output = name;
  }

  function find(text: string): Set<string> {
    const found = new Set<string>();
    if (!text || normalized.length === 0) return found;
    const words = tokenize(text.toLowerCase());
    if (words.length === 0) return found;

    // Совпадения с границами в тексте: нужны, чтобы отбросить короткое имя,
    // целиком накрытое длинным.
    const spans: Array<{ name: string; start: number; end: number }> = [];
    for (let index = 0; index < words.length; index += 1) {
      let node: WordNode | undefined = root;
      for (let offset = 0; offset < longestName && index + offset < words.length; offset += 1) {
        node = node.next.get(words[index + offset].stem);
        if (!node) break;
        if (node.output) {
          spans.push({
            name: node.output,
            start: words[index].start,
            end: words[index + offset].end,
          });
        }
      }
    }

    // Длинное совпадение сильнее короткого: «Иван» внутри «Иван Иванович» —
    // не отдельное упоминание.
    for (const span of spans) {
      const covered = spans.some(
        other =>
          other.name !== span.name &&
          other.end - other.start > span.end - span.start &&
          other.start <= span.start &&
          other.end >= span.end
      );
      if (!covered) found.add(span.name);
    }
    return found;
  }

  return { find, names: normalized };
}
