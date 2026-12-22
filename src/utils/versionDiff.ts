/**
 * Сценное представление diff двух версий одной главы.
 *
 * Глава хранит сцены как текстовые сегменты вокруг канонической строки
 * `* * *`. При сравнении версий важно сохранить эту структуру: автор видит не
 * сплошную стену текста, а те же сцены, что и в редакторе, с подсветкой
 * изменений внутри каждой.
 */
import type { DiffToken } from './textDiff';

export type VersionDiffSide = 'left' | 'right';

/** Строка-разделитель сцены: три звёздочки на отдельной строке. */
const SCENE_BREAK = /^\*[ \t]*\*[ \t]*\*$/;

function appendToken(target: DiffToken[], type: DiffToken['type'], text: string): void {
  if (!text) return;
  const previous = target[target.length - 1];
  if (previous && previous.type === type) previous.text += text;
  else target.push({ type, text });
}

function trimScene(tokens: DiffToken[]): DiffToken[] {
  const copy = tokens.map(token => ({ ...token }));
  while (copy.length > 0 && !copy[0].text.trim()) copy.shift();
  if (copy.length > 0) copy[0].text = copy[0].text.replace(/^\s+/, '');
  while (copy.length > 0 && !copy[copy.length - 1].text.trim()) copy.pop();
  if (copy.length > 0) {
    copy[copy.length - 1].text = copy[copy.length - 1].text.replace(/\s+$/, '');
  }
  return copy;
}

/**
 * Делит токены diff на сцены для одной стороны сравнения.
 *
 * В левую колонку не попадают вставки правой версии, в правую — удалённое из
 * левой; строка `* * *` превращается в границу сцены и не печатается. Разбор
 * идёт по строкам, потому что пословный diff разбивает разделитель на
 * отдельные токены `*`, пробелы и переводы строк.
 */
export function splitDiffTokensByScenes(
  tokens: readonly DiffToken[],
  side: VersionDiffSide
): DiffToken[][] {
  const skipped = side === 'left' ? 'add' : 'del';
  const scenes: DiffToken[][] = [[]];
  let lineTokens: DiffToken[] = [];
  let lineText = '';

  const finishLine = () => {
    const current = scenes[scenes.length - 1];
    if (SCENE_BREAK.test(lineText.trim())) {
      scenes.push([]);
    } else {
      for (const token of lineTokens) appendToken(current, token.type, token.text);
    }
    lineTokens = [];
    lineText = '';
  };

  for (const token of tokens) {
    if (token.type === skipped) continue;
    const parts = token.text.split(/(\r?\n)/);
    for (const part of parts) {
      if (!part) continue;
      if (/^\r?\n$/.test(part)) {
        appendToken(lineTokens, token.type, part);
        finishLine();
      } else {
        lineText += part;
        appendToken(lineTokens, token.type, part);
      }
    }
  }

  if (lineTokens.length > 0 || lineText) finishLine();

  return scenes.map(trimScene).filter(scene => scene.length > 0);
}

/** Число слов в сцене — для подписи сцены в сравнении. */
export function sceneWordCount(tokens: readonly DiffToken[]): number {
  const text = tokens.map(token => token.text).join(' ');
  return (text.match(/\S+/g) ?? []).length;
}
