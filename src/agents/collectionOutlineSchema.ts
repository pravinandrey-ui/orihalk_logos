/**
 * Разбор структуры сборника от «Архитектора книги».
 *
 * Формат базового набора (`[{ title, plan }]`) не трогается: у сборника свой
 * контракт `{ stories: [{ title, theme, chapters: [{ title, plan }] }] }`, свой
 * парсер и своя деградация. Структурно `CollectionStoryOutline` совпадает с
 * `StoryOutlineInput` стора, поэтому передаётся в экшен без конвертации.
 */
import { z } from 'zod';
import { asString } from '../utils/jsonValue';
import { normalizeChapterTitle } from '../utils/chapterTitle';
import { fallbackStoryTitle } from '../utils/storyStructure';

export interface CollectionStoryOutline {
  title: string;
  theme?: string;
  chapters: Array<{ title: string; plan: string }>;
}

const CollectionOutlineSchema = z.object({
  stories: z
    .array(
      z.object({
        title: z.string().optional(),
        theme: z.string().optional(),
        chapters: z
          .array(
            z.object({
              title: z.string().optional(),
              plan: z.string().optional(),
            })
          )
          .optional(),
      })
    )
    .optional(),
});

interface CollectionOutlineLimits {
  storyCount: number;
  chaptersPerStory: number;
}

/** Резервный разбор: блоки текста, разделённые пустой строкой. */
function parseTextOutline(raw: string, limits: CollectionOutlineLimits): CollectionStoryOutline[] {
  const blocks = raw
    .split(/\n\s*\n/)
    .map(block => block.trim())
    .filter(Boolean);
  if (blocks.length === 0) return [];

  return blocks.slice(0, limits.storyCount).map((block, index) => {
    const lines = block.split('\n').map(line => line.trim()).filter(Boolean);
    const header = (lines[0] || '').replace(/^(?:рассказ\s*\d+|\d+[.)])\s*[:.—-]?\s*/i, '');
    const body = lines.slice(1).join('\n').trim();
    return {
      title: normalizeChapterTitle(header, fallbackStoryTitle(index + 1)),
      chapters: [{ title: '', plan: body }],
    };
  });
}

/**
 * Разбирает ответ архитектора. Всегда возвращает валидную структуру или пустой
 * массив (тогда вызывающий берёт заготовки): неверный JSON не ломает создание.
 */
export function parseCollectionOutline(
  raw: string,
  limits: CollectionOutlineLimits
): CollectionStoryOutline[] {
  const text = (raw || '').trim();
  if (!text) return [];

  try {
    const parsed = CollectionOutlineSchema.parse(JSON.parse(text));
    const stories = parsed.stories ?? [];
    const result: CollectionStoryOutline[] = [];
    for (const [index, story] of stories.slice(0, limits.storyCount).entries()) {
      const chapters = (story.chapters ?? []).slice(0, limits.chaptersPerStory);
      const normalized: Array<{ title: string; plan: string }> = chapters.map(
        (chapter, chapterIndex) => ({
          title: normalizeChapterTitle(
            asString(chapter.title),
            `Глава ${chapterIndex + 1}`
          ),
          plan: asString(chapter.plan).trim(),
        })
      );
      // Рассказ без глав не выбрасываем: одна заготовка сохраняет структуру.
      result.push({
        title: normalizeChapterTitle(asString(story.title), fallbackStoryTitle(index + 1)),
        ...(asString(story.theme).trim() ? { theme: asString(story.theme).trim() } : {}),
        chapters: normalized.length > 0 ? normalized : [{ title: '', plan: '' }],
      });
    }
    return result;
  } catch {
    /* переходим к текстовому разбору */
  }

  const textOutline = parseTextOutline(text, limits);
  // Мусорный ответ модели не должен подменять структуру одним «рассказом».
  return textOutline.length > 0 ? textOutline : [];
}
