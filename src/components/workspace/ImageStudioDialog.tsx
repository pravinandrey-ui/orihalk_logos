/**
 * «Изображение»: заказ, локальная генерация и привязка к главе или сущности.
 *
 * Генерация идёт в локальный OpenAI-совместимый endpoint (`--images qwen-image`).
 * Если сервер не настроен, остаётся загрузка готового файла — тот же путь, что у
 * обложки. Картинка хранится вложениями книги, а в сущности/главе остаётся id.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { CopyButton } from '../ui/copy-button';
import { useBookStore } from '../../stores/useBookStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { putAsset } from '../../utils/storage/assetStore';
import { formatImageMarker } from '../../utils/editorMarkup';
import { MAX_ILLUSTRATION_SIDE, readImageFile, formatImageSize } from '../../utils/imageIngest';
import {
  buildIllustrationPrompt,
  generateIllustration,
  listImageSubjects,
  type GeneratedImage,
  type ImageSubject,
} from '../../utils/imageStudio';
import { showSuccess } from '../../utils/toast';
import { reportError } from '../../utils/errorReporter';
import { assetDataUri } from '../../types/cover';
import { AI_GENERATE, COVER, ILLUSTRATION } from '../icons/semantics';
import { BUSY } from '../icons/uiGlyphs';

interface ImageStudioDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function endpointFromSettings(): string {
  const base = (useSettingsStore.getState().settings.local.baseUrl || '').replace(/\/+$/, '');
  if (!base) return 'http://127.0.0.1:8080/v1';
  return /\/v1$/i.test(base) ? base : `${base}/v1`;
}

function assetId(): string {
  return `image-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export const ImageStudioDialog: React.FC<ImageStudioDialogProps> = ({ open, onOpenChange }) => {
  const book = useBookStore(state => state.currentBook);
  const activeChapterId = useBookStore(state => state.activeChapterId);
  const updateChapterContent = useBookStore(state => state.updateChapterContent);
  const updateCharacter = useBookStore(state => state.updateCharacter);
  const updateLocation = useBookStore(state => state.updateLocation);
  const updateItem = useBookStore(state => state.updateItem);

  const subjects = useMemo(() => (book ? listImageSubjects(book) : []), [book]);
  const bookRef = useRef(book);
  useEffect(() => {
    bookRef.current = book;
  }, [book]);
  const subjectsRef = useRef(subjects);
  useEffect(() => {
    subjectsRef.current = subjects;
  }, [subjects]);
  const [subjectKey, setSubjectKey] = useState('');
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [endpoint, setEndpoint] = useState('http://127.0.0.1:8080/v1');
  const [imageModel, setImageModel] = useState('qwen-image');
  const [image, setImage] = useState<GeneratedImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const subject: ImageSubject | null =
    subjects.find(item => `${item.kind}:${item.id}` === subjectKey) ?? subjects[0] ?? null;

  useEffect(() => {
    const current = bookRef.current;
    if (!open || !current) return;
    const list = subjectsRef.current;
    const initial =
      activeChapterId && list.some(item => item.kind === 'chapter' && item.id === activeChapterId)
        ? `chapter:${activeChapterId}`
        : list[0]
          ? `${list[0].kind}:${list[0].id}`
          : '';
    setSubjectKey(initial);
    setImage(null);
    setError(null);
    setBusy(false);
    setEndpoint(endpointFromSettings());
    if (list[0]) {
      const first = list.find(item => `${item.kind}:${item.id}` === initial) ?? list[0];
      const built = buildIllustrationPrompt(current, first);
      setPrompt(built.prompt);
      setNegativePrompt(built.negativePrompt);
    }
  }, [open, book?.id, activeChapterId]);

  if (!book) return null;

  const chooseSubject = (key: string) => {
    setSubjectKey(key);
    setImage(null);
    setError(null);
    const next = subjects.find(item => `${item.kind}:${item.id}` === key);
    if (next) {
      const built = buildIllustrationPrompt(book, next);
      setPrompt(built.prompt);
      setNegativePrompt(built.negativePrompt);
    }
  };

  const generate = async () => {
    if (!prompt.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const generated = await generateIllustration(prompt, {
        baseUrl: endpoint,
        model: imageModel,
      });
      setImage(generated);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось сгенерировать изображение.');
    } finally {
      setBusy(false);
    }
  };

  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const ingested = await readImageFile(file, MAX_ILLUSTRATION_SIDE);
      setImage({
        data: ingested.data,
        mime: ingested.mime,
        width: ingested.width,
        height: ingested.height,
        sizeBytes: ingested.sizeBytes,
      });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось прочитать изображение.');
    } finally {
      setBusy(false);
    }
  };

  const attach = async () => {
    if (!image || !subject) return;
    setBusy(true);
    setError(null);
    try {
      const id = assetId();
      const stored = await putAsset({
        id,
        bookId: book.id,
        kind: subject.kind === 'chapter' ? 'illustration' : 'entity-image',
        mime: image.mime,
        name: `${subject.kind}-${subject.id}`,
        width: image.width,
        height: image.height,
        sizeBytes: image.sizeBytes,
        createdAt: Date.now(),
        data: image.data,
      });
      if (!stored.ok) {
        setError(stored.error ?? 'Не удалось сохранить изображение.');
        return;
      }

      if (subject.kind === 'chapter') {
        const chapter = book.chapters.find(item => item.id === subject.id);
        if (!chapter) throw new Error('Глава не найдена.');
        const marker = formatImageMarker(id, subject.name);
        const content = (chapter.content || '').trimEnd();
        updateChapterContent(chapter.id, content ? `${content}\n\n${marker}` : marker);
      } else {
        const entity =
          subject.kind === 'character'
            ? book.entities.characters.find(item => item.id === subject.id)
            : subject.kind === 'location'
              ? book.entities.locations.find(item => item.id === subject.id)
              : book.entities.items.find(item => item.id === subject.id);
        if (!entity) throw new Error('Сущность не найдена.');
        const next = { ...entity, imageAssetId: id };
        if (subject.kind === 'character') updateCharacter(next as typeof entity);
        else if (subject.kind === 'location') updateLocation(next as typeof entity);
        else updateItem(next as typeof entity);
      }
      showSuccess(
        subject.kind === 'chapter'
          ? 'Иллюстрация вставлена в главу'
          : 'Изображение сохранено в карточке'
      );
      onOpenChange(false);
    } catch (e: unknown) {
      reportError(e, 'image-studio.attach');
      setError(e instanceof Error ? e.message : 'Не удалось прикрепить изображение.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      icon={<COVER className="h-5 w-5" />}
      title="Изображение"
      description="Кадр для главы, персонажа, локации или предмета — локальным генератором или файлом"
      testId="image-studio-dialog"
      footer={
        <>
          <Button variant="outline" className="rounded-xl text-xs" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button
            className="rounded-xl text-xs"
            data-testid="image-studio-attach"
            disabled={!image || busy}
            onClick={() => void attach()}
          >
            {subject?.kind === 'chapter' ? 'Вставить в главу' : 'Сохранить'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label className="block space-y-1">
          <span className="text-2xs font-semibold text-muted-foreground">Что рисуем</span>
          <select
            value={subject ? `${subject.kind}:${subject.id}` : ''}
            data-testid="image-studio-subject"
            onChange={event => chooseSubject(event.target.value)}
            className="h-9 w-full rounded-xl border border-border bg-card px-2 text-xs"
          >
            {subjects.map(item => (
              <option key={`${item.kind}:${item.id}`} value={`${item.kind}:${item.id}`}>
                {item.name}
              </option>
            ))}
          </select>
        </label>

        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-2xs font-semibold text-muted-foreground">Адрес генератора</span>
            <input
              value={endpoint}
              data-testid="image-studio-endpoint"
              onChange={event => setEndpoint(event.target.value)}
              className="h-9 w-full rounded-xl border border-border bg-card px-2 text-xs"
            />
          </label>
          <label className="space-y-1">
            <span className="text-2xs font-semibold text-muted-foreground">Модель изображения</span>
            <input
              value={imageModel}
              data-testid="image-studio-model"
              onChange={event => setImageModel(event.target.value)}
              className="h-9 w-full rounded-xl border border-border bg-card px-2 text-xs"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-2xs font-semibold text-muted-foreground">Промпт</span>
          <Textarea
            value={prompt}
            data-testid="image-studio-prompt"
            onChange={event => setPrompt(event.target.value)}
            className="min-h-[110px] rounded-xl text-xs leading-relaxed"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-2xs font-semibold text-muted-foreground">Негативный промпт</span>
          <Textarea
            value={negativePrompt}
            data-testid="image-studio-negative"
            onChange={event => setNegativePrompt(event.target.value)}
            className="min-h-[54px] rounded-xl text-xs leading-relaxed"
          />
        </label>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            data-testid="image-studio-generate"
            disabled={busy || !prompt.trim()}
            onClick={() => void generate()}
            className="h-7 gap-1 rounded-lg px-2 text-2xs"
          >
            {busy ? <BUSY className="h-3 w-3 animate-spin" /> : <AI_GENERATE className="h-3 w-3" />}
            Сгенерировать
          </Button>
          <Button
            size="sm"
            variant="outline"
            data-testid="image-studio-upload"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="h-7 gap-1 rounded-lg px-2 text-2xs"
          >
            <ILLUSTRATION className="h-3 w-3" />
            Загрузить файл
          </Button>
          <CopyButton text={prompt} testId="image-studio-copy" />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            data-testid="image-studio-file-input"
            onChange={event => void upload(event)}
          />
        </div>

        <p className="text-2xs leading-snug text-muted-foreground">
          Генерация идёт в локальный сервер. Если он не запущен с образом
          <code className="mx-1 rounded bg-muted px-1">--images qwen-image</code>,
          используйте загрузку файла или запустите сервер с этим флагом.
        </p>

        {error ? (
          <p
            data-testid="image-studio-error"
            className="rounded-xl border border-warning/40 bg-warning/10 p-2.5 text-2xs leading-snug text-warning"
          >
            {error}
          </p>
        ) : null}

        {image ? (
          <div className="overflow-hidden rounded-2xl border border-border bg-muted/30" data-testid="image-studio-preview">
            <img
              src={assetDataUri({ mime: image.mime, data: image.data })}
              alt="Сгенерированное изображение"
              className="mx-auto max-h-[320px] w-auto object-contain"
            />
            <p className="px-3 py-1.5 text-2xs text-muted-foreground">
              {image.width}×{image.height} · {formatImageSize(image.sizeBytes)}
            </p>
          </div>
        ) : null}
      </div>
    </ModalShell>
  );
};
