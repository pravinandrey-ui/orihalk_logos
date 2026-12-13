import { describe, expect, it } from 'vitest';
import { CritiqueResultSchema } from '../schemas';

const BASE = {
  pacingScore: 7,
  dialogueScore: 7,
  emotionalImpactScore: 7,
};

describe('CritiqueResultSchema: жанровые проверки', () => {
  it('принимает нарушения с опорой и советом', () => {
    const parsed = CritiqueResultSchema.parse({
      ...BASE,
      genreFindings: [
        {
          check: 'улика появилась до разгадки',
          verdict: 'fail',
          evidence: 'Письмо найдено в финале.',
          suggestion: 'Показать письмо в главе 2.',
        },
      ],
    });
    expect(parsed.genreFindings?.[0]).toMatchObject({ verdict: 'fail' });
  });

  it('неизвестный вердикт трактуется как risk, пустые поля терпимы', () => {
    const parsed = CritiqueResultSchema.parse({
      ...BASE,
      genreFindings: [{ check: '', verdict: 'catastrophe' }],
    });
    expect(parsed.genreFindings?.[0].verdict).toBe('risk');
  });

  it('без поля старые ответы остаются валидными', () => {
    expect(CritiqueResultSchema.parse(BASE).genreFindings).toBeUndefined();
  });
});
