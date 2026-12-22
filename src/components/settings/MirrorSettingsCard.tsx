import React, { useState } from 'react';
import { FolderSync } from 'lucide-react';
import { Switch } from '../ui/switch';
import { useBookStore } from '../../stores/useBookStore';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import { getBoolPref, setBoolPref } from '../../utils/uiPrefs';
import { detectMirrorSupport, flushMirror, requestMirror } from '../../utils/storage/mirrorIndex';

/**
 * «Сохранение и копии» в Настройках: единственный тумблер зеркала рукописи.
 *
 * Зеркало включено по умолчанию: рукопись не должна зависеть от того, догадался
 * ли автор включить страховку. Отключение — осознанное действие (например, на
 * устройстве с чужим браузером), поэтому настройка живёт на устройстве
 * (`mirrorEnabled` в реестре ключей) и переносится бэкапом как предпочтение.
 *
 * Выбор папки живёт в «Книгах» → «Сохранение и копии»: там же видно состояние
 * синхронизации, и просить доступ к диску из настроек не нужно.
 */
export const MirrorSettingsCard: React.FC = () => {
  const bookId = useBookStore(state => state.currentBook?.id ?? null);
  const [enabled, setEnabled] = useState(() => getBoolPref(STORAGE_KEYS.mirrorEnabled, true));
  const support = detectMirrorSupport();

  const handleChange = (next: boolean) => {
    setBoolPref(STORAGE_KEYS.mirrorEnabled, next);
    setEnabled(next);
    // Включили — сразу пишем открытую книгу, не ожидая следующей правки.
    if (next && bookId) {
      requestMirror(bookId, 'settings-on');
      void flushMirror('settings-on');
    }
  };

  return (
    <section
      data-testid="mirror-settings"
      className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <header className="flex items-start gap-3">
        <div className="rounded-xl bg-primary/10 p-2 text-primary dark:bg-primary/15">
          <FolderSync className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
            Резервная копия рукописи
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Копия книги обновляется через несколько секунд после правки и при закрытии вкладки:
            сначала в браузере, а если выбрана папка — ещё и в ней. Это защита от потери
            рукописи. Папку можно выбрать в «Книгах» → «Сохранение и копии».
          </p>
        </div>
      </header>

      <div className="mt-4">
        <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60">
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">
              Автоматически сохранять копию
            </span>
            <span className="mt-0.5 block text-2xs leading-relaxed text-muted-foreground">
              {support.opfs
                ? 'Настройка хранится на этом устройстве. Копия не занимает место в базе книг.'
                : 'Этот браузер не поддерживает автоматическую копию: сохраните рукопись в файл вручную.'}
            </span>
          </span>
          <Switch
            checked={enabled && support.opfs}
            disabled={!support.opfs}
            onCheckedChange={handleChange}
            aria-label="Автоматически сохранять копию"
            data-testid="mirror-enabled-toggle"
            className="mt-0.5"
          />
        </label>
      </div>
    </section>
  );
};
