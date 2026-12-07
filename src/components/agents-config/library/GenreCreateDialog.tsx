import React, { useState } from 'react';
import { useLibraryStore } from '../../../stores/useLibraryStore';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { ModalShell } from '../../ui/modal-shell';
import { FileUp, Plus } from 'lucide-react';
import { showError, showSuccess } from '../../../utils/toast';

/**
 * Диалог «Добавить жанр»: одно поле + Enter.
 *
 * Раньше поле ввода жило прямо в тулбаре и съедало ширину поиска. Здесь же
 * помещается подсказка про канонизацию и второе действие — загрузка CSV/JSON
 * (уходит в `GenreEnrichmentDialog`, чтобы не дублировать мастер).
 */
export const GenreCreateDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRequestImport: () => void;
  /** Имена уже существующих жанров — для подсказки о дубле. */
  knownGenres: string[];
}> = ({ open, onOpenChange, onRequestImport, knownGenres }) => {
  const [draft, setDraft] = useState('');
  const addCustomGenre = useLibraryStore(state => state.addCustomGenre);

  const handleAdd = () => {
    const value = draft.trim();
    if (!value) return;
    const canonical = addCustomGenre(value);
    if (!canonical) {
      showError('Не удалось прочитать жанр');
      return;
    }
    setDraft('');
    onOpenChange(false);
    showSuccess(`Жанр «${canonical}» добавлен`);
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={next => {
        if (!next) setDraft('');
        onOpenChange(next);
      }}
      size="md"
      title="Добавить жанр"
      description="Свой жанр попадает в пикер жанров книги и в эту Библиотеку."
      footer={
        <>
          <Button
            variant="outline"
            onClick={() => {
              onOpenChange(false);
              onRequestImport();
            }}
            data-testid="library-genre-create-import"
            className="gap-1.5 rounded-xl text-xs"
          >
            <FileUp className="h-3.5 w-3.5" /> Загрузить CSV/JSON
          </Button>
          <Button
            onClick={handleAdd}
            disabled={!draft.trim()}
            data-testid="library-genre-create-submit"
            className="gap-1.5 rounded-xl text-xs"
          >
            <Plus className="h-3.5 w-3.5" /> Добавить
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <Label className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
          Название жанра
        </Label>
        <Input
          autoFocus
          data-testid="library-genre-create-name"
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            handleAdd();
          }}
          placeholder="Например: Кибер-нуар"
          className="h-9 rounded-xl text-xs"
        />
        <p className="text-2xs leading-snug text-muted-foreground">
          Название канонизируется по справочнику синонимов: «Постмодерн» станет
          «Постмодернизм». Сейчас в списке {knownGenres.length} жанров.
        </p>
      </div>
    </ModalShell>
  );
};
