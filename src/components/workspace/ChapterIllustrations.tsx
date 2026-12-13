import React, { useMemo, useState } from 'react';
import { Image as ImageIcon, Pencil, Trash2, Crosshair, Eraser } from 'lucide-react';
import { useBookStore } from '../../stores/useBookStore';
import { useBookAssets } from '../../hooks/useAsset';
import { Button } from '../ui/button';
import { EmptyRow } from '../ui/empty-row';
import { Input } from '../ui/input';
import { cn } from '@/lib/utils';
import { assetDataUri } from '../../types/cover';
import { formatImageMarker, parseImageMarker } from '../../utils/editorMarkup';
import { removeAsset } from '../../utils/storage/assetStore';
import { emitAppCommand } from '../../utils/commandBus';
import { formatImageSize } from '../../utils/imageIngest';

/** Маркеры одной главы: id вложения и подпись, в порядке появления. */
function chapterMarkers(content: string | undefined): Array<{ assetId: string; caption: string }> {
  if (!content) return [];
  const markers: Array<{ assetId: string; caption: string }> = [];
  for (const line of content.split('\n')) {
    const marker = parseImageMarker(line);
    if (marker) markers.push(marker);
  }
  return markers;
}

/** Переписать маркеры главы: одна точка правки текста в этом компоненте. */
function rewriteMarkers(
  content: string,
  rewrite: (assetId: string, caption: string) => string | null
): string {
  const lines: string[] = [];
  for (const line of content.split('\n')) {
    const marker = parseImageMarker(line);
    if (!marker) {
      lines.push(line);
      continue;
    }
    const next = rewrite(marker.assetId, marker.caption);
    if (next) lines.push(next);
  }
  return lines.join('\n');
}

/**
 * Содержимое диалога «Иллюстрации главы» (меню «…» строки рабочей зоны).
 *
 * Показывает **только то, что реально стоит в тексте этой главы**: список
 * собирается по маркерам, а не по хранилищу, поэтому «удалить из панели» и
 * «удалить из текста» — одно действие, а не два расходящихся.
 *
 * Отдельной строкой живут сироты — вложения, на которые не ссылается ни одна
 * глава (маркер удалили руками, файл остался). Их видно и можно почистить:
 * иначе хранилище тихо пухнет картинками, которых нет в книге.
 *
 * В полосе разделов справа иллюстраций нет: это редкое книжное действие, и
 * отдельная колонка 288px ему не полагается. Вставка картинки осталась в панели
 * форматирования и в тексте.
 */
export const ChapterIllustrations: React.FC = () => {
  const currentBook = useBookStore(state => state.currentBook);
  const activeChapterId = useBookStore(state => state.activeChapterId);
  const updateChapterContent = useBookStore(state => state.updateChapterContent);
  const assets = useBookAssets(currentBook?.id ?? null, 'illustration');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const chapter = useMemo(() => {
    if (!currentBook) return null;
    return (
      currentBook.chapters.find(item => item.id === activeChapterId) ??
      currentBook.chapters[0] ??
      null
    );
  }, [currentBook, activeChapterId]);

  const markers = useMemo(() => chapterMarkers(chapter?.content), [chapter?.content]);
  const byId = useMemo(() => new Map(assets.map(asset => [asset.id, asset])), [assets]);

  const usedAnywhere = useMemo(() => {
    const used = new Set<string>();
    if (!currentBook) return used;
    for (const item of currentBook.chapters) {
      for (const marker of chapterMarkers(item.content)) used.add(marker.assetId);
    }
    return used;
  }, [currentBook]);

  const orphans = useMemo(() => assets.filter(asset => !usedAnywhere.has(asset.id)), [assets, usedAnywhere]);

  if (!currentBook || !chapter) return null;

  const saveCaption = (assetId: string, caption: string) => {
    const next = rewriteMarkers(chapter.content ?? '', (id, current) =>
      id === assetId ? formatImageMarker(id, caption) : formatImageMarker(id, current)
    );
    if (next !== chapter.content) updateChapterContent(chapter.id, next);
    setEditingId(null);
    setDraft('');
  };

  const removeFromChapter = (assetId: string) => {
    const content = chapter.content ?? '';
    const next = rewriteMarkers(content, (id, caption) =>
      id === assetId ? null : formatImageMarker(id, caption)
    );
    if (next !== content) updateChapterContent(chapter.id, next);
    // Файл удаляем только если он больше нигде не нужен: одна иллюстрация может
    // стоять в двух главах, и «удалить здесь» не должно ломать вторую.
    const stillUsed = currentBook.chapters.some(
      item => item.id !== chapter.id && chapterMarkers(item.content).some(m => m.assetId === assetId)
    );
    if (!stillUsed) void removeAsset(currentBook.id, assetId);
  };

  const clearOrphans = () => {
    for (const asset of orphans) void removeAsset(currentBook.id, asset.id);
  };

  const startEdit = (assetId: string, caption: string) => {
    setEditingId(assetId);
    setDraft(caption);
  };

  return (
    <section data-testid="chapter-illustrations" className="space-y-2">
      {/* Заголовок даёт диалог: второй «Иллюстрации главы» в теле был бы дублем
          одного факта. */}
      <div>
      {markers.length === 0 ? (
        // Пустое состояние — строка: подсказка «где взять картинку» сказана
        // словами, а не висела в `title` (на тач-указателе его не прочесть).
        <EmptyRow icon={ImageIcon} testId="chapter-illustrations-add">
          Иллюстрации (0) · вставка кнопкой «Иллюстрация» в панели текста
        </EmptyRow>
      ) : (
        <ul className="space-y-2">
          {markers.map((marker, index) => {
            const asset = byId.get(marker.assetId);
            const editing = editingId === marker.assetId;
            return (
              <li
                key={`${marker.assetId}-${index}`}
                className="flex gap-2.5 rounded-xl bg-zinc-50 p-2 dark:bg-zinc-800/40"
              >
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-zinc-200/70 dark:bg-zinc-800">
                  {asset ? (
                    <img
                      src={assetDataUri(asset)}
                      alt={marker.caption || 'Иллюстрация'}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-2xs leading-tight text-muted-foreground">
                      файл
                      <br />
                      потерян
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  {editing ? (
                    <Input
                      autoFocus
                      value={draft}
                      placeholder="Подпись под иллюстрацией"
                      data-testid="illustration-caption-input"
                      onChange={event => setDraft(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === 'Enter') saveCaption(marker.assetId, draft);
                        if (event.key === 'Escape') setEditingId(null);
                      }}
                      onBlur={() => saveCaption(marker.assetId, draft)}
                      className="h-7 rounded-lg px-2 text-xs"
                    />
                  ) : (
                    <p className="truncate text-xs text-zinc-700 dark:text-zinc-300">
                      {marker.caption || 'Без подписи'}
                    </p>
                  )}
                  <p className="text-2xs text-muted-foreground">
                    {asset ? formatImageSize(asset.sizeBytes) : 'Иллюстрация потеряна'}
                  </p>
                  <div className="flex flex-wrap items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid="illustration-focus"
                      onClick={() => emitAppCommand({ type: 'focus-illustration', assetId: marker.assetId })}
                      className="h-6 gap-1 rounded-md px-1.5 text-2xs text-muted-foreground"
                    >
                      <Crosshair className="h-3 w-3" />К тексту
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid="illustration-caption"
                      onClick={() => startEdit(marker.assetId, marker.caption)}
                      className="h-6 gap-1 rounded-md px-1.5 text-2xs text-muted-foreground"
                    >
                      <Pencil className="h-3 w-3" />
                      Подпись
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid="illustration-remove"
                      onClick={() => removeFromChapter(marker.assetId)}
                      className="h-6 gap-1 rounded-md px-1.5 text-2xs text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3 w-3" />
                      Удалить
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {orphans.length > 0 && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-zinc-50 px-3 py-2 text-2xs text-muted-foreground dark:bg-zinc-800/40">
          <span className="min-w-0 flex-1 truncate">
            Не используется ни одной главой: {orphans.length}
          </span>
          <Button
            size="sm"
            variant="ghost"
            data-testid="illustration-clear-orphans"
            onClick={clearOrphans}
            className={cn('h-6 shrink-0 gap-1 rounded-md px-1.5 text-2xs text-muted-foreground')}
          >
            <Eraser className="h-3 w-3" />
            Очистить
          </Button>
        </div>
      )}
      </div>
    </section>
  );
};
