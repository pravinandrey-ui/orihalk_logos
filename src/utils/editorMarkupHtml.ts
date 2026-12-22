/**
 * Разметка → HTML: единственная сборка для выгрузки глав.
 *
 * Текст экранируется, маркеры превращаются в теги, иллюстрации — в `figure` с
 * честной пометкой о потере файла, сноски — в `<aside>` в конце главы.
 *
 * Блоки и строчные фрагменты разбирает `utils/markupBlocks.ts` — тот же разбор,
 * что у FB2 и EPUB: форматы не должны понимать одну разметку по-разному.
 * Модуль листовой: зависит только от `markupBlocks`, `editorMarkupImages` и
 * `footnotes`, поэтому баррель может его реэкспортировать без цикла.
 */
import { removeFootnotes, type Footnote } from './footnotes';
import { IMAGE_LOST_NOTE, type ImageMarker } from './editorMarkupImages';
import { parseMarkupBlocks, parseInlineRuns, type InlineRun, type MarkupBlock } from './markupBlocks';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** Тег для каждой строчной марки: `<em>`, `<strong>`, `<u>`, `<span class="system">`. */
const STYLE_TAGS: Record<string, (inner: string) => string> = {
  bold: inner => `<strong>${inner}</strong>`,
  italic: inner => `<em>${inner}</em>`,
  underline: inner => `<u>${inner}</u>`,
  system: inner => `<span class="system">${inner}</span>`,
};

/**
 * Строчные фрагменты → теги HTML.
 *
 * Метка сноски превращается в ссылку на приложение главы: в HTML-выгрузке
 * сноски стоят в `<aside>` в конце главы, а `#fn-N` ведёт к нужной строке.
 */
function inlineRunsToHtml(runs: InlineRun[], footnoteOffset = 0): string {
  return runs
    .map(run => {
      if (run.kind === 'footnote') {
        // Нумерация в главе своя, а id в общем HTML-документе обязан быть
        // уникальным: сдвигаем на число сносок предыдущих глав.
        const number = run.number + footnoteOffset;
        return `<sup class="footnote-ref"><a href="#fn-${number}" id="fnref-${number}">${number}</a></sup>`;
      }
      // Марки оборачиваются от внутренней к внешней: `['bold','italic']` — это
      // `<strong><em>…</em></strong>`.
      return run.styles.reduceRight(
        (inner, style) => (STYLE_TAGS[style] ?? (value => value))(inner),
        escapeHtml(run.text)
      );
    })
    .join('');
}

/** Приложение сносок главы — общее для HTML-выгрузки и выгрузки в файлы. */
export function footnotesAsideHtml(footnotes: Footnote[], footnoteOffset = 0): string {
  if (footnotes.length === 0) return '';
  const items = footnotes
    .map(footnote => {
      const number = footnote.number + footnoteOffset;
      return (
        `<li id="fn-${number}">${inlineRunsToHtml(parseInlineRuns(footnote.text), footnoteOffset)}` +
        ` <a class="footnote-back" href="#fnref-${number}" aria-label="К метке">↩</a></li>`
      );
    })
    .join('');
  return `<aside class="footnotes"><ol>${items}</ol></aside>`;
}

/** Контекст HTML-сборки: чем рисовать иллюстрации и показывать ли сноски. */
export interface HtmlMarkupContext {
  /**
   * Резолвер картинки: id вложения → `data:`-URI. Без него (или если файл
   * потерян) HTML сохраняет подпись и честную пометку о потере — лучше, чем
   * пустая дырка в тексте.
   */
  resolveImage?: (assetId: string) => string | undefined;
  /** `false` — выгрузка без сносок (выбор автора при печати/PDF). */
  includeFootnotes?: boolean;
}

/** `figure` с картинкой (или пометкой о потере) и подписью. */
function imageHtml(marker: ImageMarker, ctx?: HtmlMarkupContext): string {
  const src = ctx?.resolveImage?.(marker.assetId);
  const caption = marker.caption
    ? `<figcaption>${inlineRunsToHtml(parseInlineRuns(marker.caption))}</figcaption>`
    : '';
  if (!src) {
    return [
      '<figure class="chapter-figure chapter-figure--lost">',
      `<div class="chapter-figure__lost">${escapeHtml(IMAGE_LOST_NOTE)}</div>`,
      caption,
      '</figure>',
    ].join('');
  }
  return [
    '<figure class="chapter-figure">',
    `<img src="${escapeHtml(src)}" alt="${escapeHtml(marker.caption)}" loading="lazy" />`,
    caption,
    '</figure>',
  ].join('');
}

/** Один блок разметки → HTML. */
function blockToHtml(block: MarkupBlock, ctx: HtmlMarkupContext | undefined, offset: number): string {
  switch (block.kind) {
    case 'paragraph':
      return `<p>${block.lines.map(line => inlineRunsToHtml(line, offset)).join('<br/>')}</p>`;
    case 'quote':
      return `<blockquote>${block.lines
        .map(line => inlineRunsToHtml(line, offset))
        .join('<br/>')}</blockquote>`;
    case 'list':
      return `<ul>${block.items
        .map(item => `<li>${inlineRunsToHtml(item, offset)}</li>`)
        .join('')}</ul>`;
    case 'scene':
      return '<hr class="scene-break" />';
    case 'system':
      return `<p class="system">${inlineRunsToHtml(block.runs, offset)}</p>`;
    case 'image':
      return imageHtml(block.marker, ctx);
  }
}

/**
 * HTML главы из размеченного текста: абзацы по строкам, цитаты — `blockquote`,
 * строка целиком из `[[…]]` — `p.system`, маркер иллюстрации — `figure`.
 * Текст экранируется, разметка превращается в теги, а не остаётся звёздочками.
 */
export function editorMarkupToHtml(
  text: string | null | undefined,
  ctx?: HtmlMarkupContext,
  footnoteOffset = 0
): string {
  if (!text) return '';
  if (ctx?.includeFootnotes === false) {
    const plain = removeFootnotes(text);
    const parsed = parseMarkupBlocks(plain);
    return parsed.blocks.map(block => blockToHtml(block, ctx, 0)).join('\n');
  }
  const parsed = parseMarkupBlocks(text);
  const out = parsed.blocks.map(block => blockToHtml(block, ctx, footnoteOffset));
  const aside = footnotesAsideHtml(parsed.footnotes, footnoteOffset);
  if (aside) out.push(aside);
  return out.join('\n');
}
