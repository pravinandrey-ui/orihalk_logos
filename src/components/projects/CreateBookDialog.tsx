// icon-allow-file: карта типов произведения осознанно повторяет глиф книги для романа и повести
import React, { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  AI_ADAPT,
  BIBLE,
  DETAILS,
  STYLE_INSTRUCTION,
  SUMMARY,
  WRITING,
} from '../icons/semantics';
import { BOOK_FORM_LABELS, BOOK_FORMS } from '../../data/workTypes';
import type { BookForm } from '../../types/book';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { WizardOptionSegments } from './wizard/WizardOptionSegments';
import { selectableCardClass } from '../ui/selection';
import { cn } from '@/lib/utils';

const FORM_ICONS: Record<BookForm, LucideIcon> = {
  novel: BIBLE,
  novella: BIBLE,
  story: WRITING,
  collection: DETAILS,
  other: SUMMARY,
};

/**
 * Первый шаг создания книги: быстрый старт или мастер.
 *
 * Быстрый старт — название и тип в одно нажатие: книга с первой пустой главой
 * создаётся сразу. Мастер открывает настройку под выбранный режим письма.
 * Выбор способа оформлен плитками, как выбор темы при первом запуске.
 */
export const CreateBookDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultForm: BookForm;
  onQuickCreate: (title: string, form: BookForm) => void;
  onOpenWizard: (form: BookForm) => void;
}> = ({ open, onOpenChange, defaultForm, onQuickCreate, onOpenWizard }) => {
  const [mode, setMode] = useState<'quick' | 'wizard'>('quick');
  const [title, setTitle] = useState('');
  const [form, setForm] = useState<BookForm>(defaultForm);

  useEffect(() => {
    if (!open) return;
    setMode('quick');
    setTitle('');
    setForm(defaultForm);
  }, [open, defaultForm]);

  const canQuickCreate = title.trim().length > 0;

  const submitQuick = () => {
    const trimmed = title.trim();
    if (!trimmed) return;
    onQuickCreate(trimmed, form);
    onOpenChange(false);
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      icon={<STYLE_INSTRUCTION className="h-5 w-5" />}
      title="Новая книга"
      description="Начните сразу с названия или откройте мастер — он покажет только то, что нужно выбранному режиму письма."
      testId="create-book-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
            Отмена
          </Button>
          {mode === 'quick' ? (
            <Button
              type="button"
              onClick={submitQuick}
              disabled={!canQuickCreate}
              data-testid="quick-start-submit"
              className="rounded-xl text-xs"
            >
              Создать книгу
            </Button>
          ) : (
            <Button
              type="button"
              onClick={() => onOpenWizard(form)}
              data-testid="create-book-open-wizard"
              className="gap-1.5 rounded-xl text-xs"
            >
              <AI_ADAPT className="h-3.5 w-3.5" /> Открыть мастер
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div
          role="radiogroup"
          aria-label="Как создать книгу"
          className="grid gap-2 sm:grid-cols-2"
        >
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'quick'}
            data-testid="create-book-mode-quick"
            onClick={() => setMode('quick')}
            className={cn(
              'rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
              selectableCardClass(mode === 'quick')
            )}
          >
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <STYLE_INSTRUCTION className="h-3.5 w-3.5 text-primary" /> Быстрый старт
            </span>
            <span className="mt-1 block text-2xs leading-relaxed text-muted-foreground">
              Название и тип — и сразу в редактор. Остальное настроите по ходу.
            </span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'wizard'}
            data-testid="create-book-mode-wizard"
            onClick={() => setMode('wizard')}
            className={cn(
              'rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
              selectableCardClass(mode === 'wizard')
            )}
          >
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <AI_ADAPT className="h-3.5 w-3.5 text-primary" /> Мастер настройки
            </span>
            <span className="mt-1 block text-2xs leading-relaxed text-muted-foreground">
              Пошаговая настройка: в авторском режиме коротко, с ИИ — нужные ему данные.
            </span>
          </button>
        </div>

        {mode === 'quick' ? (
          <div className="space-y-3 rounded-2xl border border-border bg-muted/20 p-3.5">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-foreground">Название</span>
              <Input
                value={title}
                onChange={event => setTitle(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    submitQuick();
                  }
                }}
                placeholder="«Пепел и звёзды»"
                aria-label="Название новой книги"
                data-testid="quick-start-title"
                autoFocus
                className="h-11 rounded-xl text-base font-semibold"
              />
            </label>
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-foreground">Тип произведения</span>
              <WizardOptionSegments<BookForm>
                value={form}
                onChange={setForm}
                ariaLabel="Тип произведения"
                testIdPrefix="quick-start-kind"
                options={BOOK_FORMS.map(id => ({
                  id,
                  label: BOOK_FORM_LABELS[id],
                  icon: FORM_ICONS[id],
                }))}
              />
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-border bg-muted/20 p-3.5 text-xs leading-relaxed text-muted-foreground">
            Мастер откроется с выбранным типом. В лёгком режиме и «Я пишу сам» это один
            короткий экран; поля для ИИ появляются только в режимах с помощниками.
          </div>
        )}
      </div>
    </ModalShell>
  );
};
