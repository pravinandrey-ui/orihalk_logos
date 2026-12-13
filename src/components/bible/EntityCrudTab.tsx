import React, { useCallback, useMemo, useState } from 'react';
import type { Book } from '../../types/book';
import type { Character, Location } from '../../types/entities';
import { useBookStore } from '../../stores/useBookStore';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Pencil, Trash2, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ModalShell, type ModalSize } from '../ui/modal-shell';
import { CascadeDeleteModal } from './CascadeDeleteModal';
import { TOOLBAR_CONTROL } from './bibleToolbar';
import { CATALOG_DETAIL_WIDTH_WIDE, CatalogBrowser } from '../pickers/CatalogBrowser';

/** Поля формы, общие для всех сущностей Библии; остальные добавляет конфиг. */
export interface EntityForm {
  name: string;
  description: string;
  status: string;
  [key: string]: any;
}

export type EntityType = 'characters' | 'locations' | 'items' | 'plotLines';

export interface EntityCrudContext {
  characters: Character[];
  locations: Location[];
}

export interface EntityCrudCopy<T> {
  searchPlaceholder: string;
  addLabel: string;
  addIcon: LucideIcon;
  emptyIcon: LucideIcon;
  /**
   * Заголовок пустого состояния; функция получает `narrowed` — сужен ли список
   * фильтром (тогда «ничего нет» ≠ «в Библии пусто»).
   */
  emptyTitle: string | ((narrowed: boolean) => string);
  emptyText: string;
  emptyCtaLabel: string;
  emptyCtaIcon: LucideIcon;
  createTitle: string;
  editTitle: (entity: T) => string;
  nameLabel: string;
  namePlaceholder: string;
  statusLabel: string;
  descriptionLabel: string;
  descriptionPlaceholder: string;
  /** Подписи кнопок в подвале диалога. */
  saveLabel: string;
  createLabel: string;
  dialogSize?: ModalSize;
}

/** Быстрый фильтр по статусу рядом с поиском: «всё» по умолчанию + перечисление. */
export interface EntityCrudFilter<T> {
  defaultValue: string;
  allLabel: string;
  placeholder: string;
  options: { value: string; label: string }[];
  matches: (entity: T, value: string) => boolean;
}

export interface EntityCrudTabConfig<
  T extends { id: string; name: string; description: string; status: string },
> {
  entityType: EntityType;
  /** Список сущностей текущей книги. */
  collection: (book: Book | null) => T[];
  add: (data: Omit<T, 'id'>) => void;
  update: (entity: T) => void;
  copy: EntityCrudCopy<T>;
  /** Опции статуса в форме создания/редактирования. */
  statusOptions: { value: string; label: string }[];
  /** Необязательный фильтр по статусу (селект рядом с поиском). */
  filter?: EntityCrudFilter<T>;
  createForm: (ctx: EntityCrudContext) => EntityForm;
  toForm: (entity: T, ctx: EntityCrudContext) => EntityForm;
  toCreate: (form: EntityForm, ctx: EntityCrudContext) => Omit<T, 'id'>;
  toUpdate: (form: EntityForm, editing: T, ctx: EntityCrudContext) => T;
  /** Свои поля формы; при отсутствии рисуется стандартный набор (имя/статус/описание). */
  renderForm?: (
    form: EntityForm,
    setForm: React.Dispatch<React.SetStateAction<EntityForm>>,
    ctx: EntityCrudContext
  ) => React.ReactNode;
  /**
   * Дополнительные поля формы, рисуемые после основного набора. Используется для
   * общих полей «канон + лор» у всех сущностей, чтобы не дублировать разметку.
   */
  renderFormExtras?: (
    form: EntityForm,
    setForm: React.Dispatch<React.SetStateAction<EntityForm>>,
    ctx: EntityCrudContext
  ) => React.ReactNode;
  /** Значки состояния — **только** в строке списка: панель статус не повторяет. */
  renderBadges?: (entity: T) => React.ReactNode;
  /**
   * Содержимое панели описания: полное, не обрезанное описание и детали
   * сущности (инварианты, лор). Заголовок панели подставляет оболочка.
   */
  renderDetail?: (entity: T, ctx: EntityCrudContext) => React.ReactNode;
}

/**
 * Универсальная вкладка Библии: поиск (+ фильтр), кнопка добавления, список
 * сущностей с панелью описания, диалог создания/редактирования и каскадное
 * удаление. Вся специфика сущности описывается конфигом.
 *
 * Сетка карточек с окном «Подробнее» ушла: это был один вопрос «что здесь есть и
 * что это?», на который Библия, Библиотека и пикеры отвечали по-разному. Теперь
 * общий формат каталога — список, панель описания и действия в ней.
 */
export function EntityCrudTab<
  T extends { id: string; name: string; description: string; status: string },
>({ config }: { config: EntityCrudTabConfig<T> }) {
  const currentBook = useBookStore(state => state.currentBook);
  const deleteEntityCascade = useBookStore(state => state.deleteEntityCascade);
  const setEntityContextMode = useBookStore(state => state.setEntityContextMode);

  const ctx: EntityCrudContext = {
    characters: currentBook?.entities.characters || [],
    locations: currentBook?.entities.locations || [],
  };
  const entities = config.collection(currentBook);

  const [filterValue, setFilterValue] = useState(config.filter?.defaultValue ?? '');
  const [editing, setEditing] = useState<T | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<T | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [form, setForm] = useState<EntityForm>(() => config.createForm(ctx));

  const openCreateDialog = () => {
    setEditing(null);
    setForm(config.createForm(ctx));
    setIsDialogOpen(true);
  };

  const openEditDialog = (entity: T) => {
    setEditing(entity);
    setForm(config.toForm(entity, ctx));
    setIsDialogOpen(true);
  };

  const handleSave = () => {
    if (!form.name.trim()) return;

    if (editing) {
      config.update(config.toUpdate(form, editing, ctx));
    } else {
      config.add(config.toCreate(form, ctx));
    }

    setIsDialogOpen(false);
  };

  // Значение по умолчанию фильтра — «показать всё», поэтому оно пропускает
  // любые сущности. Поиск живёт в оболочке каталога.
  //
  // Обе ссылки (`items`, `searchFields`) стабильны между рендерами: наведение
  // строки — это состояние `focusedId` этой же вкладки, и новый массив на каждый
  // ховер пересобирал отбор в оболочке. Список при этом перерисовывался целиком,
  // а высота блока успевала измениться под курсором.
  const visible = useMemo(
    () =>
      entities.filter(
        entity =>
          !config.filter ||
          filterValue === config.filter.defaultValue ||
          config.filter.matches(entity, filterValue)
      ),
    // `config` — стабильный объект конфига вкладки, `entities` — массив книги.
    [entities, config, filterValue]
  );

  const { copy } = config;
  const AddIcon = copy.addIcon;
  const EmptyIcon = copy.emptyIcon;
  const EmptyCtaIcon = copy.emptyCtaIcon;
  const narrowed = Boolean(config.filter && filterValue !== config.filter.defaultValue);
  const emptyTitle =
    typeof copy.emptyTitle === 'function' ? copy.emptyTitle(narrowed) : copy.emptyTitle;

  const items = useMemo(
    () =>
      visible.map(entity => ({
        id: entity.id,
        label: entity.name,
        hint: entity.description,
        entity,
      })),
    [visible]
  );

  const searchFields = useCallback((item: (typeof items)[number]) => [item.label, item.hint], []);

  return (
    <div className="space-y-4">
      {entities.length === 0 ? (
        // В Библии пусто — не то же самое, что «ничего не найдено поиском»:
        // каталожный пустой список сказал бы это неверно.
        <div className="rounded-2xl bg-zinc-50/50 p-12 text-center dark:bg-zinc-900/50">
          <EmptyIcon className="mx-auto mb-3 h-10 w-10 text-zinc-300 dark:text-zinc-700" />
          <h3 className="mb-1 font-semibold text-zinc-700 dark:text-zinc-300">{emptyTitle}</h3>
          <p className="mx-auto mb-4 max-w-sm text-xs text-muted-foreground">{copy.emptyText}</p>
          <Button onClick={openCreateDialog} variant="outline" className="gap-1.5 rounded-xl text-xs">
            <EmptyCtaIcon className="h-3.5 w-3.5" /> {copy.emptyCtaLabel}
          </Button>
        </div>
      ) : (
        <CatalogBrowser
          items={items}
          searchFields={searchFields}
          searchPlaceholder={copy.searchPlaceholder}
          searchAriaLabel={copy.searchPlaceholder}
          toolbar={
            <>
              {config.filter && (
                <Select value={filterValue} onValueChange={setFilterValue}>
                  {/* «Все статусы» на 140px обрезался — фильтру нужна своя ширина. */}
                  <SelectTrigger className={cn(TOOLBAR_CONTROL, 'w-[150px]')}>
                    <SelectValue placeholder={config.filter.placeholder} />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    <SelectItem value={config.filter.defaultValue}>
                      {config.filter.allLabel}
                    </SelectItem>
                    {config.filter.options.map(option => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Button
                onClick={openCreateDialog}
                className={cn(
                  TOOLBAR_CONTROL,
                  'gap-2 bg-primary font-medium text-primary-foreground hover:bg-primary/90'
                )}
              >
                <AddIcon className="h-4 w-4" /> {copy.addLabel}
              </Button>
            </>
          }
          listTestId="bible-entity-list"
          focusId={focusedId}
          onFocusChange={setFocusedId}
          emptyText="Ничего не найдено — измените запрос или фильтр статуса."
          detailPlaceholder="Наведите строку, чтобы прочитать описание, инварианты и полный лор."
          detailTestId="bible-entity-detail"
          // Та же ширина, что в Библиотеке (288px до `lg`, 376px от `lg`).
          detailClassName={CATALOG_DETAIL_WIDTH_WIDE}
          renderRow={(item, state) => (
            <div
              data-testid={`bible-entity-${item.id}`}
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
                  <span className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    {item.label}
                  </span>
                  {config.renderBadges?.(item.entity)}
                </span>
                {/* Подстрока — только описание: слово статуса назвал бейдж. */}
                <span className="mt-0.5 block truncate text-2xs text-muted-foreground">
                  {item.hint || 'Описание не заполнено.'}
                </span>
              </button>
            </div>
          )}
          renderDetail={item => (
            <div className="space-y-3">
              {/* Имя — только от `sm`: на телефоне панель раскрывается под той
                  же строкой. Статуса здесь нет вовсе — его сказал бейдж строки. */}
              <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {item.label}
                </span>
              </div>

              {config.renderDetail ? (
                config.renderDetail(item.entity, ctx)
              ) : (
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                  {item.hint || 'Описание не заполнено.'}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-zinc-50 p-2 dark:bg-zinc-900/40">
                <span className="mr-1 text-2xs font-semibold text-muted-foreground">Контекст:</span>
                {(
                  [
                    ['auto', 'Авто'],
                    ['pinned', 'Всегда'],
                    ['excluded', 'Исключить'],
                  ] as const
                ).map(([mode, label]) => {
                  const active = currentBook?.contextOverrides?.pinned?.includes(item.entity.id)
                    ? 'pinned'
                    : currentBook?.contextOverrides?.excluded?.includes(item.entity.id)
                      ? 'excluded'
                      : 'auto';
                  return (
                    <Button
                      key={mode}
                      size="sm"
                      variant={active === mode ? 'default' : 'outline'}
                      onClick={() => setEntityContextMode(item.entity.id, mode)}
                      data-testid={`entity-context-${mode}`}
                      className="h-6 rounded-lg px-2 text-2xs"
                    >
                      {label}
                    </Button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-200/80 pt-2 dark:border-zinc-800">
                <Button
                  onClick={() => openEditDialog(item.entity)}
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 rounded-lg px-2 text-2xs"
                >
                  <Pencil className="h-3.5 w-3.5" /> Изменить
                </Button>
                <Button
                  onClick={() => setDeleteTarget(item.entity)}
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 rounded-lg px-2 text-2xs text-muted-foreground hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Удалить
                </Button>
              </div>
            </div>
          )}
        />
      )}

      {/* Диалог создания/редактирования */}
      <ModalShell
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        size={copy.dialogSize ?? 'md'}
        title={editing ? copy.editTitle(editing) : copy.createTitle}
        footer={
          <>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)} className="rounded-xl">
              Отмена
            </Button>
            <Button
              onClick={handleSave}
              disabled={!form.name.trim()}
              className="rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {editing ? copy.saveLabel : copy.createLabel}
            </Button>
          </>
        }
      >
        {config.renderForm ? (
          config.renderForm(form, setForm, ctx)
        ) : (
          <div className="space-y-3.5">
            <div className="space-y-1">
              <Label className="text-xs">{copy.nameLabel}</Label>
              <Input
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
                placeholder={copy.namePlaceholder}
                className="rounded-xl"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs">{copy.statusLabel}</Label>
              <Select value={form.status} onValueChange={value => setForm({ ...form, status: value })}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {config.statusOptions.map(option => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">{copy.descriptionLabel}</Label>
              <Textarea
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
                placeholder={copy.descriptionPlaceholder}
                rows={3}
                className="rounded-xl text-xs"
              />
            </div>
          </div>
        )}

        {config.renderFormExtras ? (
          <div className="mt-4 border-t border-zinc-100 pt-4 dark:border-zinc-800">
            {config.renderFormExtras(form, setForm, ctx)}
          </div>
        ) : null}
      </ModalShell>

      {/* Каскадное удаление */}
      {deleteTarget ? (
        <CascadeDeleteModal
          open={!!deleteTarget}
          onOpenChange={open => !open && setDeleteTarget(null)}
          entityType={config.entityType}
          entityName={deleteTarget.name}
          onConfirm={() => {
            deleteEntityCascade(config.entityType, deleteTarget.id);
            setDeleteTarget(null);
            setFocusedId(null);
          }}
        />
      ) : null}
    </div>
  );
}
