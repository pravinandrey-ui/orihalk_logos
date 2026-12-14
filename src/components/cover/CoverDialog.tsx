import React, { useMemo, useRef, useState } from 'react';
import { BookOpen, ImagePlus, Loader2, Trash2, Upload, Download } from 'lucide-react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Checkbox } from '../ui/checkbox';
import { SegmentedControl } from '../ui/segmented-control';
import { useBookStore } from '../../stores/useBookStore';
import { askConfirm } from '../../utils/confirmAction';
import { showError, showSuccess } from '../../utils/toast';
import { reportError } from '../../utils/errorReporter';
import {
  assetDataUri,
  defaultCover,
  type BookAsset,
  type BookCover,
} from '../../types/cover';
import { putAsset, getAsset, removeAsset } from '../../utils/storage/assetStore';
import { coverThumbAssetId } from '../../hooks/useCoverTile';
import { MAX_COVER_SIDE, readImageFile } from '../../utils/imageIngest';
import {
  downloadDataUri,
  renderCoverPng,
  renderCoverThumb,
} from '../../utils/coverRender';
import { buildCoverPromptFallback, runCoverArtist } from '../../agents/runner/coverPrompts';
import { launchMetaChannel } from '../../utils/launchChannel';
import { CoverPreview } from './CoverPreview';
import { CoverPromptPanel } from './CoverPromptPanel';
import { useCoverTarget } from './useCoverTarget';
import type { CoverDialogProps } from './coverDialogTypes';

/**
 * Диалог «Обложка книги».
 *
 * Слева — живое превью 2:3, справа — четыре блока: изображение, текст, оформление
 * и промпт. Приложение **не генерирует** картинки: агент готовит заказ для
 * внешнего генератора, автор загружает результат и правит текст.
 *
 * Байты едут в `assets` (ленивый store), а в книгу пишутся только id и строки —
 * иначе каждое автосохранение текста тащило бы сотни килобайт base64.
 */
export const CoverDialog: React.FC<CoverDialogProps> = ({ open, onOpenChange, bookId }) => {
  const setBookCoverFor = useBookStore(state => state.setBookCoverFor);
  const [busy, setBusy] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [hookBusy, setHookBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Крупное превью на телефоне: миниатюра в строке с кнопками мелкая, поэтому
  // «Открыть превью» разворачивает тот же компонент ниже — без второго листа
  // поверх первого (вложенные `MobileSheet` борются за фокус и свайп).
  const [previewOpen, setPreviewOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Книга-цель, черновик и картинка: адрес (`bookId`), догрузка закрытой книги и
  // сброс черновика по факту смены цели живут в своём хуке.
  const {
    book,
    loading,
    draft,
    setDraft,
    patch,
    imageUri,
    setImageUri,
    openedWithRef,
    uploadedRef,
  } = useCoverTarget(open, bookId, () => setNotice(null));

  const canSave = Boolean(book);

  /** Записать миниатюру карточки: она читается лениво и живёт отдельной записью. */
  const writeThumb = async (cover: BookCover, asset: BookAsset) => {
    if (!book) return;
    const thumb = await renderCoverThumb(cover, asset);
    if (!thumb) return;
    await putAsset({
      id: coverThumbAssetId(book.id),
      bookId: book.id,
      kind: 'cover-thumb',
      mime: thumb.mime,
      width: thumb.width,
      height: thumb.height,
      sizeBytes: thumb.sizeBytes,
      createdAt: Date.now(),
      data: thumb.data,
    });
  };

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !book) return;
    setBusy(true);
    try {
      const ingested = await readImageFile(file, MAX_COVER_SIDE);
      const asset: BookAsset = {
        id: `cover-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        bookId: book.id,
        kind: 'cover',
        mime: ingested.mime,
        name: file.name,
        width: ingested.width,
        height: ingested.height,
        sizeBytes: ingested.sizeBytes,
        createdAt: Date.now(),
        data: ingested.data,
      };
      const result = await putAsset(asset);
      if (!result.ok) {
        showError(result.error ?? 'Не удалось сохранить обложку');
        return;
      }
      uploadedRef.current = asset.id;
      setImageUri(assetDataUri(asset));
      patch({ assetId: asset.id });
    } catch (error) {
      reportError(error, 'cover-upload');
      showError('Не удалось прочитать файл изображения');
    } finally {
      setBusy(false);
    }
  };

  /**
   * Собрать промпт по книге.
   *
   * Канал решает шов (`launchMetaChannel`): сессия рабочей зоны → канал прогона →
   * настройка. При внешнем канале тихого вызова API нет, поэтому автор получает
   * тот же промпт шаблоном и пояснение, где взять «умный» вариант. Ошибка модели
   * тоже не оставляет пустое поле.
   */
  const collectPrompt = async (mode: 'template' | 'ai') => {
    if (!book) return;
    setCollecting(true);
    setNotice(null);
    try {
      if (mode === 'template') {
        const fallback = buildCoverPromptFallback({ ...book, cover: draft });
        patch({
          prompt: fallback.imagePrompt,
          negativePrompt: fallback.negativePrompt,
          promptSource: 'template',
          title: draft.title?.trim() || fallback.title,
          author: draft.author || fallback.author,
          // Крючок по умолчанию не заполняем: автор включает его сам.
        });
        setNotice('Промпт собран по шаблону: жанр, мир и композиция без обращения к модели.');
        return;
      }

      // Явный выбор «С ИИ» не зависит от сессионного канала: если ключ/локальный
      // провайдер настроен, агент попробует ответить даже при сегменте «Чат».
      const suggestion = await runCoverArtist(book);
      if (suggestion) {
        patch({
          prompt: suggestion.imagePrompt,
          negativePrompt: suggestion.negativePrompt,
          promptSource: 'ai',
          title: draft.title?.trim() || suggestion.title || book.title,
          author: suggestion.author || draft.author,
          styleNotes: suggestion.styleNotes,
          // Строка-крючок остаётся пустой: это решение автора, а не дефолт.
        });
        setNotice(
          suggestion.styleNotes ||
            'Промпт собран агентом по книге. Проверьте текст обложки перед сохранением.'
        );
      } else {
        const fallback = buildCoverPromptFallback({ ...book, cover: draft });
        patch({
          prompt: fallback.imagePrompt,
          negativePrompt: fallback.negativePrompt,
          promptSource: 'template',
          title: draft.title?.trim() || fallback.title,
          author: draft.author || fallback.author,
        });
        const channel = launchMetaChannel(book, 'coverArtist');
        setNotice(
          channel === 'external'
            ? 'ИИ недоступен в текущем канале: собран шаблон. Для ответа модели выберите API-канал или настройте локальный провайдер.'
            : 'Модель не ответила — собран шаблон по жанру и миру книги. Его можно поправить вручную.'
        );
      }
    } finally {
      setCollecting(false);
    }
  };

  const suggestHook = async () => {
    if (!book) return;
    setHookBusy(true);
    setNotice(null);
    try {
      const suggestion = await runCoverArtist(book);
      if (suggestion?.tagline?.trim()) {
        patch({ tagline: suggestion.tagline.trim().slice(0, 60) });
        setNotice('Крючок предложен агентом. Проверьте и поправьте под свою интонацию.');
      } else {
        setNotice('Агент не предложил крючок. Оставьте своё или попробуйте ещё раз.');
      }
    } finally {
      setHookBusy(false);
    }
  };

  const save = async () => {
    if (!book) return;
    const cover: BookCover = {
      ...draft,
      title: draft.title?.trim() || book.title,
      updatedAt: Date.now(),
    };
    setBookCoverFor(book.id, cover);
    if (cover.assetId) {
      const asset = await getAsset(book.id, cover.assetId);
      if (asset) await writeThumb(cover, asset);
    }
    showSuccess('Обложка сохранена');
    onOpenChange(false);
  };

  const removeCover = async () => {
    if (!book) return;
    const ok = await askConfirm({
      title: 'Убрать обложку?',
      description: 'Изображение будет удалено из хранилища. При необходимости его можно загрузить снова.',
      confirmLabel: 'Убрать обложку',
      danger: true,
    });
    if (!ok) return;
    const assetId = book.cover?.assetId;
    setBookCoverFor(book.id, undefined);
    if (assetId) {
      await removeAsset(book.id, assetId);
      await removeAsset(book.id, coverThumbAssetId(book.id));
    }
    setDraft(defaultCover(book.title));
    setImageUri(null);
    onOpenChange(false);
  };

  const downloadPng = async () => {
    if (!book || !draft.assetId) return;
    const asset = await getAsset(book.id, draft.assetId);
    const uri = await renderCoverPng(draft, asset ?? undefined, { width: 900 });
    if (!uri) {
      showError('Не удалось собрать обложку PNG');
      return;
    }
    downloadDataUri(uri, `${book.title || 'cover'}-cover.png`);
  };

  /** Отмена после загрузки файла: вложение-сирота не должно остаться в книге. */
  const handleOpenChange = async (next: boolean) => {
    if (!next && book) {
      const uploaded = uploadedRef.current;
      if (uploaded && uploaded !== openedWithRef.current) {
        await removeAsset(book.id, uploaded);
      }
    }
    onOpenChange(next);
  };

  const positionOptions = useMemo(
    () => [
      { id: 'bottom', label: 'Снизу' },
      { id: 'top', label: 'Сверху' },
    ],
    []
  );
  const alignOptions = useMemo(
    () => [
      { id: 'center', label: 'По центру' },
      { id: 'left', label: 'Слева' },
    ],
    []
  );
  const inkOptions = useMemo(
    () => [
      { id: 'light', label: 'Светлый' },
      { id: 'dark', label: 'Тёмный' },
    ],
    []
  );

  // Адресованная книга читается асинхронно: «Книга не найдена» на этом месте
  // врало бы — книга есть, её просто ещё читают.
  if (!book) {
    return (
      <ModalShell
        open={open}
        onOpenChange={onOpenChange}
        title="Обложка книги"
        description="Изображение, текст поверх и промпт для внешнего генератора"
        icon={<BookOpen className="h-5 w-5" />}
        size="3xl"
        testId="cover-dialog"
      >
        <div className="p-8 text-center text-sm text-muted-foreground" data-testid="cover-loading">
          {loading ? 'Загружаю книгу…' : 'Книга не найдена.'}
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      open={open}
      onOpenChange={next => void handleOpenChange(next)}
      title="Обложка книги"
      description="Изображение, текст поверх и промпт для внешнего генератора"
      icon={<BookOpen className="h-5 w-5" />}
      size="3xl"
      testId="cover-dialog"
      footer={
        <>
          <Button
            variant="ghost"
            size="sm"
            data-testid="cover-remove"
            onClick={() => void removeCover()}
            disabled={!book.cover && !draft.assetId}
            className="gap-1.5 rounded-xl text-destructive hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Убрать обложку
          </Button>
          <Button
            variant="outline"
            size="sm"
            data-testid="cover-download-png"
            onClick={() => void downloadPng()}
            disabled={!draft.assetId || busy}
            className="gap-1.5 rounded-xl"
          >
            <Download className="h-3.5 w-3.5" />
            Скачать обложку PNG
          </Button>
          <Button
            size="sm"
            data-testid="cover-save"
            onClick={() => void save()}
            disabled={!canSave || busy}
            className="gap-1.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
          >
            Сохранить
          </Button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
        {/* До `md` превью — миниатюра 2:3 в одну строку с кнопками: прежняя
            обложка во всю ширину съедала экран листа, и до текста было не
            долистать. На `md+` — прежний левый столбец 240px. */}
        <div className="space-y-2">
          <div className="flex gap-3 md:block md:space-y-2">
            <CoverPreview
              imageUri={imageUri}
              cover={draft}
              fallbackTitle={book.title}
              className="w-24 shrink-0 md:w-full"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                data-testid="cover-file-input"
                onChange={handleFile}
              />
              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="cover-upload"
                  disabled={busy}
                  // На телефоне подпись «Картинка уменьшается…» уходит в `title`:
                  // отдельная строка там дороже, чем подсказка на кнопке.
                  title={`Картинка уменьшается до ${MAX_COVER_SIDE}px по длинной стороне и хранится в книге.`}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 flex-1 gap-1.5 rounded-xl text-xs md:h-9"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  {draft.assetId ? 'Заменить' : 'Загрузить файл'}
                </Button>
                {draft.assetId && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      patch({ assetId: undefined });
                      setImageUri(null);
                    }}
                    className="h-8 gap-1.5 rounded-xl px-2 text-xs text-muted-foreground"
                    aria-label="Убрать изображение"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  data-testid="cover-preview-open"
                  aria-expanded={previewOpen}
                  onClick={() => setPreviewOpen(value => !value)}
                  className="h-8 gap-1.5 rounded-xl px-2 text-xs text-muted-foreground md:hidden"
                >
                  {previewOpen ? 'Скрыть превью' : 'Открыть превью'}
                </Button>
              </div>
              <p className="hidden text-2xs leading-relaxed text-muted-foreground md:block">
                Картинка уменьшается до {MAX_COVER_SIDE}px по длинной стороне и хранится в книге.
              </p>
            </div>
          </div>
          {previewOpen && (
            <CoverPreview
              testId="cover-preview-large"
              imageUri={imageUri}
              cover={draft}
              fallbackTitle={book.title}
              className="mx-auto w-56 md:hidden"
            />
          )}
        </div>

        <div className="space-y-5">
          <section className="space-y-2" data-testid="cover-text-block">
            <h3 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">Текст на обложке</h3>
            <Input
              value={draft.title ?? ''}
              data-testid="cover-title-input"
              placeholder="Название на обложке"
              onChange={event => patch({ title: event.target.value })}
              className="h-9 rounded-xl text-sm"
            />
            <Input
              value={draft.author ?? ''}
              data-testid="cover-author-input"
              placeholder="Автор"
              onChange={event => patch({ author: event.target.value })}
              className="h-9 rounded-xl text-sm"
            />
            <div className="flex gap-1.5">
              <Input
                value={draft.tagline ?? ''}
                data-testid="cover-tagline-input"
                placeholder="Строка-крючок (до 60 символов)"
                maxLength={60}
                onChange={event => patch({ tagline: event.target.value })}
                className="h-9 rounded-xl text-sm"
              />
              <Button
                size="sm"
                variant="outline"
                className="h-9 shrink-0 rounded-xl text-2xs"
                data-testid="cover-suggest-hook"
                disabled={hookBusy || collecting}
                onClick={() => void suggestHook()}
              >
                {hookBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                Предложить
              </Button>
            </div>
            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
              <Checkbox
                checked={draft.showText}
                onCheckedChange={checked => patch({ showText: Boolean(checked) })}
                data-testid="cover-show-text"
              />
              Показывать текст на обложке
            </label>
          </section>

          <section className="space-y-2" data-testid="cover-design-block">
            <h3 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">Оформление</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <span className="text-2xs text-muted-foreground">Положение</span>
                <SegmentedControl
                  value={draft.position}
                  onChange={value => patch({ position: value as BookCover['position'] })}
                  options={positionOptions}
                  ariaLabel="Положение текста"
                  size="sm"
                  fill
                />
              </div>
              <div className="space-y-1">
                <span className="text-2xs text-muted-foreground">Выравнивание</span>
                <SegmentedControl
                  value={draft.align}
                  onChange={value => patch({ align: value as BookCover['align'] })}
                  options={alignOptions}
                  ariaLabel="Выравнивание текста"
                  size="sm"
                  fill
                />
              </div>
              <div className="space-y-1">
                <span className="text-2xs text-muted-foreground">Тон текста</span>
                <SegmentedControl
                  value={draft.ink}
                  onChange={value => patch({ ink: value as BookCover['ink'] })}
                  options={inkOptions}
                  ariaLabel="Тон текста"
                  size="sm"
                  fill
                />
              </div>
              <label className="mt-4 flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                <Checkbox
                  checked={draft.scrim}
                  onCheckedChange={checked => patch({ scrim: Boolean(checked) })}
                  data-testid="cover-scrim"
                />
                Затемнение под текстом
              </label>
            </div>
          </section>

          <CoverPromptPanel
            cover={draft}
            book={book}
            onChange={patch}
            onCollect={mode => void collectPrompt(mode)}
            collecting={collecting}
            notice={notice}
          />
        </div>
      </div>

    </ModalShell>
  );
};
