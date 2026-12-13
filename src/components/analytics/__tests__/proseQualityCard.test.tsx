import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProseQualityCard } from '../ProseQualityCard';
import { buildBookProseQualityReport } from '../../../utils/proseQuality';
import { NOVEL_CH1_EXCERPT } from '../../../utils/__tests__/fixtures/novelCh1';

describe('ProseQualityCard', () => {
  it('показывает симптомы главы 1 и частые повторы', () => {
    const report = buildBookProseQualityReport(
      [{ id: 'ch-1', title: 'Глава 1', text: NOVEL_CH1_EXCERPT }],
      { terms: ['продление на неопределённый срок'] }
    );
    const markup = renderToStaticMarkup(<ProseQualityCard report={report} />);

    expect(markup).toContain('data-testid="analytics-prose-quality"');
    expect(markup).toContain('Клише и повторы');
    expect(markup).toContain('Финал-клише');
    expect(markup).toContain('Термин без опоры');
  });

  it('без написанных глав объясняет, что проверка появится позже', () => {
    const markup = renderToStaticMarkup(
      <ProseQualityCard report={buildBookProseQualityReport([])} />
    );
    expect(markup).toContain('Напишите главы');
  });
});
