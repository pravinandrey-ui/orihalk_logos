import React, { useMemo, useRef, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { cn } from '@/lib/utils';
import { askConfirm } from '../../utils/confirmAction';
import { countTermsUsage } from '../../utils/glossaryApply';
import { pluralize } from '../../utils/pluralize';
import {
  BOOK_TERM_KINDS,
  DEFAULT_TERM_KIND,
  TERM_KIND_LABELS,
  TERM_LIMITS,
  type BookTerm,
  type BookTermKind,
} from '../../types/glossary';
import { Check, Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { TOOLBAR_CONTROL } from './bibleToolbar';
import { GlossaryFootnoteDialog } from './GlossaryFootnoteDialog';
import { CATALOG_DETAIL_WIDTH_WIDE, CatalogBrowser } from '../pickers/CatalogBrowser';

/**
 * Вкладка «Термины»: словарь сокращений и терминов книги.
 *
 * Читается глазом автора сверху вниз: сколько термин встречается в тексте, где
 * он уже расшифрован и что с ним можно сделать. Счётчик употреблений считается
 * один раз на `(главы, термины)` — `countTermsUsage`, а не в цикле по строкам
 * списка: иначе каждая перерисовка приводила бы весь текст книги к нижнему
 * регистру по числу терминов.
 *
 * Запись — только стор (`addTerm`/`patchTerm`/`removeTerm`), текст главы правит
 * диалог расшифровки и только по подтверждению автора.
 */

type KindFilter = 'all' | BookTermKind;

const KIND_FILTERS: Array<{ id: KindFilter; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'abbr', label: 'Сокращения' },
  { id: 'term', label: 'Термины' },
];

/** Подпись счётчика: «в тексте 3 раза» / «в тексте не встречается». */
function usageLabel(count: number): string {
  if (count <= 0) return 'в тексте не встречается';
  return `в тексте ${count} ${pluralize(count, ['раз', 'раза', 'раз'])}`;
}

export const GlossaryTab: React.FC = () => {
  const currentBook = useBookStore(state => state.currentBook);
  const addTerm = useBookStore(state => state.addTerm);
  const patchTerm = useBookStore(state => state.patchTerm);
  const removeTerm = useBookStore(state => state.removeTerm);

  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [newTerm, setNewTerm] = useState('');
  const [newDefinition, setNewDefinition] = useState('');
  const [newKind, setNewKind] = useState<BookTermKind>(DEFAULT_TERM_KIND);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{ term: string; definition: string; kind: BookTermKind }>({
    term: '',
    definition: '',
    kind: DEFAULT_TERM_KIND,
  });
  const [footnoteTerm, setFootnoteTerm] = useState<BookTerm | null>(null);
  const [focusedTermId, setFocusedTermId] = useState<string | null>(null);
  const termInputRef = useRef<HTMLInputElement>(null);

  const terms = useMemo(() => currentBook?.terms ?? [], [currentBook?.terms]);
  const chapters = useMemo(() => currentBook?.chapters ?? [], [currentBook?.chapters]);

  const usage = useMemo(() => countTermsUsage(chapters, terms), [chapters, terms]);

  const query = search.trim().toLowerCase();
  // Стабильная ссылка между рендерами: наведение термина — это состояние
  // `focusedTermId` этой же вкладки, и новый массив на каждый ховер пересобирал
  // отбор в оболочке каталога вместе со всем списком.
  const visible = useMemo(
    () =>
      terms.filter(term => {
        const matchesSearch =
          !query ||
          term.term.toLowerCase().includes(query) ||
          term.definition.toLowerCase().includes(query);
        const matchesKind = kindFilter === 'all' || term.kind === kindFilter;
        return matchesSearch && matchesKind;
      }),
    [terms, query, kindFilter]
  );

  const items = useMemo(
    () =>
      visible.map(term => ({
        id: term.id,
        label: term.term,
        hint: term.definition,
        term,
      })),
    [visible]
  );

  const canAdd = newTerm.trim().length > 0 && newDefinition.trim().length > 0;
  const limitReached = terms.length >= TERM_LIMITS.count;

  const focusTermInput = () => termInputRef.current?.focus();

  const handleAdd = () => {
    if (!canAdd) return;
    addTerm({ term: newTerm, definition: newDefinition, kind: newKind });
    setNewTerm('');
    setNewDefinition('');
    setNewKind(DEFAULT_TERM_KIND);
    focusTermInput();
  };

  const startEdit = (term: BookTerm) => {
    setEditingId(term.id);
    setEditForm({ term: term.term, definition: term.definition, kind: term.kind });
  };

  const saveEdit = (term: BookTerm) => {
    if (!editForm.term.trim() || !editForm.definition.trim()) return;
    patchTerm(term.id, {
      term: editForm.term.trim(),
      definition: editForm.definition.trim(),
      kind: editForm.kind,
    });
    setEditingId(null);
  };

  const handleRemove = async (term: BookTerm) => {
    const confirmed = await askConfirm({
      title: `Удалить термин «${term.term}»?`,
      description: 'Текст глав не меняется: сноска, если она была, останется в главе.',
      confirmLabel: 'Удалить',
      danger: true,
    });
    if (!confirmed) return;
    removeTerm(term.id);
  };

  return (
    <div className="space-y-4">
      {/* Верхняя строка управления — та же высота, что у остальных вкладок */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Поиск по термину и расшифровке"
              aria-label="Поиск по словарю"
              data-testid="glossary-search"
              className={cn(TOOLBAR_CONTROL, 'pl-9')}
            />
          </div>
          <Select value={kindFilter} onValueChange={value => setKindFilter(value as KindFilter)}>
            <SelectTrigger className={cn(TOOLBAR_CONTROL, 'w-[150px]')} aria-label="Вид записи">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {KIND_FILTERS.map(option => (
                <SelectItem key={option.id} value={option.id}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Button
          onClick={focusTermInput}
          disabled={limitReached}
          title={limitReached ? `Словарь держит до ${TERM_LIMITS.count} записей` : undefined}
          className={cn(TOOLBAR_CONTROL, 'gap-2 bg-primary font-medium text-primary-foreground hover:bg-primary/90')}
        >
          <Plus className="w-4 h-4" /> Добавить
        </Button>
      </div>

      {/* Добавление — одна строка: термин, расшифровка, вид, «Добавить» */}
      <div className="rounded-2xl border border-zinc-200/80 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_150px_auto]">
          <div className="space-y-1">
            <Label className="text-2xs text-muted-foreground" htmlFor="glossary-new-term">
              Термин
            </Label>
            <Input
              id="glossary-new-term"
              ref={termInputRef}
              value={newTerm}
              onChange={event => setNewTerm(event.target.value)}
              onKeyDown={event => event.key === 'Enter' && handleAdd()}
              maxLength={TERM_LIMITS.term}
              placeholder="АК"
              data-testid="glossary-new-term"
              className="h-9 rounded-xl"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-2xs text-muted-foreground" htmlFor="glossary-new-definition">
              Расшифровка
            </Label>
            <Input
              id="glossary-new-definition"
              value={newDefinition}
              onChange={event => setNewDefinition(event.target.value)}
              onKeyDown={event => event.key === 'Enter' && handleAdd()}
              maxLength={TERM_LIMITS.definition}
              placeholder="Академический Комитет"
              data-testid="glossary-new-definition"
              className="h-9 rounded-xl"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-2xs text-muted-foreground">Вид</Label>
            <Select value={newKind} onValueChange={value => setNewKind(value as BookTermKind)}>
              <SelectTrigger className="h-9 rounded-xl" aria-label="Вид новой записи">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                {BOOK_TERM_KINDS.map(kind => (
                  <SelectItem key={kind} value={kind}>
                    {TERM_KIND_LABELS[kind]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end gap-2">
            <Button
              onClick={handleAdd}
              disabled={!canAdd}
              data-testid="glossary-add"
              className="h-9 gap-1.5 rounded-xl px-3 text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Добавить
            </Button>
            <span className="pb-2 text-2xs tabular-nums text-muted-foreground">
              {terms.length} из {TERM_LIMITS.count}
            </span>
          </div>
        </div>
      </div>

      {/* Список: строка — термин и его вид, панель — расшифровка и сноска. */}
      {terms.length === 0 ? (
        <div className="rounded-2xl bg-zinc-50 p-12 text-center dark:bg-zinc-900/50">
          <Sparkles className="mx-auto mb-3 h-10 w-10 text-zinc-300 dark:text-zinc-700" />
          <h3 className="mb-1 font-semibold text-zinc-700 dark:text-zinc-300">Словаря пока нет</h3>
          <p className="mx-auto mb-4 max-w-md text-xs leading-relaxed text-muted-foreground">
            Словарь уходит агентам блоком «ТЕРМИНЫ КНИГИ» и в выгрузку приложением в конце книги.
            Добавьте сокращения и термины, которые читатель должен понимать одинаково с вами.
          </p>
          <Button
            onClick={focusTermInput}
            variant="outline"
            className="gap-1.5 rounded-xl text-xs"
            data-testid="glossary-empty-cta"
          >
            <Plus className="h-3.5 w-3.5" /> Добавить первый термин
          </Button>
        </div>
      ) : (
        <CatalogBrowser
          items={items}
          listTestId="glossary-list"
          focusId={focusedTermId}
          onFocusChange={setFocusedTermId}
          emptyText="Ничего не найдено — измените запрос или вид записи."
          detailPlaceholder="Наведите термин, чтобы прочитать расшифровку и поставить сноску."
          detailTestId="glossary-detail"
          // Та же ширина, что в Библиотеке: каталог один и отвечает одинаково.
          detailClassName={CATALOG_DETAIL_WIDTH_WIDE}
          renderRow={(item, state) => {
            const count = usage[item.term.id] ?? 0;
            return (
              <div
                data-testid="glossary-row"
                className={cn(
                  'flex min-h-9 items-center gap-2 rounded-xl border px-2.5 py-1.5 transition-colors',
                  state.focused
                    ? 'border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900'
                    : 'border-transparent hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                )}
              >
                <button
                  type="button"
                  onClick={state.onFocus}
                  onFocus={state.onFocus}
                  aria-pressed={state.focused}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {item.term.term}
                    </span>
                    <Badge variant="neutral" size="sm">
                      {TERM_KIND_LABELS[item.term.kind]}
                    </Badge>
                  </span>
                  <span
                    data-testid="glossary-usage"
                    className="mt-0.5 block text-2xs tabular-nums text-muted-foreground"
                  >
                    {usageLabel(count)}
                  </span>
                </button>
              </div>
            );
          }}
          renderDetail={item => {
            const term = item.term;
            const count = usage[term.id] ?? 0;
            if (editingId === term.id) {
              return (
                <div className="space-y-2">
                  <Input
                    value={editForm.term}
                    onChange={event => setEditForm({ ...editForm, term: event.target.value })}
                    maxLength={TERM_LIMITS.term}
                    aria-label={`Термин ${term.term}`}
                    className="h-8 rounded-xl text-xs"
                  />
                  <Input
                    value={editForm.definition}
                    onChange={event => setEditForm({ ...editForm, definition: event.target.value })}
                    maxLength={TERM_LIMITS.definition}
                    aria-label={`Расшифровка ${term.term}`}
                    className="h-8 rounded-xl text-xs"
                  />
                  <Select
                    value={editForm.kind}
                    onValueChange={value => setEditForm({ ...editForm, kind: value as BookTermKind })}
                  >
                    <SelectTrigger className="h-8 rounded-xl text-xs" aria-label="Вид записи">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {BOOK_TERM_KINDS.map(kind => (
                        <SelectItem key={kind} value={kind}>
                          {TERM_KIND_LABELS[kind]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex items-center gap-1">
                    <Button
                      onClick={() => saveEdit(term)}
                      size="sm"
                      className="h-8 gap-1 rounded-xl px-2 text-2xs"
                    >
                      <Check className="h-3.5 w-3.5" /> Сохранить
                    </Button>
                    <Button
                      onClick={() => setEditingId(null)}
                      variant="ghost"
                      size="sm"
                      aria-label="Отменить правку"
                      className="h-8 rounded-xl px-2 text-2xs"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              );
            }

            return (
              <div className="space-y-2">
                {/* Имя и вид записи печатает строка списка; счётчик «в тексте N
                    раз» тоже живёт там — панель описывает, а не повторяет. */}
                <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {term.term}
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                  {term.definition}
                </p>
                {term.explainedChapter ? (
                  <span data-testid="glossary-explained" className="text-2xs text-success">
                    расшифрован в главе {term.explainedChapter}
                  </span>
                ) : null}
                {/* Действия записи — в панели, а не в строке: строка несёт
                    только опознание термина и счётчик употреблений. */}
                <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-200/80 pt-2 dark:border-zinc-800">
                  <Button
                    onClick={() => setFootnoteTerm(term)}
                    variant="outline"
                    size="sm"
                    disabled={count === 0 || Boolean(term.explainedChapter)}
                    title={
                      count === 0
                        ? 'Термин не встречается в тексте глав'
                        : term.explainedChapter
                          ? `Уже расшифрован в главе ${term.explainedChapter}`
                          : 'Вставить метку сноски у первого употребления'
                    }
                    data-testid="glossary-footnote-action"
                    className="h-7 gap-1 rounded-lg px-2 text-2xs"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Расшифровать сноской
                  </Button>
                  <Button
                    onClick={() => startEdit(term)}
                    variant="outline"
                    size="sm"
                    aria-label={`Изменить термин ${term.term}`}
                    data-testid="glossary-edit-action"
                    className="h-7 gap-1 rounded-lg px-2 text-2xs"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Изменить
                  </Button>
                  <Button
                    onClick={() => void handleRemove(term)}
                    variant="ghost"
                    size="sm"
                    aria-label={`Удалить термин ${term.term}`}
                    data-testid="glossary-delete-action"
                    className="h-7 gap-1 rounded-lg px-2 text-2xs text-muted-foreground hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Удалить
                  </Button>
                </div>
              </div>
            );
          }}
        />
      )}


      {footnoteTerm ? (
        <GlossaryFootnoteDialog
          term={footnoteTerm}
          open={Boolean(footnoteTerm)}
          onOpenChange={open => !open && setFootnoteTerm(null)}
        />
      ) : null}
    </div>
  );
};
