import { describe, expect, it, vi } from 'vitest';
import { guardChapterMarkupBeforeWrite, lostChapterMarkup, lostImageMarkers } from '../imageMarkerGuard';
import { showInfo } from '../toast';
import { reportError } from '../errorReporter';

vi.mock('../toast', () => ({ showInfo: vi.fn() }));
vi.mock('../errorReporter', () => ({ reportError: vi.fn() }));

/**
 * Страж иллюстраций и сносок: проверяем именно счёт потерь, потому что от него
 * зависит, побеспокоим ли автора. Лишний тост на пустом месте хуже молчания, а
 * пропущенная потеря картинки или сноски — хуже тоста.
 */
describe('lostImageMarkers', () => {
  it('считает пропавшие маркеры', () => {
    expect(lostImageMarkers('![[img:a1|Порт]]\nТекст', 'Текст')).toBe(1);
    expect(lostImageMarkers('![[img:a1]]\nсередина\n![[img:a2]]', 'середина')).toBe(2);
  });

  it('сохранённые и добавленные маркеры потерей не считаются', () => {
    expect(lostImageMarkers('![[img:a1]]\nтекст', 'текст\n![[img:a1]]')).toBe(0);
    expect(lostImageMarkers('текст', 'текст\n![[img:a1|Новая]]')).toBe(0);
  });

  it('пустой текст и `null` дают ноль', () => {
    expect(lostImageMarkers(null, undefined)).toBe(0);
    expect(lostImageMarkers('', '')).toBe(0);
    expect(lostImageMarkers(undefined, null)).toBe(0);
  });
});

describe('lostChapterMarkup', () => {
  it('ловит потерю сносок наравне с иллюстрациями', () => {
    const before = 'Текст[^1].\n\n[^1]: раз\n[^2]: два\n\n![[img:a1|Порт]]';
    const after = 'Текст[^1].\n\n[^1]: раз';
    expect(lostChapterMarkup(before, after)).toEqual({ images: 1, footnotes: 1 });
  });

  it('потеря только сносок не считается потерей картинок', () => {
    // Сноски считаются по определениям (`[^N]: …`) — их было два и не осталось
    // ни одного, поэтому потеря равна двум. Смысл кейса — в `images: 0`: страж
    // не должен путать сноски с иллюстрациями.
    expect(lostChapterMarkup('Текст[^1].\n\n[^1]: раз\n[^2]: два', 'Текст[^1].')).toEqual({
      images: 0,
      footnotes: 2,
    });
  });

  it('сохранённый текст потерь не даёт', () => {
    const text = '![[img:a1]]\nТекст[^1].\n\n[^1]: раз';
    expect(lostChapterMarkup(text, text)).toEqual({ images: 0, footnotes: 0 });
  });

  it('добавленные сноски потерей не считаются', () => {
    expect(lostChapterMarkup('Текст', 'Текст[^1].\n\n[^1]: новая')).toEqual({
      images: 0,
      footnotes: 0,
    });
  });

  it('пустой текст и `null` дают ноль по обоим видам', () => {
    expect(lostChapterMarkup(null, undefined)).toEqual({ images: 0, footnotes: 0 });
  });
});

describe('guardChapterMarkupBeforeWrite', () => {
  it('отклоняет запись, потерявшую маркеры, и объясняет причину', () => {
    expect(
      guardChapterMarkupBeforeWrite('![[img:a1]]\nТекст[^1]\n\n[^1]: сноска', 'Текст', 'Ревизия')
    ).toBe(true);
    expect(showInfo).toHaveBeenCalledWith(expect.stringContaining('не применена'));
    expect(reportError).toHaveBeenCalled();
  });

  it('не мешает записи, если маркеры сохранены', () => {
    const text = '![[img:a1]]\nТекст[^1]\n\n[^1]: сноска';
    expect(guardChapterMarkupBeforeWrite(text, text, 'Ревизия')).toBe(false);
  });
});
