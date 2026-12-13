import React, { useMemo, useState } from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import { ModalShell } from '../../ui/modal-shell';
import { Button } from '../../ui/button';
import { Badge } from '../../ui/badge';
import { useLibraryStore } from '../../../stores/useLibraryStore';
import { parseGenreEnrichment } from '../../../utils/genreEnrichment';
import { orientsLabel } from '../../../utils/pluralize';
import { showError, showSuccess } from '../../../utils/toast';

const PLACEHOLDER = `genre,description,landmarks,family
Детектив,"Город, тело, тайна и сыщик, который не может уйти",тело в первой главе; ложная развязка; разоблачение в финале,Криминальная проза`;

/**
 * Импорт обогащения жанров из CSV/JSON.
 *
 * Восполняет утрату CSV-онтологии: описания и ориентиры можно загрузить таблицей,
 * не гоняя каждый жанр через ИИ. Разбор локальный (`parseGenreEnrichment`), поэтому
 * предпросмотр показывает ровно то, что попадёт в `genreDetails` оверлея.
 */
export const GenreEnrichmentDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Жанры, которых нет в текущем списке — из них создаются свои. */
  knownGenres: string[];
}> = ({ open, onOpenChange, knownGenres }) => {
  const setGenreDetails = useLibraryStore(state => state.setGenreDetails);
  const addCustomGenreWithDetails = useLibraryStore(state => state.addCustomGenreWithDetails);

  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);

  const parsed = useMemo(() => parseGenreEnrichment(text), [text]);
  const known = useMemo(
    () => new Set(knownGenres.map(genre => genre.toLowerCase())),
    [knownGenres]
  );

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const content = await file.text();
      setText(content);
      setFileName(file.name);
    } catch (e) {
      showError((e as Error).message || 'Не удалось прочитать файл');
    }
  };

  const handleApply = () => {
    if (parsed.items.length === 0) {
      showError('Нечего применять: разбор не дал ни одной записи');
      return;
    }
    let created = 0;
    for (const item of parsed.items) {
      if (known.has(item.genre.toLowerCase())) {
        setGenreDetails(item.genre, item.detail);
      } else {
        addCustomGenreWithDetails(item.genre, item.detail);
        created += 1;
      }
    }
    showSuccess(
      created > 0
        ? `Обогащено жанров: ${parsed.items.length} (создано своих: ${created})`
        : `Обогащено жанров: ${parsed.items.length}`
    );
    setText('');
    setFileName(null);
    onOpenChange(false);
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="3xl"
      title="Обогащение жанров (CSV/JSON)"
      description="Загрузите таблицу с описанием и ориентирами — они попадут в карточки жанров и в промпты генерации."
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
            Отмена
          </Button>
          <Button
            onClick={handleApply}
            disabled={parsed.items.length === 0}
            data-testid="genre-enrichment-apply"
            className="gap-1.5 rounded-xl bg-primary text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            {parsed.items.length === 0 ? (
              <Loader2 className="h-3.5 w-3.5" />
            ) : (
              <FileUp className="h-3.5 w-3.5" />
            )}
            Применить ({parsed.items.length})
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="file"
            accept=".csv,.json,text/csv,application/json"
            data-testid="genre-enrichment-file"
            onChange={e => void handleFile(e.target.files?.[0])}
            className="block w-full cursor-pointer rounded-xl border border-dashed border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-600 file:mr-2 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-2 file:py-1 file:text-xs dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:file:bg-zinc-800"
          />
          {fileName && <Badge variant="outline" className="rounded-lg text-2xs">{fileName}</Badge>}
        </div>

        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          rows={8}
          spellCheck={false}
          placeholder={PLACEHOLDER}
          data-testid="genre-enrichment-text"
          className="w-full rounded-2xl border border-zinc-200 bg-white p-3 font-mono text-2xs text-zinc-700 outline-none focus:border-primary/40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
        />

        {parsed.items.length > 0 && (
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800">
            <p className="border-b border-zinc-100 px-3 py-2 text-2xs font-semibold text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
              Будет обогащено: {parsed.items.length}
            </p>
            <div className="max-h-40 overflow-y-auto">
              {parsed.items.map(item => (
                <div
                  key={item.genre}
                  className="flex items-center justify-between gap-2 border-b border-zinc-100 px-3 py-1.5 text-2xs last:border-b-0 dark:border-zinc-800/70"
                >
                  <span className="truncate text-zinc-700 dark:text-zinc-200">
                    {item.genre}
                    {!known.has(item.genre.toLowerCase()) && (
                      <span className="ml-1.5 text-primary dark:text-primary">свой</span>
                    )}
                  </span>
                  <span className="shrink-0 text-muted-foreground">
                    {item.detail.family ?? ''} {orientsLabel(item.detail.landmarks?.length ?? 0)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {parsed.rejected.length > 0 && (
          <div className="rounded-2xl border border-warning/25 bg-warning/10 px-3 py-2 text-2xs text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning">
            <p className="font-semibold">Пропущено: {parsed.rejected.length}</p>
            <ul className="mt-1 list-inside list-disc space-y-0.5">
              {parsed.rejected.slice(0, 5).map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </ModalShell>
  );
};
