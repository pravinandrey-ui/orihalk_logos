import { describe, it, expect } from 'vitest';
import { parsePdf } from '../manuscriptImport/parsePdf';
import { detectFormat, IMPORT_ACCEPT } from '../manuscriptImport/detectFormat';

/** Минимальный PDF с текстовым слоем: одна страница и строка ASCII. */
function minimalPdf(text: string): ArrayBuffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    (() => {
      const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
      return `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    })(),
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out).buffer as ArrayBuffer;
}

describe('parsePdf', () => {
  it('извлекает текст с текстового слоя и предупреждает о вёрстке', async () => {
    const buffer = minimalPdf('Chapter One');
    const manuscript = await parsePdf(buffer, { fileName: 'book.pdf', bytes: buffer.byteLength });

    expect(manuscript.format).toBe('pdf');
    expect(manuscript.chapters.length).toBeGreaterThan(0);
    expect(manuscript.chapters.map(chapter => chapter.text).join(' ')).toContain('Chapter One');
    expect(manuscript.warnings.some(item => item.code === 'unsupported-content')).toBe(true);
  });

  it('понимает расширение и accept', () => {
    expect(detectFormat('book.pdf')).toBe('pdf');
    expect(IMPORT_ACCEPT).toContain('.pdf');
  });

  it('отклоняет повреждённый PDF понятной ошибкой', async () => {
    const broken = new TextEncoder().encode('not a pdf').buffer as ArrayBuffer;
    await expect(
      parsePdf(broken, { fileName: 'book.pdf', bytes: broken.byteLength })
    ).rejects.toMatchObject({ code: 'pdf-broken' });
  });
});
