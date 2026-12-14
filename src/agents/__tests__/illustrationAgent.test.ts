import { describe, expect, it } from 'vitest';
import { makeBook } from '../../test/factories';
import { buildIllustrationArtistUserPrompt } from '../runner/illustrationAgent';

describe('buildIllustrationArtistUserPrompt', () => {
  it('передаёт книгу, субъект и имена мира', () => {
    const book = makeBook({
      title: 'Архив',
      genre: 'Научная фантастика',
      entities: {
        characters: [{ id: 'c1', name: 'Громов', description: 'Инженер.', status: 'active' }],
        locations: [{ id: 'l1', name: 'Бункер', description: 'Зал.', status: 'active' }],
        items: [],
        plotLines: [],
      },
    });
    const prompt = buildIllustrationArtistUserPrompt(book, {
      kind: 'character',
      id: 'c1',
      name: 'Громов',
      brief: 'Инженер у пульта.',
    });
    expect(prompt).toContain('«Архив»');
    expect(prompt).toContain('Громов');
    expect(prompt).toContain('Инженер у пульта');
    expect(prompt).toContain('Бункер');
    expect(prompt).toContain('верни JSON');
  });
});
