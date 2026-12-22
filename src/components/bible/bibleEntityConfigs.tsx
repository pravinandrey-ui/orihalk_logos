import React from 'react';
import type { Character, EntityStatus, Item, Location, PlotLine } from '../../types/entities';
import { useBookStore } from '../../stores/useBookStore';
import { isCompacted } from '../../utils/bibleCompaction';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { selectableChipClass } from '../ui/selection';
import {
  CheckCircle2,
  GitBranch,
  Heart,
  MapPin,
  MessageSquare,
  Package,
  Plus,
  Shield,
  Target,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import type { EntityCrudTabConfig, EntityForm } from './EntityCrudTab';
import { charactersFilter, itemsFilter, locationsFilter, plotLinesFilter } from './bibleFilters';
import { CharacterHistoryList } from './CharacterHistoryList';
import {
  CanonLoreDetail,
  CompactedBadge,
  DetailDescription,
  DetailField,
  EntityImage,
  EntityStatusBadge,
} from './bibleEntityBlocks';

/** «Голо-хронометр, ключ-карта» -> ['Голо-хронометр', 'ключ-карта'] */
function toInventoryList(value: string): string[] {
  return value
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);
}

/** Инварианты -> текст для textarea (по одному правилу в строке). */
function factsToText(facts?: string[]): string {
  return (facts || []).join('\n');
}

/** Текст textarea -> массив инвариантов (пустые строки отбрасываются). */
function textToFacts(value: unknown): string[] {
  return String(value || '')
    .split('\n')
    .map(part => part.trim())
    .filter(Boolean);
}

/**
 * Общие поля формы «канон + лор» для всех сущностей Библии: инварианты (по одному
 * правилу в строке) и полный лор. Подаются через `renderFormExtras`.
 */
const renderCanonLoreFields = (form: EntityForm, setForm: React.Dispatch<React.SetStateAction<EntityForm>>) => (
  <div className="space-y-3.5">
    <div className="space-y-1">
      <Label className="text-xs">Инварианты канона (по одному правилу в строке)</Label>
      <Textarea
        value={form.canonFactsText || ''}
        onChange={e => setForm({ ...form, canonFactsText: e.target.value })}
        placeholder={'Не умеет плавать\nДал обет не брать оружия'}
        rows={3}
        className="rounded-xl text-xs"
      />
      <p className="text-2xs text-muted-foreground">
        Короткие проверяемые правила, способности и ограничения — их сверяет Контролёр непрерывности.
      </p>
    </div>
    <div className="space-y-1">
      <Label className="text-xs">История и лор</Label>
      <Textarea
        value={form.details || ''}
        onChange={e => setForm({ ...form, details: e.target.value })}
        placeholder="Длинная предыстория и легенды. Из них собирается короткая сводка, а сам текст может быть сжат ИИ."
        rows={4}
        className="rounded-xl text-xs"
      />
    </div>
  </div>
);

/** Поля канона имени и быта из формы персонажа. */
function canonFieldsFromForm(form: EntityForm): Partial<Character> {
  const age = Number(form.age);
  const grade = String(form.grade || '').trim();
  return {
    fullName: String(form.fullName || '').trim() || undefined,
    patronymic: String(form.patronymic || '').trim() || undefined,
    addressForms: String(form.addressFormsText || '')
      .split(/[;\n]/)
      .map(item => item.trim())
      .filter(Boolean),
    age: Number.isFinite(age) && age > 0 ? Math.round(age) : undefined,
    grade: grade || undefined,
    class: grade || undefined,
    school: String(form.school || '').trim() || undefined,
  };
}

export const charactersTabConfig: EntityCrudTabConfig<Character> = {
  entityType: 'characters',
  collection: book => book?.entities.characters || [],
  add: data => useBookStore.getState().addCharacter(data),
  update: entity => useBookStore.getState().updateCharacter(entity),
  copy: {
    searchPlaceholder: 'Поиск по имени или описанию...',
    addLabel: 'Добавить персонажа',
    addIcon: UserPlus,
    emptyIcon: Shield,
    emptyTitle: narrowed => (narrowed ? 'Персонажи не найдены' : 'В Библии пока нет персонажей'),
    emptyText:
      'Добавьте главных героев вручную или запустите «Хранителя мира» после написания главы, и он наполнит Библию автоматически!',
    emptyCtaLabel: 'Создать первого героя',
    emptyCtaIcon: UserPlus,
    createTitle: 'Новый персонаж',
    editTitle: entity => `Редактирование: ${entity.name}`,
    nameLabel: 'Имя персонажа *',
    namePlaceholder: 'Эрвин Кросс',
    statusLabel: 'Статус',
    descriptionLabel: 'Характеристика и предыстория',
    descriptionPlaceholder: 'Бывший навигатор дальнего флота, циничный, но верный слову...',
    saveLabel: 'Сохранить изменения',
    createLabel: 'Создать',
    dialogSize: 'lg',
  },
  statusOptions: [
    { value: 'active', label: 'Активен' },
    { value: 'deceased', label: 'Погиб' },
    { value: 'lost', label: 'Пропал' },
  ],
  filter: charactersFilter,
  createForm: () => ({
    name: '',
    description: '',
    status: 'active',
    location: '',
    firstAppearance: '',
    goals: '',
    fears: '',
    voice: '',
    knowledgeText: '',
    inventoryText: '',
    canonFactsText: '',
    details: '',
    fullName: '',
    patronymic: '',
    addressFormsText: '',
    age: '',
    appearance: '',
    personality: '',
    position: '',
    grade: '',
    school: '',
  }),
  toForm: char => ({
    name: char.name,
    description: char.description,
    status: char.status,
    location: char.location || '',
    appearance: char.appearance || '',
    personality: char.personality || '',
    position: char.position || '',
    firstAppearance: char.firstAppearance || '',
    goals: char.goals || '',
    fears: char.fears || '',
    voice: char.voice || '',
    knowledgeText: factsToText(char.knowledge),
    inventoryText: (char.inventory || []).join(', '),
    canonFactsText: factsToText(char.canonFacts),
    details: char.details || '',
    fullName: char.fullName || '',
    patronymic: char.patronymic || '',
    addressFormsText: (char.addressForms || []).join('; '),
    age: char.age ? String(char.age) : '',
    grade: char.grade || char.class || '',
    school: char.school || '',
  }),
  toCreate: form => ({
    name: form.name.trim(),
    description: form.description.trim(),
    status: form.status as EntityStatus,
    location: form.location.trim() || undefined,
    appearance: String(form.appearance || '').trim() || undefined,
    personality: String(form.personality || '').trim() || undefined,
    position: String(form.position || '').trim() || undefined,
    firstAppearance: String(form.firstAppearance || '').trim() || undefined,
    goals: form.goals.trim() || undefined,
    fears: form.fears.trim() || undefined,
    voice: String(form.voice || '').trim() || undefined,
    knowledge: textToFacts(form.knowledgeText),
    inventory: toInventoryList(form.inventoryText),
    canonFacts: textToFacts(form.canonFactsText),
    details: String(form.details || '').trim(),
    relationships: [],
    ...canonFieldsFromForm(form),
  }),
  toUpdate: (form, editing) => ({
    ...editing,
    name: form.name.trim(),
    description: form.description.trim(),
    status: form.status as EntityStatus,
    location: form.location.trim() || undefined,
    appearance: String(form.appearance || '').trim() || undefined,
    personality: String(form.personality || '').trim() || undefined,
    position: String(form.position || '').trim() || undefined,
    firstAppearance: String(form.firstAppearance || '').trim() || undefined,
    goals: form.goals.trim() || undefined,
    fears: form.fears.trim() || undefined,
    voice: String(form.voice || '').trim() || undefined,
    knowledge: textToFacts(form.knowledgeText),
    inventory: toInventoryList(form.inventoryText),
    canonFacts: textToFacts(form.canonFactsText),
    details: String(form.details || '').trim(),
    ...canonFieldsFromForm(form),
  }),
  renderFormExtras: renderCanonLoreFields,
  renderForm: (form, setForm) => (
    <div className="space-y-3.5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2 space-y-1">
          <Label className="text-xs">Имя персонажа *</Label>
          <Input
            value={form.name}
            onChange={e => setForm({ ...form, name: e.target.value })}
            placeholder="Эрвин Кросс"
            className="rounded-xl"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Статус</Label>
          <Select
            value={form.status}
            onValueChange={(val: EntityStatus) => setForm({ ...form, status: val })}
          >
            <SelectTrigger className="rounded-xl">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="active">Активен</SelectItem>
              <SelectItem value="deceased">Погиб</SelectItem>
              <SelectItem value="lost">Пропал</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">Характеристика и предыстория</Label>
        <Textarea
          value={form.description}
          onChange={e => setForm({ ...form, description: e.target.value })}
          placeholder="Бывший навигатор дальнего флота, циничный, но верный слову..."
          rows={3}
          className="rounded-xl text-xs"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs">Внешность</Label>
          <Input
            value={form.appearance || ''}
            onChange={e => setForm({ ...form, appearance: e.target.value })}
            placeholder="Высокий, седой, шрам через бровь"
            className="rounded-xl text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Характер</Label>
          <Input
            value={form.personality || ''}
            onChange={e => setForm({ ...form, personality: e.target.value })}
            placeholder="Сдержанный, упрямый, верный слову"
            className="rounded-xl text-xs"
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Положение (роль, должность, статус)</Label>
        <Input
          value={form.position || ''}
          onChange={e => setForm({ ...form, position: e.target.value })}
          placeholder="Капитан корабля"
          className="rounded-xl text-xs"
        />
      </div>

      <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/40">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Канон имени и быта
          </p>
          <p className="mt-0.5 text-2xs text-muted-foreground">
            Эти поля проверяет канон-гейт: отчество, возраст, класс и школу модель не должна
            выводить из головы.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">Полное имя</Label>
            <Input
              value={form.fullName || ''}
              onChange={e => setForm({ ...form, fullName: e.target.value })}
              placeholder="Аркадий Семенович Сомов"
              className="rounded-xl text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Отчество</Label>
            <Input
              value={form.patronymic || ''}
              onChange={e => setForm({ ...form, patronymic: e.target.value })}
              placeholder="Семенович"
              className="rounded-xl text-xs"
            />
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Формы обращения (через ;)</Label>
          <Input
            value={form.addressFormsText || ''}
            onChange={e => setForm({ ...form, addressFormsText: e.target.value })}
            placeholder="Аркадий Семенович (ученики); пап (Полина)"
            className="rounded-xl text-xs"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">Возраст</Label>
            <Input
              value={form.age || ''}
              onChange={e => setForm({ ...form, age: e.target.value })}
              placeholder="41"
              inputMode="numeric"
              className="rounded-xl text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Первое появление</Label>
            <Input
              value={form.firstAppearance || ''}
              onChange={e => setForm({ ...form, firstAppearance: e.target.value })}
              placeholder="Глава 1 или пролог"
              className="rounded-xl text-xs"
            />
          </div>
        </div>
        <details className="rounded-xl border border-zinc-200/80 p-2.5 text-xs dark:border-zinc-800">
          <summary className="cursor-pointer text-muted-foreground">
            Школа и класс (необязательно)
          </summary>
          <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">Класс</Label>
              <Input
                value={form.grade || ''}
                onChange={e => setForm({ ...form, grade: e.target.value })}
                placeholder="11-Б"
                className="rounded-xl text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Школа</Label>
              <Input
                value={form.school || ''}
                onChange={e => setForm({ ...form, school: e.target.value })}
                placeholder="школа №6"
                className="rounded-xl text-xs"
              />
            </div>
          </div>
        </details>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs">Где сейчас</Label>
          <Input
            value={form.location}
            onChange={e => setForm({ ...form, location: e.target.value })}
            placeholder="Станция 'Кеплер-9'"
            className="rounded-xl text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Предметы (через запятую)</Label>
          <Input
            value={form.inventoryText}
            onChange={e => setForm({ ...form, inventoryText: e.target.value })}
            placeholder="Голо-хронометр, ключ-карта"
            className="rounded-xl text-xs"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs">Главная цель / мотив</Label>
          <Input
            value={form.goals}
            onChange={e => setForm({ ...form, goals: e.target.value })}
            placeholder="Найти пропавшего брата"
            className="rounded-xl text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Внутренний страх</Label>
          <Input
            value={form.fears}
            onChange={e => setForm({ ...form, fears: e.target.value })}
            placeholder="Боязнь открытого космоса"
            className="rounded-xl text-xs"
          />
        </div>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">Голос, манера речи и лексикон</Label>
        <textarea
          value={form.voice || ''}
          onChange={e => setForm({ ...form, voice: e.target.value })}
          placeholder="Говорит длинными сбивчивыми фразами, перебивает, любит канцеляризмы и оговорки; никогда не заканчивает мысль без паузы."
          rows={3}
          className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
        />
        <p className="text-2xs text-muted-foreground">
          Этот текст уходит в промпт блоком голосов: ритм, словарь и способ уходить от ответа.
        </p>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">Что знает (по одному факту в строке)</Label>
        <Textarea
          value={form.knowledgeText || ''}
          onChange={e => setForm({ ...form, knowledgeText: e.target.value })}
          placeholder={'Знает, что печать 2112 поддельная\nНе знает о смерти брата'}
          rows={3}
          className="rounded-xl text-xs"
        />
        <p className="text-2xs text-muted-foreground">
          Проверяемые знания персонажа: факты, а не догадки. Ledger покажет их как
          «кто что знает».
        </p>
      </div>
    </div>
  ),
  // Статус печатается только здесь — в строке списка; панель описывает запись.
  renderBadges: char => (
    <>
      <EntityStatusBadge kind="characters" status={char.status} />
      {isCompacted(char) ? <CompactedBadge /> : null}
    </>
  ),
  renderDetail: char => (
    <div className="space-y-4">
      <DetailDescription text={char.description} />
      <EntityImage entity={char} />

      {char.location || char.goals || char.fears ? (
        // BB-1: плитки выровнены по верху и имеют фиксированную высоту — сетка не «плывёт».
        <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-3">
          <DetailField
            className="min-h-[80px]"
            label="Локация"
            icon={<MapPin className="w-3.5 h-3.5 text-primary" />}
          >
            {char.location || '—'}
          </DetailField>
          <DetailField
            className="min-h-[80px]"
            label="Цель"
            icon={<Target className="w-3.5 h-3.5 text-success" />}
          >
            {char.goals || '—'}
          </DetailField>
          <DetailField
            className="min-h-[80px]"
            label="Страх"
            icon={<Heart className="w-3.5 h-3.5 text-danger" />}
          >
            {char.fears || '—'}
          </DetailField>
        </div>
      ) : null}

      {(char.appearance || char.personality || char.position) && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {char.appearance && (
            <DetailField label="Внешность" icon={<User className="w-3.5 h-3.5 text-primary" />}>
              {char.appearance}
            </DetailField>
          )}
          {char.personality && (
            <DetailField label="Характер" icon={<Heart className="w-3.5 h-3.5 text-primary" />}>
              {char.personality}
            </DetailField>
          )}
          {char.position && (
            <DetailField label="Положение" icon={<Shield className="w-3.5 h-3.5 text-primary" />}>
              {char.position}
            </DetailField>
          )}
        </div>
      )}

      {char.voice ? (
        <DetailField label="Голос и лексикон" icon={<MessageSquare className="w-3.5 h-3.5 text-primary" />}>
          {char.voice}
        </DetailField>
      ) : null}

      {char.inventory && char.inventory.length > 0 ? (
        <DetailField label="Инвентарь" icon={<Package className="w-3.5 h-3.5 text-warning" />}>
          <div className="flex flex-wrap gap-1.5">
            {char.inventory.map((item, idx) => (
              <span
                key={idx}
                className="px-2 py-0.5 rounded-lg bg-warning/10 dark:bg-warning/15 text-warning dark:text-warning text-2xs font-medium"
              >
                {item}
              </span>
            ))}
          </div>
        </DetailField>
      ) : null}

      {char.knowledge && char.knowledge.length > 0 ? (
        <DetailField label="Знает" icon={<Target className="w-3.5 h-3.5 text-primary" />}>
          <ul className="space-y-0.5">
            {char.knowledge.map((fact, idx) => (
              <li key={idx} className="text-2xs leading-snug text-zinc-700 dark:text-zinc-300">
                • {fact}
              </li>
            ))}
          </ul>
        </DetailField>
      ) : null}

      <CanonLoreDetail entity={char} />
      <CharacterHistoryList characterId={char.id} />
    </div>
  ),
};

export const locationsTabConfig: EntityCrudTabConfig<Location> = {
  entityType: 'locations',
  collection: book => book?.entities.locations || [],
  add: data => useBookStore.getState().addLocation(data),
  update: entity => useBookStore.getState().updateLocation(entity),
  copy: {
    searchPlaceholder: 'Поиск по названию или описанию локаций...',
    addLabel: 'Добавить локацию',
    addIcon: Plus,
    emptyIcon: MapPin,
    emptyTitle: narrowed => (narrowed ? 'Локации не найдены' : 'Локации пока не добавлены'),
    emptyText:
      'Опишите города, замки, космические корабли или таверны, где разворачивается действие вашей книги.',
    emptyCtaLabel: 'Добавить первую локацию',
    emptyCtaIcon: Plus,
    createTitle: 'Новая локация',
    editTitle: entity => `Редактирование: ${entity.name}`,
    nameLabel: 'Название локации *',
    namePlaceholder: 'Заброшенный маяк на скале',
    statusLabel: 'Статус',
    descriptionLabel: 'Атмосфера и описание',
    descriptionPlaceholder: 'Скрипучие деревянные ступени, соленый ветер и запах сырости...',
    saveLabel: 'Сохранить',
    createLabel: 'Создать',
  },
  statusOptions: [
    { value: 'active', label: 'Доступна (активна)' },
    { value: 'destroyed', label: 'Разрушена / Недоступна' },
    { value: 'unknown', label: 'Не исследована' },
  ],
  filter: locationsFilter,
  createForm: () => ({ name: '', description: '', status: 'active', canonFactsText: '', details: '' }),
  toForm: loc => ({
    name: loc.name,
    description: loc.description,
    status: loc.status,
    canonFactsText: factsToText(loc.canonFacts),
    details: loc.details || '',
  }),
  toCreate: form => ({
    name: form.name.trim(),
    description: form.description.trim(),
    status: form.status as EntityStatus,
    canonFacts: textToFacts(form.canonFactsText),
    details: String(form.details || '').trim(),
  }),
  toUpdate: (form, editing) => ({
    ...editing,
    name: form.name.trim(),
    description: form.description.trim(),
    status: form.status as EntityStatus,
    canonFacts: textToFacts(form.canonFactsText),
    details: String(form.details || '').trim(),
  }),
  renderFormExtras: renderCanonLoreFields,
  renderBadges: loc => (
    <>
      <EntityStatusBadge kind="locations" status={loc.status} />
      {isCompacted(loc) ? <CompactedBadge /> : null}
    </>
  ),
  renderDetail: loc => (
    <div className="space-y-4">
      <DetailDescription text={loc.description} placeholder="Описание отсутствует." />
      <EntityImage entity={loc} />
      <CanonLoreDetail entity={loc} />
    </div>
  ),
};

export const itemsTabConfig: EntityCrudTabConfig<Item> = {
  entityType: 'items',
  collection: book => book?.entities.items || [],
  add: data => useBookStore.getState().addItem(data),
  update: entity => useBookStore.getState().updateItem(entity),
  copy: {
    searchPlaceholder: 'Поиск по названию или описанию предметов...',
    addLabel: 'Добавить предмет',
    addIcon: Plus,
    emptyIcon: Package,
    emptyTitle: narrowed =>
      narrowed ? 'Предметы не найдены' : 'Предметы и артефакты пока не созданы',
    emptyText:
      'Ведите учет ключевых реликвий, оружия, писем или дневников, чтобы персонажи не теряли их внезапно.',
    emptyCtaLabel: 'Создать первый предмет',
    emptyCtaIcon: Plus,
    createTitle: 'Новый предмет',
    editTitle: entity => `Редактирование: ${entity.name}`,
    nameLabel: 'Название предмета *',
    namePlaceholder: 'Старинный кинжал с гравировкой',
    statusLabel: 'Статус',
    descriptionLabel: 'Описание и значение в сюжете',
    descriptionPlaceholder: 'Фамильная реликвия, хранящая тайный шифр...',
    saveLabel: 'Сохранить',
    createLabel: 'Создать',
  },
  statusOptions: [
    { value: 'active', label: 'Активен (существует)' },
    { value: 'lost', label: 'Утерян / Украден' },
    { value: 'destroyed', label: 'Уничтожен' },
  ],
  filter: itemsFilter,
  createForm: () => ({
    name: '',
    description: '',
    status: 'active',
    ownerId: 'none',
    locationId: 'none',
    canonFactsText: '',
    details: '',
  }),
  toForm: item => ({
    name: item.name,
    description: item.description,
    status: item.status,
    ownerId: item.ownerId || 'none',
    locationId: item.locationId || 'none',
    canonFactsText: factsToText(item.canonFacts),
    details: item.details || '',
  }),
  toCreate: form => ({
    name: form.name.trim(),
    description: form.description.trim(),
    status: form.status as EntityStatus,
    ownerId: form.ownerId === 'none' ? undefined : form.ownerId,
    locationId: form.locationId === 'none' ? undefined : form.locationId,
    canonFacts: textToFacts(form.canonFactsText),
    details: String(form.details || '').trim(),
  }),
  toUpdate: (form, editing) => ({
    ...editing,
    name: form.name.trim(),
    description: form.description.trim(),
    status: form.status as EntityStatus,
    ownerId: form.ownerId === 'none' ? undefined : form.ownerId,
    locationId: form.locationId === 'none' ? undefined : form.locationId,
    canonFacts: textToFacts(form.canonFactsText),
    details: String(form.details || '').trim(),
  }),
  renderFormExtras: renderCanonLoreFields,
  renderForm: (form, setForm, ctx) => (
    <div className="space-y-3.5">
      <div className="space-y-1">
        <Label className="text-xs">Название предмета *</Label>
        <Input
          value={form.name}
          onChange={e => setForm({ ...form, name: e.target.value })}
          placeholder="Старинный кинжал с гравировкой"
          className="rounded-xl"
        />
      </div>

      <div className="space-y-1">
        <Label className="text-xs">Статус</Label>
        <Select
          value={form.status}
          onValueChange={(val: EntityStatus) => setForm({ ...form, status: val })}
        >
          <SelectTrigger className="rounded-xl">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="rounded-xl">
            <SelectItem value="active">Активен (существует)</SelectItem>
            <SelectItem value="lost">Утерян / Украден</SelectItem>
            <SelectItem value="destroyed">Уничтожен</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">Владелец</Label>
        <Select value={form.ownerId} onValueChange={value => setForm({ ...form, ownerId: value })}>
          <SelectTrigger className="rounded-xl">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="rounded-xl">
            <SelectItem value="none">Ничей / Без владельца</SelectItem>
            {ctx.characters.map(c => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">Локация хранения (если не у персонажа)</Label>
        <Select value={form.locationId} onValueChange={value => setForm({ ...form, locationId: value })}>
          <SelectTrigger className="rounded-xl">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="rounded-xl">
            <SelectItem value="none">Не привязан к локации</SelectItem>
            {ctx.locations.map(l => (
              <SelectItem key={l.id} value={l.id}>
                {l.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">Описание и значение в сюжете</Label>
        <Textarea
          value={form.description}
          onChange={e => setForm({ ...form, description: e.target.value })}
          placeholder="Фамильная реликвия, хранящая тайный шифр..."
          rows={3}
          className="rounded-xl text-xs"
        />
      </div>
    </div>
  ),
  renderBadges: item => (
    <>
      <EntityStatusBadge kind="items" status={item.status} />
      {isCompacted(item) ? <CompactedBadge /> : null}
    </>
  ),
  renderDetail: (item, ctx) => {
    const owner = ctx.characters.find(c => c.id === item.ownerId);
    const location = ctx.locations.find(l => l.id === item.locationId);

    return (
      <div className="space-y-4">
        <DetailDescription text={item.description} placeholder="Описание отсутствует." />
        <EntityImage entity={item} />

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <DetailField label="Владелец" icon={<User className="w-3.5 h-3.5 text-primary" />}>
            {owner ? owner.name : 'Ничей / Не определён'}
          </DetailField>
          <DetailField label="Локация" icon={<MapPin className="w-3.5 h-3.5 text-info" />}>
            {location ? location.name : 'Не привязан к локации'}
          </DetailField>
        </div>

        <CanonLoreDetail entity={item} />
      </div>
    );
  },
};

export const plotLinesTabConfig: EntityCrudTabConfig<PlotLine> = {
  entityType: 'plotLines',
  collection: book => book?.entities.plotLines || [],
  add: data => useBookStore.getState().addPlotLine(data),
  update: entity => useBookStore.getState().updatePlotLine(entity),
  copy: {
    searchPlaceholder: 'Поиск по названию сюжетных линий...',
    addLabel: 'Добавить сюжетную линию',
    addIcon: Plus,
    emptyIcon: GitBranch,
    emptyTitle: narrowed =>
      narrowed ? 'Сюжетные линии не найдены' : 'Сюжетные линии ещё не зафиксированы',
    emptyText:
      'Добавьте главную и побочные сюжетные линии (например: «Поиск артефакта», «Романтическая линия Лии и Марка»).',
    emptyCtaLabel: 'Создать первую сюжетную линию',
    emptyCtaIcon: Plus,
    createTitle: 'Новая сюжетная линия',
    editTitle: entity => `Редактирование: ${entity.name}`,
    nameLabel: 'Название сюжетной линии *',
    namePlaceholder: 'Тайна заговора в Совете',
    statusLabel: 'Статус линии',
    descriptionLabel: 'Суть конфликта и ключевые вехи',
    descriptionPlaceholder:
      'Расследование убийства канцлера, ведущее к раскрытию предателя среди союзников...',
    saveLabel: 'Сохранить',
    createLabel: 'Создать',
  },
  statusOptions: [
    { value: 'planned', label: 'Запланирована' },
    { value: 'in_progress', label: 'В активном развитии' },
    { value: 'resolved', label: 'Разрешена (завершена)' },
    { value: 'abandoned', label: 'Крючок на продолжение' },
  ],
  filter: plotLinesFilter,
  createForm: () => ({
    name: '',
    description: '',
    status: 'in_progress',
    selectedCharIds: [],
    selectedLocationIds: [],
    canonFactsText: '',
    details: '',
  }),
  toForm: plot => ({
    name: plot.name,
    description: plot.description,
    status: plot.status,
    selectedCharIds: plot.involvedCharacters || [],
    selectedLocationIds: plot.involvedLocations || [],
    canonFactsText: factsToText(plot.canonFacts),
    details: plot.details || '',
  }),
  toCreate: (form: EntityForm) => ({
    name: form.name.trim(),
    description: form.description.trim(),
    status: form.status as PlotLine['status'],
    involvedCharacters: form.selectedCharIds as string[],
    involvedLocations: form.selectedLocationIds as string[],
    canonFacts: textToFacts(form.canonFactsText),
    details: String(form.details || '').trim(),
  }),
  toUpdate: (form: EntityForm, editing) => ({
    ...editing,
    name: form.name.trim(),
    description: form.description.trim(),
    status: form.status as PlotLine['status'],
    involvedCharacters: form.selectedCharIds as string[],
    involvedLocations: form.selectedLocationIds as string[],
    canonFacts: textToFacts(form.canonFactsText),
    details: String(form.details || '').trim(),
  }),
  renderFormExtras: renderCanonLoreFields,
  renderForm: (form, setForm, ctx) => {
    const selectedCharIds: string[] = form.selectedCharIds || [];
    const selectedLocationIds: string[] = form.selectedLocationIds || [];

    const toggleCharacter = (charId: string) => {
      setForm(prev => ({
        ...prev,
        selectedCharIds: selectedCharIds.includes(charId)
          ? selectedCharIds.filter(id => id !== charId)
          : [...selectedCharIds, charId],
      }));
    };

    const toggleLocation = (locationId: string) => {
      setForm(prev => ({
        ...prev,
        selectedLocationIds: selectedLocationIds.includes(locationId)
          ? selectedLocationIds.filter(id => id !== locationId)
          : [...selectedLocationIds, locationId],
      }));
    };

    return (
      <div className="space-y-3.5">
        <div className="space-y-1">
          <Label className="text-xs">Название сюжетной линии *</Label>
          <Input
            value={form.name}
            onChange={e => setForm({ ...form, name: e.target.value })}
            placeholder="Тайна заговора в Совете"
            className="rounded-xl"
          />
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Статус линии</Label>
          <Select
            value={form.status}
            onValueChange={(val: PlotLine['status']) => setForm({ ...form, status: val })}
          >
            <SelectTrigger className="rounded-xl">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="planned">Запланирована</SelectItem>
              <SelectItem value="in_progress">В активном развитии</SelectItem>
              <SelectItem value="abandoned">Оставлена крючком</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-2xs leading-snug text-muted-foreground">
            Закрытие арки вручную не ставится: статус «разрешена», глава закрытия и «как закрыта»
            приходят из текста главы — их фиксирует этап «Мир». Крючок для продолжения удобнее
            отмечать в аудите финала: там сохраняется причина.
          </p>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Суть конфликта и ключевые вехи</Label>
          <Textarea
            value={form.description}
            onChange={e => setForm({ ...form, description: e.target.value })}
            placeholder="Расследование убийства канцлера, ведущее к раскрытию предателя среди союзников..."
            rows={3}
            className="rounded-xl text-xs"
          />
        </div>
        {ctx.characters.length > 0 && (
          <div className="space-y-1.5">
            <Label className="text-xs">Задействованные персонажи</Label>
            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 border rounded-xl border-zinc-200 dark:border-zinc-800">
              {ctx.characters.map(c => {
                const isSelected = selectedCharIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggleCharacter(c.id)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${selectableChipClass(isSelected)}`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {ctx.locations.length > 0 && (
          <div className="space-y-1.5">
            <Label className="text-xs">Где развивается линия (локации)</Label>
            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 border rounded-xl border-zinc-200 dark:border-zinc-800">
              {ctx.locations.map(location => {
                const isSelected = selectedLocationIds.includes(location.id);
                return (
                  <button
                    key={location.id}
                    type="button"
                    aria-pressed={isSelected}
                    data-testid={`plotline-location-${location.id}`}
                    onClick={() => toggleLocation(location.id)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${selectableChipClass(isSelected)}`}
                  >
                    {location.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  },
  renderBadges: line => (
    <>
      <EntityStatusBadge kind="plotLines" status={line.status} />
      {isCompacted(line) ? <CompactedBadge /> : null}
    </>
  ),
  renderDetail: (line, ctx) => {
    const involved = (line.involvedCharacters || [])
      .map(id => ctx.characters.find(c => c.id === id))
      .filter(Boolean);
    const involvedPlaces = (line.involvedLocations || [])
      .map(id => ctx.locations.find(location => location.id === id))
      .filter(Boolean);

    return (
      <div className="space-y-4">
        <DetailDescription text={line.description} placeholder="Описание отсутствует." />

        {line.status === 'resolved' || line.status === 'abandoned' ? (
          <div className="space-y-2 rounded-2xl border border-zinc-200/80 p-3 dark:border-zinc-800">
            <DetailField label="Глава закрытия" icon={<CheckCircle2 className="w-3.5 h-3.5 text-success" />}>
              {typeof line.resolutionChapter === 'number' && line.resolutionChapter > 0
                ? `Глава ${line.resolutionChapter}`
                : 'не зафиксирована'}
            </DetailField>
            <DetailField label="Как закрыта" icon={<GitBranch className="w-3.5 h-3.5 text-primary" />}>
              {line.resolutionSummary?.trim() || 'не зафиксировано'}
            </DetailField>
            <p className="text-2xs leading-snug text-muted-foreground">
              Факт из текста главы. Меняется только прогоном этапа «Мир», вручную не редактируется.
            </p>
          </div>
        ) : null}

        {involved.length > 0 ? (
          <DetailField
            label="Задействованные персонажи"
            icon={<Users className="w-3.5 h-3.5 text-primary" />}
          >
            <div className="flex flex-wrap gap-1.5">
              {involved.map(c => (
                <span
                  key={c!.id}
                  className="px-2 py-0.5 rounded-lg bg-primary/10 dark:bg-primary/15 text-primary dark:text-primary text-2xs font-medium"
                >
                  {c!.name}
                </span>
              ))}
            </div>
          </DetailField>
        ) : null}

        {involvedPlaces.length > 0 ? (
          <DetailField
            label="Где развивается линия"
            icon={<MapPin className="w-3.5 h-3.5 text-info" />}
          >
            <div className="flex flex-wrap gap-1.5">
              {involvedPlaces.map(place => (
                <span
                  key={place!.id}
                  className="px-2 py-0.5 rounded-lg bg-info/10 dark:bg-info/15 text-info text-2xs font-medium"
                >
                  {place!.name}
                </span>
              ))}
            </div>
          </DetailField>
        ) : null}

        <CanonLoreDetail entity={line} />
      </div>
    );
  },
};
