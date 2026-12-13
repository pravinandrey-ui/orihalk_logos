import { describe, it, expect } from 'vitest';
import {
  CreativeBrief,
  countRecognizedComponents,
  parseCreativeBrief,
} from '../../types/creativeBrief';

/**
 * Ответ внешнего чата в формате, который разбор понимает: строки-заголовки
 * (markdown / нумерация / маркеры), а не ключевые слова внутри абзаца.
 */
const CHAT_REPLY = `## Конфликт
Герой должен спасти город, но цена — его память.
## Механизм
Город платит временем за доступ к памяти.
## Правила
Нельзя вернуть чужое воспоминание.
## Цена
Каждый платит часами своей жизни.
## Игра
Игроки торгуются за чужие воспоминания.
## Арка героя
От циника к человеку, готовому жертвовать собой.
## Финал
Он забывает всех, но город помнит его имя.
## Поворотные события
1. Находит карту катакомб.
2. Союзник предаёт его.
## Сцены-крючки
- Пожар в порту.
- Письмо без подписи.
## Персонажи
- Ирис — картограф.
- Виктор — предатель.
## Локации
- Порт Кальвейн.`;

/** Имитация персиста: бриф уходит в JSON и читается обратно (как в хранилище книги). */
function roundTrip(brief: CreativeBrief): CreativeBrief {
  return JSON.parse(JSON.stringify(brief)) as CreativeBrief;
}

describe('creative brief persistence', () => {
  it('parses all components from a chat reply', () => {
    const brief = parseCreativeBrief(CHAT_REPLY);

    expect(countRecognizedComponents(brief)).toBe(11);
    expect(brief.mechanism).toContain('Город платит временем');
    expect(brief.rules).toContain('Нельзя вернуть чужое');
    expect(brief.cost).toContain('часами своей жизни');
    expect(brief.game).toContain('торгуются за чужие воспоминания');
    expect(brief.characters).toEqual(['Ирис — картограф.', 'Виктор — предатель.']);
    expect(brief.locations).toEqual(['Порт Кальвейн.']);
    expect(brief.parsedAt).toBeTypeOf('number');
  });

  it('keeps raw response, parsedAt and components through a JSON round-trip', () => {
    const parsed = parseCreativeBrief(CHAT_REPLY);
    const reloaded = roundTrip(parsed);

    expect(reloaded.raw).toBe(parsed.raw);
    expect(reloaded.parsedAt).toBe(parsed.parsedAt);
    expect(reloaded.conflict).toBe(parsed.conflict);
    expect(reloaded.mechanism).toBe(parsed.mechanism);
    expect(reloaded.rules).toBe(parsed.rules);
    expect(reloaded.cost).toBe(parsed.cost);
    expect(reloaded.game).toBe(parsed.game);
    expect(reloaded.arc).toBe(parsed.arc);
    expect(reloaded.finale).toBe(parsed.finale);
    expect(reloaded.turningPoints).toEqual(parsed.turningPoints);
    expect(reloaded.hooks).toEqual(parsed.hooks);
    expect(reloaded.characters).toEqual(parsed.characters);
    expect(reloaded.locations).toEqual(parsed.locations);
    // После перезагрузки бриф распознаётся ровно так же.
    expect(countRecognizedComponents(reloaded)).toBe(11);
  });

  it('returns an empty brief for empty input', () => {
    expect(parseCreativeBrief('   ')).toEqual({});
    expect(countRecognizedComponents(null)).toBe(0);
  });
});
