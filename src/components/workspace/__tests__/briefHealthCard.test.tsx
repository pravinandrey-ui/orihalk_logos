import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { BriefHealthCard } from '../BriefHealthCard';
import { parseCreativeBrief } from '../../../types/creativeBrief';

describe('BriefHealthCard', () => {
  it('без брифа предупреждает о клише архитектора', () => {
    const markup = renderToStaticMarkup(<BriefHealthCard brief={null} />);
    expect(markup).toContain('data-testid="brief-health"');
    expect(markup).toContain('архитектор заполнит механизм, цену и игру');
  });

  it('показывает красную зону, если механизм/правила/цена/игра пусты', () => {
    const brief = parseCreativeBrief('## КОНФЛИКТ\nМесть за отца.');
    const markup = renderToStaticMarkup(<BriefHealthCard brief={brief} />);
    expect(markup).toContain('Здоровье брифа');
    expect(markup).toContain('Механизм мира');
    expect(markup).toContain('Правила и запреты');
    expect(markup).toContain('Цена');
    expect(markup).toContain('Игра');
  });

  it('красная зона заполнена — спокойное подтверждение', () => {
    const brief = parseCreativeBrief(
      [
        '## КОНФЛИКТ',
        'Месть за отца.',
        '## МЕХАНИЗМ',
        'Город платит временем.',
        '## ПРАВИЛА',
        'Нельзя вернуть чужое.',
        '## ЦЕНА',
        'Платит часами жизни.',
        '## ИГРА',
        'Торг за воспоминания.',
        '## ФИНАЛ',
        'Герой выбирает забыть брата и теряет его имя.',
      ].join('\n')
    );
    const markup = renderToStaticMarkup(<BriefHealthCard brief={brief} />);
    expect(markup).toContain('Красная зона заполнена');
    expect(markup).not.toContain('Не хватает:');
  });
});
