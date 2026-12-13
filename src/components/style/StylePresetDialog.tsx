import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import {
  AuthorStylePreset,
  AuthorStylePresetSchema,
  type StyleOperators,
} from '../../data/schemas';
import { useLibraryStore } from '../../stores/useLibraryStore';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { ModalShell } from '../ui/modal-shell';
import { StyleOperatorsEditor } from './StyleOperatorTable';
import { emptyStyleOperators } from './styleOperators';
import { showSuccess } from '../../utils/toast';

interface PresetDraft {
  name: string;
  genre: string;
  style: StyleOperators;
}

const emptyPresetDraft = (): PresetDraft => ({ name: '', genre: '', style: emptyStyleOperators() });

export interface StylePresetDialogProps {
  /** Пресет для правки; `null` — создание нового. */
  preset: AuthorStylePreset | null;
  onClose: () => void;
  /**
   * Колбэк после сохранения. Мастер книги добавляет свежий пресет в комбинацию
   * стилей сразу, чтобы автор не искал его повторно в каталоге.
   */
  onSaved?: (preset: AuthorStylePreset) => void;
  /** Скрыть кнопку «Создать» в подвале (режим «только создание» не нужен). */
  submitLabel?: string;
}

/**
 * Диалог пресета стиля — **общий** для Библиотеки и мастера книги.
 *
 * Пресет — стиль без привязки к автору: набор операторов, образец и
 * антипаттерны. Вход один: и создание, и правка (в Библиотеке, в мастере книги,
 * в композере стиля) идут через этот диалог, с одинаковой валидацией
 * (`AuthorStylePresetSchema`), одинаковым редактором операторов и одинаковыми
 * тостами.
 */
export const StylePresetDialog: React.FC<StylePresetDialogProps> = ({
  preset,
  onClose,
  onSaved,
  submitLabel,
}) => {
  const addPreset = useLibraryStore(state => state.addPreset);
  const updatePreset = useLibraryStore(state => state.updatePreset);

  const [draft, setDraft] = useState<PresetDraft>(() =>
    preset
      ? { name: preset.name, genre: preset.genre ?? '', style: { ...preset.style } }
      : emptyPresetDraft()
  );
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = () => {
    const candidate = {
      id: preset?.id ?? 'preset_draft',
      name: draft.name.trim(),
      genre: draft.genre.trim() || undefined,
      style: {
        ...draft.style,
        antiPatterns: draft.style.antiPatterns.map(item => item.trim()).filter(Boolean),
      },
    };

    const parsed = AuthorStylePresetSchema.safeParse(candidate);
    if (!parsed.success) {
      setError(
        parsed.error.issues
          .map(issue => `${issue.path.join('.') || 'пресет'} — ${issue.message}`)
          .slice(0, 3)
          .join('; ')
      );
      return;
    }

    const payload: Omit<AuthorStylePreset, 'id'> = {
      name: parsed.data.name,
      genre: parsed.data.genre,
      style: parsed.data.style,
    };

    if (preset) {
      updatePreset(preset.id, payload);
      showSuccess(`Пресет «${payload.name}» обновлён`);
      onSaved?.({ ...payload, id: preset.id });
    } else {
      const created = addPreset(payload);
      showSuccess(`Пресет «${payload.name}» создан`);
      onSaved?.(created);
    }
    onClose();
  };

  return (
    <ModalShell
      open
      onOpenChange={next => !next && onClose()}
      size="3xl"
      title={preset ? `Пресет «${preset.name}»` : 'Новый пресет стиля'}
      description="Стиль без привязки к автору: применяется к книге как синтетический профиль с весом влияния."
      footer={
        <>
          <Button variant="outline" onClick={onClose} className="rounded-xl text-xs">
            Отмена
          </Button>
          <Button
            onClick={handleSubmit}
            data-testid="style-preset-submit"
            className="gap-1.5 rounded-xl bg-primary text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-3.5 w-3.5" /> {submitLabel ?? (preset ? 'Сохранить' : 'Создать пресет')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="rounded-xl border border-danger/25 bg-danger/10 p-3 text-xs text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger">
            Проверьте пресет: {error}
          </div>
        )}

        {preset && (
          <p className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-2xs leading-snug text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900">
            Книга хранит снимок манеры: правка пресета обновит Библиотеку, но не текст
            профиля у книг, где он уже выбран. Чтобы применить правку, выберите манеру
            в книге заново.
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
              Название пресета
            </Label>
            <Input
              value={draft.name}
              onChange={e => setDraft({ ...draft, name: e.target.value })}
              placeholder="Например: Сухой нуар"
              data-testid="style-preset-name"
              className="h-9 rounded-xl text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
              Жанр-подсказка (опционально)
            </Label>
            <Input
              value={draft.genre}
              onChange={e => setDraft({ ...draft, genre: e.target.value })}
              placeholder="Триллер / Детектив"
              className="h-9 rounded-xl text-xs"
            />
          </div>
        </div>

        <StyleOperatorsEditor value={draft.style} onChange={style => setDraft({ ...draft, style })} />
      </div>
    </ModalShell>
  );
};
