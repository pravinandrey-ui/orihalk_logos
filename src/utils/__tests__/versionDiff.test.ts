import { describe, expect, it } from 'vitest';
import { diffWords } from '../textDiff';
import { sceneWordCount, splitDiffTokensByScenes } from '../versionDiff';

describe('versionDiff: сцены двух версий', () => {
  it('делит diff на сцены и скрывает чужие для стороны токены', () => {
    const left = 'Старый маяк.\n\n* * *\n\nВторая сцена.';
    const right = 'Новый маяк.\n\n* * *\n\nВторая сцена.';
    const tokens = diffWords(left, right);

    const leftScenes = splitDiffTokensByScenes(tokens, 'left');
    const rightScenes = splitDiffTokensByScenes(tokens, 'right');

    expect(leftScenes).toHaveLength(2);
    expect(rightScenes).toHaveLength(2);
    expect(leftScenes[0].map(token => token.text).join('')).toBe('Старый маяк.');
    expect(rightScenes[0].map(token => token.text).join('')).toBe('Новый маяк.');
    expect(leftScenes[1].map(token => token.text).join('')).toBe('Вторая сцена.');
    expect(rightScenes[1].map(token => token.text).join('')).toBe('Вторая сцена.');
    expect(leftScenes[0].some(token => token.type === 'del')).toBe(true);
    expect(rightScenes[0].some(token => token.type === 'add')).toBe(true);
    expect(sceneWordCount(leftScenes[0])).toBe(2);
  });

  it('текст без разрывов остаётся одной сценой', () => {
    const tokens = diffWords('Один абзац.', 'Один абзац.');
    expect(splitDiffTokensByScenes(tokens, 'left')).toHaveLength(1);
    expect(splitDiffTokensByScenes(tokens, 'right')).toHaveLength(1);
  });
});

describe('versionDiff: разделитель сцены в токенах diff', () => {
  it('находит * * * даже когда он разбит пословным diff на части', () => {
    const left = 'Первая сцена.\n\n* * *\n\nВторая сцена.';
    const right = 'Первая сцена изменена.\n\n* * *\n\nВторая сцена.';
    const tokens = diffWords(left, right);
    const leftScenes = splitDiffTokensByScenes(tokens, 'left');
    const rightScenes = splitDiffTokensByScenes(tokens, 'right');
    expect(leftScenes).toHaveLength(2);
    expect(rightScenes).toHaveLength(2);
    expect(leftScenes[0].map(token => token.text).join('')).not.toContain('*');
    expect(rightScenes[0].map(token => token.text).join('')).not.toContain('*');
  });
});
