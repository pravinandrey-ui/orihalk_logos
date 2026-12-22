/**
 * Шаг «Файл»: выбор рукописи и подтверждение прав.
 *
 * Права — не формальность: мастер записывает текст в книгу и (в каналах с
 * моделью) отправляет его провайдеру. Галочка стоит **перед** кнопкой разбора,
 * поэтому случайный импорт чужой рукописи требует осознанного действия.
 */
import React, { useCallback, useRef, useState } from 'react';
import { AlertCircle, FileUp, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { IMPORT_ACCEPT } from '../../../../utils/manuscriptImport';
import { ENCODING_CHOICES } from '../../../../utils/textDecoding';
import { BOOK_IMPORT_LIMITS, formatCharLimit } from '../../../../utils/bookImport/limits';

interface FileStepProps {
  file: File | null;
  parsing: boolean;
  error: string | null;
  rightsConfirmed: boolean;
  /** Выбранная кодировка: `auto` — определять самим. */
  encoding: string;
  /** Автоопределение подозрительно: показываем выбор и «перечитать». */
  encodingSuspect: boolean;
  onEncoding: (encoding: string) => void;
  /** Перечитать файл с выбранной кодировкой. */
  onReparse: () => void;
  /** Оставить как прочиталось: книга с кракозябрами — тоже выбор автора. */
  onKeepAnyway: () => void;
  onPick: (file: File | null) => void;
  onRights: (value: boolean) => void;
}

export const FileStep: React.FC<FileStepProps> = ({
  file,
  parsing,
  error,
  rightsConfirmed,
  encoding,
  encodingSuspect,
  onEncoding,
  onReparse,
  onKeepAnyway,
  onPick,
  onRights,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragging(false);
      const dropped = event.dataTransfer.files?.[0];
      if (dropped) onPick(dropped);
    },
    [onPick]
  );

  return (
    <div className="space-y-4">
      <div
        onDragOver={event => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
          dragging
            ? 'border-primary bg-primary/5'
            : 'border-zinc-300 bg-zinc-50/60 dark:border-zinc-700 dark:bg-zinc-900/40'
        }`}
      >
        <FileUp className="mx-auto h-8 w-8 text-primary" aria-hidden="true" />
        <p className="mt-3 text-sm font-semibold text-zinc-800 dark:text-zinc-100">
          {file ? file.name : 'Перетащите файл рукописи или выберите его'}
        </p>
        <p className="mt-1 text-2xs text-muted-foreground">
          Поддерживаются TXT, Markdown, HTML, FB2, EPUB, DOCX, DOC, ODT и PDF · до{' '}
          {formatCharLimit(BOOK_IMPORT_LIMITS.maxTextChars)} знаков
        </p>
        {/* Честность про форматирование: конкуренты теряют отступы и таблицы
            молча — здесь автор узнаёт это до разбора, а не после. */}
        <p className="mt-0.5 text-2xs text-muted-foreground">
          Переносятся текст и границы глав; таблицы, картинки, сноски и точные
          отступы — нет.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => inputRef.current?.click()}
            data-testid="book-import-pick"
            className="gap-1.5 rounded-xl text-xs"
          >
            <FileUp className="h-3.5 w-3.5" /> Выбрать файл
          </Button>
          {file && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => onPick(null)}
              className="rounded-xl text-xs text-muted-foreground"
            >
              Убрать
            </Button>
          )}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={IMPORT_ACCEPT}
          data-testid="book-import-file-input"
          className="sr-only"
          onChange={event => {
            const picked = event.target.files?.[0] ?? null;
            onPick(picked);
            // Иначе повторный выбор того же файла не вызовет `change`.
            event.target.value = '';
          }}
        />
      </div>

      {encodingSuspect && (
        <div
          data-testid="book-import-encoding"
          className="space-y-2 rounded-2xl border border-warning/40 bg-warning/5 p-3 text-2xs text-warning"
        >
          <p className="flex items-start gap-1.5">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Кодировка определена неуверенно: в тексте видны нечитаемые символы. Выберите
              кодировку и перечитайте файл — книга ещё не создана.
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={encoding} onValueChange={onEncoding}>
              <SelectTrigger
                aria-label="Кодировка файла"
                data-testid="book-import-encoding-select"
                className="h-7 w-40 rounded-lg bg-white/80 text-2xs text-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-100"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                {ENCODING_CHOICES.map(choice => (
                  <SelectItem key={choice.id} value={choice.id} className="text-2xs">
                    {choice.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onReparse}
              disabled={parsing}
              data-testid="book-import-encoding-reparse"
              className="h-7 gap-1 rounded-lg text-2xs"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Перечитать
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onKeepAnyway}
              data-testid="book-import-encoding-keep"
              className="h-7 rounded-lg text-2xs text-warning hover:text-warning"
            >
              Оставить как есть
            </Button>
          </div>
        </div>
      )}

      <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-zinc-200 bg-white/70 p-3 text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-200">
        <Checkbox
          checked={rightsConfirmed}
          onCheckedChange={value => onRights(value === true)}
          data-testid="book-import-rights"
          className="mt-0.5"
        />
        <span>
          <span className="flex items-center gap-1.5 font-semibold text-zinc-800 dark:text-zinc-100">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> У меня есть
            права на этот текст
          </span>
          Импорт создаёт книгу из стороннего файла в вашей библиотеке. В каналах с моделью текст
          уйдёт выбранному провайдеру — как при обычной генерации.
        </span>
      </label>

      {error && (
        <p
          role="alert"
          data-testid="book-import-file-error"
          className="flex items-start gap-1.5 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-2xs text-destructive"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {parsing && (
        <p className="text-2xs text-muted-foreground" role="status">
          Разбираем файл…
        </p>
      )}
    </div>
  );
};
