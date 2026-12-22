import React, { useEffect, useMemo, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { MAX_SCENE_VARIANTS, MAX_SCENE_VARIANT_CHARS } from '../../utils/sceneVariants';
import { splitSceneSegments } from '../../utils/chapterScenes';
import { diffWords, type DiffToken } from '../../utils/textDiff';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { showError, showSuccess } from '../../utils/toast';

/** Подсвеченный поток diff: левая колонка показывает удалённое, правая — добавленное. */
function DiffText({
  tokens,
  side,
}: {
  tokens: DiffToken[];
  side: 'before' | 'after';
}) {
  return (
    <div className="whitespace-pre-wrap break-words rounded-xl border border-zinc-200/80 bg-background p-3 font-serif text-xs leading-relaxed text-foreground dark:border-zinc-800">
      {tokens.map((token, index) => {
        if (side === 'before' && token.type === 'add') return null;
        if (side === 'after' && token.type === 'del') return null;
        const changed =
          (side === 'before' && token.type === 'del') ||
          (side === 'after' && token.type === 'add');
        return (
          <span
            key={index}
            className={
              changed
                ? side === 'before'
                  ? 'rounded bg-danger/15 px-0.5 text-danger'
                  : 'rounded bg-success/15 px-0.5 text-success'
                : undefined
            }
          >
            {token.text}
          </span>
        );
      })}
    </div>
  );
}

interface SceneVariantsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chapterId: string;
  sceneIndex: number;
}

/**
 * Варианты одной сцены: до 8 альтернативных текстов, сравнение всегда ровно
 * двух вариантов (текущий текст и выбранный вариант) и применение только по
 * явной кнопке. Глава при этом не копируется.
 */
export const SceneVariantsDialog: React.FC<SceneVariantsDialogProps> = ({
  open,
  onOpenChange,
  chapterId,
  sceneIndex,
}) => {
  const chapter = useBookStore(state =>
    state.currentBook?.chapters.find(item => item.id === chapterId) ?? null
  );
  const addSceneVariant = useBookStore(state => state.addSceneVariant);
  const updateSceneVariant = useBookStore(state => state.updateSceneVariant);
  const deleteSceneVariant = useBookStore(state => state.deleteSceneVariant);
  const applySceneVariant = useBookStore(state => state.applySceneVariant);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editText, setEditText] = useState('');
  const [compareId, setCompareId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setEditingId(null);
    setCompareId(null);
  }, [open, chapterId, sceneIndex]);

  const variants = chapter?.sceneVariants?.[sceneIndex] ?? [];
  const currentText = chapter
    ? (splitSceneSegments(chapter.content ?? '')[sceneIndex]?.text ?? '').trim()
    : '';
  const compareVariant = variants.find(variant => variant.id === compareId) ?? null;
  const comparisonTokens = useMemo(
    () => (compareVariant ? diffWords(currentText, compareVariant.text) : []),
    [currentText, compareVariant]
  );

  if (!open || !chapter) return null;

  const resetEdit = () => {
    setEditingId(null);
    setEditTitle('');
    setEditText('');
  };

  const beginEdit = (variant: { id: string; title: string; text: string }) => {
    setEditingId(variant.id);
    setEditTitle(variant.title);
    setEditText(variant.text);
    setCompareId(null);
  };

  const createVariant = () => {
    const result = addSceneVariant(chapterId, sceneIndex);
    if (!result.ok) {
      showError(result.error ?? 'Не удалось сохранить вариант');
      return;
    }
    showSuccess('Текущий текст сохранён как вариант');
  };

  const saveEdit = () => {
    if (!editingId) return;
    const result = updateSceneVariant(chapterId, sceneIndex, editingId, {
      title: editTitle,
      text: editText,
    });
    if (!result.ok) {
      showError(result.error ?? 'Не удалось сохранить вариант');
      return;
    }
    showSuccess('Вариант обновлён');
    resetEdit();
  };

  const removeVariant = (variantId: string) => {
    const result = deleteSceneVariant(chapterId, sceneIndex, variantId);
    if (!result.ok) {
      showError(result.error ?? 'Не удалось удалить вариант');
      return;
    }
    if (compareId === variantId) setCompareId(null);
    if (editingId === variantId) resetEdit();
    showSuccess('Вариант удалён');
  };

  const applyComparison = () => {
    if (!compareVariant) return;
    const result = applySceneVariant(chapterId, sceneIndex, compareVariant.id);
    if (!result.ok) {
      showError(result.error ?? 'Не удалось применить вариант');
      return;
    }
    showSuccess('Вариант применён — прежний текст сохранён в истории главы');
    onOpenChange(false);
  };

  if (compareVariant) {
    return (
      <ModalShell
        open={open}
        onOpenChange={onOpenChange}
        size="4xl"
        title={`Сравнение варианта сцены ${sceneIndex + 1}`}
        description="Слева — текущий текст, справа — выбранный вариант. Применение заменит текст сцены и создаст срез в истории главы."
        testId="scene-variants-compare"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCompareId(null)}>
              К списку вариантов
            </Button>
            <Button onClick={applyComparison} data-testid="scene-variant-apply">
              Применить вариант
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="flex flex-col gap-1 text-2xs text-muted-foreground">
            <span>Сравниваем с вариантом</span>
            <select
              value={compareVariant.id}
              onChange={event => setCompareId(event.target.value)}
              data-testid="scene-variant-compare-select"
              className="w-full max-w-md rounded-lg border border-border bg-background px-2 py-1.5 text-xs text-foreground"
            >
              {variants.map(variant => (
                <option key={variant.id} value={variant.id}>
                  {variant.title}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-testid="scene-variant-compare-grid">
            <div className="min-w-0 space-y-1.5">
              <h4 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                Текущий текст
              </h4>
              <DiffText tokens={comparisonTokens} side="before" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <h4 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                {compareVariant.title}
              </h4>
              <DiffText tokens={comparisonTokens} side="after" />
            </div>
          </div>
        </div>
      </ModalShell>
    );
  }

  if (editingId) {
    const textLength = editText.trim().length;
    return (
      <ModalShell
        open={open}
        onOpenChange={onOpenChange}
        size="3xl"
        title={`Редактирование варианта сцены ${sceneIndex + 1}`}
        description="Текст варианта хранится отдельно от главы и не попадает в контекст ИИ, пока вы не примените его."
        testId="scene-variant-editor"
        footer={
          <>
            <Button variant="ghost" onClick={resetEdit}>
              Отмена
            </Button>
            <Button onClick={saveEdit} data-testid="scene-variant-save">
              Сохранить вариант
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="space-y-1">
            <span className="text-xs font-medium text-foreground">Название варианта</span>
            <Input
              value={editTitle}
              onChange={event => setEditTitle(event.target.value)}
              placeholder="Например: тихий финал"
              data-testid="scene-variant-title"
              className="rounded-xl text-xs"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-foreground">Текст сцены</span>
            <Textarea
              value={editText}
              onChange={event => setEditText(event.target.value)}
              rows={12}
              data-testid="scene-variant-text"
              className="rounded-xl font-serif text-xs leading-relaxed"
            />
          </label>
          <p className="text-2xs text-muted-foreground">
            {textLength.toLocaleString('ru-RU')} из {MAX_SCENE_VARIANT_CHARS.toLocaleString('ru-RU')}{' '}
            знаков. Разрыв сцены «* * *» внутри варианта запрещён.
          </p>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="3xl"
      title={`Варианты сцены ${sceneIndex + 1}`}
      description={`Текущий текст остаётся в главе. Сохранённых вариантов: ${variants.length} из ${MAX_SCENE_VARIANTS}. Применение варианта создаёт срез в истории главы.`}
      testId="scene-variants-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Закрыть
          </Button>
          <Button
            onClick={createVariant}
            disabled={variants.length >= MAX_SCENE_VARIANTS || !currentText.trim()}
            data-testid="scene-variant-add"
          >
            Сохранить текущий текст как вариант
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-2.5 text-2xs leading-relaxed text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900/40">
          <span className="font-semibold text-foreground">Текущий текст:</span>{' '}
          {currentText.trim()
            ? currentText.slice(0, 260) + (currentText.length > 260 ? '…' : '')
            : 'сцена пуста'}
        </div>
        {variants.length === 0 ? (
          <p className="rounded-2xl bg-zinc-50 p-4 text-center text-xs text-muted-foreground dark:bg-zinc-900/50">
            Вариантов пока нет. Сохраните текущий текст сцены, затем отредактируйте копию как
            альтернативу.
          </p>
        ) : (
          <ol className="space-y-2">
            {variants.map(variant => (
              <li
                key={variant.id}
                data-testid={`scene-variant-${variant.id}`}
                className="rounded-xl border border-zinc-200/80 bg-background p-3 dark:border-zinc-800"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground">{variant.title}</div>
                    <div className="mt-0.5 text-2xs text-muted-foreground">
                      {new Date(variant.updatedAt ?? variant.createdAt).toLocaleString('ru-RU', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 rounded-lg px-2 text-2xs"
                      onClick={() => setCompareId(variant.id)}
                      data-testid={`scene-variant-compare-${variant.id}`}
                    >
                      Сравнить
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 rounded-lg px-2 text-2xs"
                      onClick={() => beginEdit(variant)}
                      data-testid={`scene-variant-edit-${variant.id}`}
                    >
                      Изменить
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 rounded-lg px-2 text-2xs text-danger"
                      onClick={() => removeVariant(variant.id)}
                      data-testid={`scene-variant-delete-${variant.id}`}
                    >
                      Удалить
                    </Button>
                  </div>
                </div>
                <p className="mt-2 line-clamp-3 whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                  {variant.text.slice(0, 280)}
                  {variant.text.length > 280 ? '…' : ''}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </ModalShell>
  );
};
