import { describe, it, expect } from 'vitest';
import { parseOdt } from '../manuscriptImport/parseOdt';
import { detectFormat, detectZipFormat, IMPORT_ACCEPT } from '../manuscriptImport/detectFormat';
import { buildZip } from '../zip';

const encoder = new TextEncoder();

function zipBuffer(files: Array<{ name: string; text: string }>): ArrayBuffer {
  const bytes = buildZip(
    files.map(file => ({ name: file.name, data: encoder.encode(file.text) }))
  );
  return bytes.buffer as ArrayBuffer;
}

function odtBuffer(contentXml: string, metaXml = ''): ArrayBuffer {
  return zipBuffer([
    { name: 'mimetype', text: 'application/vnd.oasis.opendocument.text' },
    { name: 'content.xml', text: contentXml },
    ...(metaXml ? [{ name: 'meta.xml', text: metaXml }] : []),
  ]);
}

describe('parseOdt', () => {
  it('читает заголовки и абзацы, сохраняет пробелы и метаданные', async () => {
    const content = `<?xml version="1.0"?>
<office:document-content xmlns:office="urn:oasis" xmlns:text="urn:oasis" xmlns:table="urn:oasis">
<office:body><office:text>
<text:h text:outline-level="1">Глава первая</text:h>
<text:p>Первый <text:span>абзац</text:span>.<text:s text:c="2"/>Конец.</text:p>
<text:h text:outline-level="2">Часть вторая</text:h>
<text:p>Текст второй части.</text:p>
</office:text></office:body></office:document-content>`;
    const meta = `<?xml version="1.0"?><office:document-meta xmlns:dc="dc" xmlns:meta="meta"><office:meta><dc:title>Тихий город</dc:title><meta:initial-creator>Анна</meta:initial-creator></office:meta></office:document-meta>`;
    const manuscript = await parseOdt(odtBuffer(content, meta), {
      fileName: 'книга.odt',
      bytes: content.length,
    });

    expect(manuscript.format).toBe('odt');
    expect(manuscript.suggestedTitle).toBe('Тихий город');
    expect(manuscript.suggestedAuthor).toBe('Анна');
    expect(manuscript.chapters).toHaveLength(2);
    expect(manuscript.chapters[0].title).toContain('Глава первая');
    expect(manuscript.chapters[0].text).toContain('Первый абзац. Конец.');
    expect(manuscript.chapters[1].title).toContain('Часть вторая');
  });

  it('предупреждает о картинках, таблицах и сносках', async () => {
    const content = `<office:document-content xmlns:office="urn:oasis" xmlns:text="urn:oasis" xmlns:draw="urn:oasis" xmlns:table="urn:oasis"><office:body><office:text>
      <text:p>Текст</text:p><draw:frame/><table:table/><text:note>сноска</text:note>
    </office:text></office:body></office:document-content>`;
    const manuscript = await parseOdt(odtBuffer(content), {
      fileName: 'книга.odt',
      bytes: content.length,
    });
    expect(manuscript.warnings.filter(item => item.code === 'unsupported-content').length).toBeGreaterThanOrEqual(3);
  });

  it('понимает расширение, accept и ZIP без расширения', async () => {
    expect(detectFormat('книга.odt')).toBe('odt');
    expect(IMPORT_ACCEPT).toContain('.odt');
    await expect(detectZipFormat(odtBuffer('<content/>'))).resolves.toBe('odt');
  });

  it('отклоняет повреждённый архив', async () => {
    const broken = new Uint8Array([1, 2, 3, 4]).buffer;
    await expect(parseOdt(broken, { fileName: 'книга.odt', bytes: 4 })).rejects.toMatchObject({
      code: 'odt-broken',
    });
  });
});
