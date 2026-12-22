import React, { useEffect, useState } from 'react';
import { usePipelineStore } from '../../stores/usePipelineStore';
import { useAgentConfigs } from '../../stores/useAgentConfigs';
import { PipelineHealthPanel } from './PipelineHealthPanel';
import { PipelinePresetList } from './PipelinePresetList';
import { PipelineStageCard } from './PipelineStageCard';
import { PipelineServiceAgents } from './PipelineServiceAgents';
import { PipelineDefaultChannel } from './PipelineDefaultChannel';
import { SubTabHeader } from './SubTabHeader';
import { useBookStore } from '../../stores/useBookStore';
import { Pipeline, PipelineStage } from '../../types/pipeline';
import { DEFAULT_EXTERNAL_CHAT_ID } from '../../data/externalChats';
import { bookKind, workTypeProfile } from '../../data/workTypes';
import { resolveBookPipeline, resolveWorldChannel } from '../../utils/pipelineResolve';
import {
  isArchivedPipeline,
  isBuiltInPipeline,
  presetsForKind as splitPresetsByKind,
} from '../../data/pipelines';
import { insertBeforeWorld } from '../projects/setupWizardConfig';
import { Button } from '../ui/button';
import { EmptyBlock } from '../ui/empty-row';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { showError, showSuccess } from '../../utils/toast';
import { askConfirm } from '../../utils/confirmAction';
import { GitBranch, Plus, Copy, Trash2, MoreHorizontal, Save } from 'lucide-react';

function genStageId(): string {
  return `stage_${Math.random().toString(36).substring(2, 7)}`;
}

/**
 * Конструктор пайплайнов: глобальные пресеты + переопределение под книгу.
 *
 * Карточка этапа живёт в `PipelineStageCard` (номер шага, поля и футер с
 * оценкой), здесь остаются шапка под-вкладки, область книги и операции над
 * списком этапов. «Здоровье пайплайна» стоит **под** этапами: правка этапа
 * больше не двигает список вверх-вниз.
 */
export const PipelinesPanel: React.FC = () => {
  const allPipelines = usePipelineStore(s => s.pipelines);
  const presetsForKind = usePipelineStore(s => s.presetsForKind);
  const activePresetId = usePipelineStore(s => s.activePresetId);
  const setActivePreset = usePipelineStore(s => s.setActivePreset);
  const addPipeline = usePipelineStore(s => s.addPipeline);
  const duplicatePipeline = usePipelineStore(s => s.duplicatePipeline);
  const updatePipeline = usePipelineStore(s => s.updatePipeline);
  const removePipeline = usePipelineStore(s => s.removePipeline);
  const renamePipeline = usePipelineStore(s => s.renamePipeline);

  const currentBook = useBookStore(s => s.currentBook);
  // Промпты этапов — набора открытой книги: иначе сборник показывал бы книжные
  // тексты агентов, а книга — тексты сборника.
  const configs = useAgentConfigs(currentBook);
  const setBookPipeline = useBookStore(s => s.setBookPipeline);

  // Сборник не предлагает книжный контур, а книга и рассказ — контур сборника:
  // свои пресеты типа идут первыми, универсальные остаются доступны.
  const kind = currentBook ? bookKind(currentBook) : undefined;
  // Архивные синонимы («Лёгкий 20/80», «Премиум») остаются в хранилище только
  // для старых книг, но в список выбора не попадают: у двух имён был один состав.
  const visiblePipelines = allPipelines.filter(pipeline => !isArchivedPipeline(pipeline));
  const pipelines = currentBook ? presetsForKind(bookKind(currentBook)) : visiblePipelines;
  // Группы списка: «свои» пресеты типа и универсальные. Без книги группа одна —
  // делить нечего.
  const groups = kind
    ? splitPresetsByKind(allPipelines, kind)
    : { own: [] as Pipeline[], universal: visiblePipelines };
  const ownLabel = kind
    ? kind === 'collection'
      ? 'Пресеты сборника'
      : `Пресеты · ${workTypeProfile(kind).label}`
    : undefined;

  const [editingPresetId, setEditingPresetId] = useState(activePresetId);
  // Область редактирования: глобальный пресет или переопределение под книгу.
  // Список пресетов доступен всегда — иначе после мастера пресеты не выбрать.
  const [scope, setScope] = useState<'global' | 'book'>(currentBook?.pipeline ? 'book' : 'global');

  const bookPipeline = currentBook?.pipeline;
  const hasBookOverride = !!bookPipeline;
  const isEditingBook = scope === 'book' && hasBookOverride;
  const editing: Pipeline | undefined =
    scope === 'book' && bookPipeline
      ? bookPipeline
      : pipelines.find(p => p.id === editingPresetId) || pipelines[0];

  /**
   * Встроенный пресет — только чтение: стор отклоняет запись (`updatePipeline` →
   * `false`), а панель объясняет почему и предлагает копию. Запрет живёт в двух
   * слоях намеренно: стор страхует данные, UI объясняет человеку — молчаливый
   * отказ читался как «кнопка не работает».
   */
  const readOnly = !isEditingBook && isBuiltInPipeline(editing?.id);

  // При смене книги не «залипаем» ни в области переопределения предыдущей, ни в
  // пресете другого типа: показываем тот пайплайн, который реально работает.
  useEffect(() => {
    const nextBook = useBookStore.getState().currentBook;
    setScope(nextBook?.pipeline ? 'book' : 'global');
    const resolvedId = nextBook
      ? resolveBookPipeline(nextBook).id
      : usePipelineStore.getState().activePresetId;
    const visible = nextBook
      ? presetsForKind(bookKind(nextBook))
      : usePipelineStore.getState().pipelines;
    setEditingPresetId(
      visible.some(p => p.id === resolvedId) ? resolvedId : (visible[0]?.id ?? resolvedId)
    );
  }, [currentBook?.id, presetsForKind]);

  // Служебные агенты (Архитектор книги, Адаптер промптов) не привязываются к этапам.
  const agentOptions = Object.values(configs)
    .filter(a => !a.meta)
    .sort((a, b) => (a.builtIn ? 0 : 1) - (b.builtIn ? 0 : 1));

  /**
   * Запись с честным отказом: `updatePipeline` возвращает `false` у встроенного
   * пресета, и раньше результат игнорировался — правка молча исчезала.
   */
  const persistEditing = (next: Pipeline) => {
    if (isEditingBook) {
      setBookPipeline(next);
      return;
    }
    if (!updatePipeline(next)) {
      showError('Встроенный пресет только для чтения — создайте копию');
    }
  };

  const updateStage = (index: number, partial: Partial<PipelineStage>) => {
    if (!editing || readOnly) return;
    const stages = editing.stages.map((s, i) => (i === index ? { ...s, ...partial } : s));
    persistEditing({ ...editing, stages });
  };

  const moveStage = (index: number, dir: -1 | 1) => {
    if (!editing || readOnly) return;
    const target = index + dir;
    if (target < 0 || target >= editing.stages.length) return;
    const stages = [...editing.stages];
    const [moved] = stages.splice(index, 1);
    stages.splice(target, 0, moved);
    persistEditing({ ...editing, stages });
  };

  const removeStage = (index: number) => {
    if (!editing || readOnly) return;
    persistEditing({ ...editing, stages: editing.stages.filter((_, i) => i !== index) });
  };

  const addStage = () => {
    if (!editing || readOnly) return;
    const firstAgent = agentOptions[0]?.id || 'writer';
    const stage: PipelineStage = {
      id: genStageId(),
      agentId: firstAgent,
      kind: 'prose',
      label: 'Новый этап',
      icon: 'pen',
      enabled: true,
      mode: 'api',
      externalChatId: DEFAULT_EXTERNAL_CHAT_ID,
    };
    // Новый этап встаёт перед «Миром»: обновление Библии мира должно видеть итог
    // всех правок. Ручной перенос «Мира» вверх остаётся возможным — тогда панель
    // здоровья покажет `world-before-revision`.
    persistEditing({ ...editing, stages: insertBeforeWorld(editing.stages, stage) });
  };

  const handleNewPreset = () => {
    const created = addPipeline('Новый пресет');
    setEditingPresetId(created.id);
    setActivePreset(created.id);
    setScope('global');
    showSuccess('Пресет создан');
  };

  /**
   * Копия пресета — единственный путь «править встроенное».
   *
   * После копии область и выбор явно переводятся на неё: копия получает новый
   * `id`, и без этого панель осталась бы на встроенном пресете — действие
   * выглядело как «ничего не произошло».
   */
  const handleDuplicate = () => {
    const sourceId = isEditingBook ? undefined : editing?.id;
    if (!sourceId) return;
    const copy = duplicatePipeline(sourceId);
    if (copy) {
      setScope('global');
      setEditingPresetId(copy.id);
      showSuccess('Копия создана — правьте её: встроенный пресет не меняется');
    }
  };

  const handleRemove = async () => {
    if (!editing || isEditingBook) return;
    const confirmed = await askConfirm({
      title: `Удалить пресет «${editing.name}»?`,
      description:
        'Пресет исчезнет из списка. Книги, назначенные на него, вернутся к пресету по умолчанию.',
      confirmLabel: 'Удалить пресет',
      danger: true,
    });
    if (!confirmed) return;
    removePipeline(editing.id);
    if (editingPresetId === editing.id) setEditingPresetId(activePresetId);
  };

  /**
   * Назначение пресета книге доступно всегда; если у книги есть переопределение,
   * спрашиваем: оно будет снято, и это необратимая потеря правок.
   */
  const assignToBook = async () => {
    if (!currentBook || !editing || isEditingBook) return;
    if (hasBookOverride) {
      const confirmed = await askConfirm({
        title: `Назначить книге пресет «${editing.name}»?`,
        description: 'Переопределение будет снято — правки книжного пайплайна исчезнут.',
        confirmLabel: 'Назначить',
      });
      if (!confirmed) return;
    }
    setBookPipeline(undefined);
    setScope('global');
    useBookStore.getState().updateGenerationConfig({
      ...(currentBook.generationConfig || {
        steps: ['plan', 'text', 'critique', 'revision', 'world'],
        targetChapterCount: 5,
        pauseBetweenChapters: true,
      }),
      pipelineId: editing.id,
    });
    // Глобальный активный пресет здесь не трогаем: «назначить этой книге» — не
    // «сделать пресетом по умолчанию» для всех остальных книг.
    showSuccess(`Пресет «${editing.name}» назначен книге`);
  };

  const overrideForBook = () => {
    if (!currentBook || !editing) return;
    const copy: Pipeline = {
      ...editing,
      id: `${editing.id}_book`,
      name: `${editing.name} (для книги)`,
      stages: editing.stages.map(s => ({ ...s })),
    };
    setBookPipeline(copy);
    setScope('book');
    showSuccess('Пайплайн книги переопределён — правки не влияют на другие книги');
  };

  const clearOverride = async () => {
    const book = useBookStore.getState().currentBook;
    // В книжном контуре живут правки этапов и свои промпты: снятие — потеря без
    // корзины, поэтому спрашиваем так же, как при назначении пресета.
    const confirmed = await askConfirm({
      title: 'Снять переопределение пайплайна?',
      description:
        'Правки этапов и свои промпты этой книги исчезнут. Книга вернётся к глобальному пресету.',
      confirmLabel: 'Снять',
      danger: true,
    });
    if (!confirmed) return;
    setBookPipeline(undefined);
    setScope('global');
    showSuccess(
      book ? 'Переопределение снято — книга снова следует глобальному пресету' : 'Переопределение снято'
    );
  };

  /**
   * Сброс сохранённого канала прогона: старые книги хранили `channel: 'api'` и он
   * молча перекрывал режимы этапов. Возвращаем «как настроено» — режимами снова
   * управляет пресет.
   */
  const handleResetRunChannel = () => {
    const book = useBookStore.getState().currentBook;
    if (!book?.generationConfig) return;
    useBookStore.getState().updateGenerationConfig({
      ...book.generationConfig,
      channel: 'pipeline',
    });
    showSuccess('Режимы этапов снова действуют: канал прогона сброшен');
  };

  const worldChannel = resolveWorldChannel(currentBook);

  return (
    <div className="space-y-5">
      <SubTabHeader
        icon={GitBranch}
        title="Сценарии работы"
        hint="Порядок помощников ИИ для главы: готовые сценарии и сценарий этой книги"
        testId="pipelines-header"
        badge={
          worldChannel === 'external' ? (
            <Badge variant="info" size="sm" data-testid="pipelines-world-channel">
              Мир — внешний чат
            </Badge>
          ) : undefined
        }
        actions={
          <>
            <Button size="sm" onClick={handleNewPreset} className="h-8 gap-1.5 rounded-xl text-xs">
              <Plus className="h-3.5 w-3.5" /> Новый
            </Button>
            {/* Дублирование и удаление редки и опасны — держим их в ⋯, шапка остаётся про «Новый». */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  aria-label="Ещё действия с пайплайном"
                  data-testid="pipelines-overflow"
                  className="h-8 w-8 rounded-xl p-0"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 rounded-xl">
                <DropdownMenuItem
                  onSelect={handleDuplicate}
                  disabled={isEditingBook}
                  data-testid="pipelines-duplicate"
                  className="cursor-pointer gap-2 rounded-lg text-xs"
                >
                  <Copy className="h-4 w-4 text-muted-foreground" /> Дублировать пресет
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={handleRemove}
                  disabled={isEditingBook || editing?.id === 'default'}
                  data-testid="pipelines-remove"
                  className="cursor-pointer gap-2 rounded-lg text-xs text-danger focus:text-danger"
                >
                  <Trash2 className="h-4 w-4" /> Удалить пресет
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      {/* До `xl` двух колонок нет: список пресетов идёт полосой, редактор — сразу
          под ним. На телефоне конец списка и начало этапов больше не разделяют
          два экрана. */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Список пресетов и карточка книги */}
        <PipelinePresetList
          groups={groups}
          ownLabel={ownLabel}
          activePresetId={activePresetId}
          editingId={editing?.id}
          isEditingBook={isEditingBook}
          scope={scope}
          hasBookOverride={hasBookOverride}
          bookTitle={currentBook?.title}
          onSelectPreset={id => {
            setScope('global');
            setEditingPresetId(id);
          }}
          onScopeChange={setScope}
          onAssignToBook={() => void assignToBook()}
          onOverrideForBook={overrideForBook}
          onClearOverride={() => void clearOverride()}
        />

        {/* Редактор выбранного пайплайна */}
        <div className="xl:col-span-8">
          {!editing ? (
            <EmptyBlock
              testId="pipelines-empty"
              title="Пайплайн не выбран"
              hint="Выберите пресет слева или создайте свой: этапы, их режимы и модели."
            />
          ) : (
            // Внешняя рамка области редактирования убрана: карточки этапов сами
            // несут рамку и тень, и внутри неё они читались «коробкой в коробке».
            <div className="space-y-4">
              <div className="space-y-1.5 border-b border-zinc-100 pb-4 dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-2">
                {/* Встроенный пресет читается, а не «сереет»: серое поле всё ещё
                    обещает ввод, которого нет. Имя — текст, правка — в копии. */}
                {readOnly ? (
                  <span
                    data-testid="pipelines-name-readonly"
                    className="flex h-8 min-w-40 flex-1 items-center px-1.5 text-sm font-bold text-zinc-900 dark:text-zinc-100"
                  >
                    {editing.name}
                  </span>
                ) : (
                  <Input
                    value={editing.name}
                    onChange={e => {
                      if (isEditingBook) persistEditing({ ...editing, name: e.target.value });
                      else if (!renamePipeline(editing.id, e.target.value)) {
                        showError('Встроенный пресет только для чтения — создайте копию');
                      }
                    }}
                    aria-label="Название пайплайна"
                    className="h-8 min-w-40 flex-1 rounded-lg border-transparent bg-transparent px-1.5 text-sm font-bold shadow-none hover:border-zinc-200 focus:border-primary/40 dark:hover:border-zinc-700"
                  />
                )}
                {isEditingBook ? (
                  <Badge variant="warning" size="sm">
                    Пайплайн книги
                  </Badge>
                ) : readOnly ? (
                  <Badge variant="muted" size="sm" data-testid="pipelines-builtin-badge">
                    встроенный
                  </Badge>
                ) : (
                  <Badge variant="accent" size="sm">
                    свой пресет
                  </Badge>
                )}
                {readOnly && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleDuplicate}
                    data-testid="pipelines-copy-builtin"
                    className="h-7 gap-1.5 rounded-lg text-2xs"
                  >
                    <Copy className="h-3.5 w-3.5" /> Создать свою копию
                  </Button>
                )}
              </div>

              {/* Описание правится там же, где имя: в списке оно видно у всех
                  пресетов, и у своего пресета должно быть чем его заполнить. */}
              {!readOnly && (
                <Input
                  value={editing.description ?? ''}
                  onChange={e => persistEditing({ ...editing, description: e.target.value })}
                  placeholder="Короткое описание: что делает пресет"
                  aria-label="Описание пресета"
                  data-testid="pipelines-description"
                  className="h-8 rounded-lg border-transparent bg-transparent px-1.5 text-2xs shadow-none hover:border-zinc-200 focus:border-primary/40 dark:hover:border-zinc-700"
                />
              )}
              </div>

              {/* Список этапов — карточки с номерами. Связующей линии между ними
                  нет: абсолютная линия внутри карточки пересекала сетку полей и
                  разделитель футера и читалась обрывком под каждым номером.
                  Последовательность держат номера в кружках и `aria-label`
                  «Этап N из M»; зазор — одна ступень `space-y-2.5`. */}
              <div className="space-y-2.5">
                {editing.stages.map((stage, index) => (
                  <PipelineStageCard
                    key={stage.id}
                    stage={stage}
                    index={index}
                    total={editing.stages.length}
                    book={currentBook}
                    isEditingBook={isEditingBook}
                    readOnly={readOnly}
                    onUpdate={partial => updateStage(index, partial)}
                    onMove={direction => moveStage(index, direction)}
                    onRemove={() => removeStage(index)}
                  />
                ))}

                <Button
                  variant="outline"
                  onClick={addStage}
                  disabled={readOnly}
                  data-testid="pipelines-add-stage"
                  className="w-full gap-1.5 rounded-xl text-xs"
                >
                  <Plus className="h-3.5 w-3.5" /> Добавить этап
                </Button>
              </div>

              {/* Здоровье — под этапами: правка этапа не двигает список. */}
              <PipelineHealthPanel
                stages={editing.stages}
                book={currentBook}
                onResetRunChannel={currentBook ? handleResetRunChannel : undefined}
              />

              {/* Подвал говорит правду: у встроенного пресета нечего «сохранять
                  автоматически» — правки идут в копию. Порядок этапов печатают
                  сами карточки, второй копии не нужно. */}
              <div className="flex items-center gap-2 rounded-xl bg-zinc-50 p-3 text-2xs text-muted-foreground dark:bg-zinc-900">
                <Save className="h-3.5 w-3.5" />
                {readOnly
                  ? 'Встроенный пресет — только чтение. Правьте копию.'
                  : `Изменения сохраняются автоматически${
                      isEditingBook ? ' в книге' : ' в своём пресете'
                    }.`}
              </div>

              {/* Канал по умолчанию — один глобальный выбор на всё приложение. */}
              <PipelineDefaultChannel />

              {/* Служебные агенты: выбор этапов не отменяет то, что книга делает
                  сама. Канал здесь только для чтения (резолвер + настройка
                  агента в «Агентах»). */}
              <PipelineServiceAgents book={currentBook} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
