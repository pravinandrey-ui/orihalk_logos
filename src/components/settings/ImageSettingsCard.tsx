/**
 * «Изображения» в настройках: провайдер, адрес, модель и ключ.
 *
 * Тот же принцип, что у текстовых API: один активный провайдер, у каждого свой
 * конфиг, проверка списка моделей и честная ошибка. Локальный FLUX не требует
 * ключа, OpenAI Images — требует.
 */
import React, { useMemo, useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { IMAGE_PROVIDERS, imageProviderInfo } from '../../data/imageProviders';
import type { ImageProvider } from '../../types/api';
import { BUSY } from '../icons/uiGlyphs';
import { showSuccess } from '../../utils/toast';

export const ImageSettingsCard: React.FC = () => {
  const images = useSettingsStore(state => state.settings.images);
  const updateImageSettings = useSettingsStore(state => state.updateImageSettings);
  const rememberKeys = useSettingsStore(state => state.rememberKeys);
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const info = imageProviderInfo(images.provider);
  const config = images[images.provider];

  const providerOptions = useMemo(
    () =>
      IMAGE_PROVIDERS.map(provider => (
        <option key={provider.id} value={provider.id}>
          {provider.label}
        </option>
      )),
    []
  );

  const patch = (next: Partial<typeof config>) => {
    updateImageSettings({
      ...images,
      [images.provider]: { ...config, ...next },
    });
  };

  const changeProvider = (provider: ImageProvider) => {
    const next = imageProviderInfo(provider);
    setModels([]);
    setError(null);
    updateImageSettings({
      ...images,
      provider,
      [provider]: {
        ...images[provider],
        baseUrl: images[provider].baseUrl || next.defaultBaseUrl,
        model: images[provider].model || next.defaultModel,
      },
    });
  };

  const check = async () => {
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        provider: images.provider,
        ...(config.baseUrl ? { baseUrl: config.baseUrl } : {}),
      });
      const response = await fetch(`/api/images/models?${params.toString()}`, {
        headers: config.apiKey ? { 'x-image-key': config.apiKey } : {},
      });
      const text = await response.text();
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('Генератор вернул не JSON.');
      }
      if (!response.ok) {
        const record = data as { error?: { message?: string } | string };
        const message = typeof record.error === 'string' ? record.error : record.error?.message;
        throw new Error(message || `HTTP ${response.status}`);
      }
      const list = (data as { data?: Array<{ id?: string }> }).data ?? [];
      const ids = list.map(item => item.id).filter((id): id is string => Boolean(id));
      setModels(ids);
      showSuccess(
        ids.length > 0
          ? `Провайдер отвечает. Моделей: ${ids.length}.`
          : 'Провайдер отвечает, но список моделей пуст.'
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось проверить провайдера.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm" data-testid="image-settings-card">
      <h3 className="text-sm font-bold text-foreground">Изображения</h3>
      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
        Генератор для глав и карточек Библии. Адрес и модель задаёт автор;
        приложение не предполагает конкретную локальную модель.
      </p>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="block space-y-1">
          <Label className="text-2xs">Провайдер</Label>
          <select
            value={images.provider}
            onChange={event => changeProvider(event.target.value as ImageProvider)}
            data-testid="image-settings-provider"
            className="h-9 w-full rounded-xl border border-border bg-card px-2 text-xs"
          >
            {providerOptions}
          </select>
        </label>
        <label className="block space-y-1">
          <Label className="text-2xs">Модель</Label>
          <Input
            value={config.model}
            onChange={event => patch({ model: event.target.value })}
            data-testid="image-settings-model"
            className="h-9 rounded-xl text-xs"
          />
        </label>
        <label className="block space-y-1 sm:col-span-2">
          <Label className="text-2xs">Адрес (OpenAI-совместимый)</Label>
          <Input
            value={config.baseUrl || ''}
            onChange={event => patch({ baseUrl: event.target.value })}
            placeholder={info.defaultBaseUrl || 'https://…'}
            data-testid="image-settings-base-url"
            className="h-9 rounded-xl text-xs"
          />
        </label>
        <label className="block space-y-1 sm:col-span-2">
          <Label className="text-2xs">
            Ключ {info.requiresKey ? '— обязателен' : '— если требует ваш сервер'}
          </Label>
          <Input
            type="password"
            value={config.apiKey}
            onChange={event => patch({ apiKey: event.target.value })}
            placeholder={info.requiresKey ? 'sk-…' : 'если не нужен — оставьте пустым'}
            data-testid="image-settings-key"
            className="h-9 rounded-xl text-xs"
          />
        </label>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          className="h-8 rounded-lg text-2xs"
          disabled={busy}
          onClick={() => void check()}
          data-testid="image-settings-check"
        >
          {busy ? <BUSY className="h-3 w-3 animate-spin" /> : null}
          Проверить
        </Button>
        <span className="text-2xs text-muted-foreground">
          {rememberKeys ? 'Ключ сохранится на устройстве.' : 'Ключ живёт до перезапуска.'}
        </span>
      </div>

      {models.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1" data-testid="image-settings-models">
          {models.slice(0, 12).map(model => (
            <button
              key={model}
              type="button"
              onClick={() => patch({ model })}
              className="rounded-lg border border-border bg-muted/40 px-2 py-1 text-2xs hover:border-primary/30"
            >
              {model}
            </button>
          ))}
        </div>
      ) : null}

      {error ? (
        <p className="mt-2 rounded-xl border border-warning/40 bg-warning/10 p-2.5 text-2xs text-warning" data-testid="image-settings-error">
          {error}
        </p>
      ) : null}
    </div>
  );
};
