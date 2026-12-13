import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useEverOpened } from '../../../hooks/useEverOpened';
import { subscribeAppCommands } from '../../../utils/commandBus';
import type { LibraryImportRequest } from '../../../types/libraryImport';

// Тяжёлый каталог и сам мастер грузятся только при первом открытии: хост висит на
// корне приложения постоянно, поэтому его собственный код обязан быть крошечным.
const LibraryImportSession = lazy(() =>
  import('./LibraryImportSession').then(module => ({ default: module.LibraryImportSession }))
);

interface HostState {
  request: LibraryImportRequest;
  open: boolean;
}

/**
 * Хост мастера импорта Библиотеки: всегда смонтирован на корне и подписан на
 * `open-library-import`. Запрос приходит из шапки Библиотеки, строк авторов,
 * пресетов и жанров, а также из пикера жанров в мастере настройки книги.
 *
 * Ради «Очередь команд»: `subscribeAppCommands` доставляет накопленные команды
 * при подписке, поэтому команда, отправленная до монтирования, не теряется.
 */
export const LibraryImportHost: React.FC = () => {
  const [state, setState] = useState<HostState | null>(null);
  const mounted = useEverOpened(state !== null);

  useEffect(
    () =>
      subscribeAppCommands(command => {
        if (command.type === 'open-library-import') {
          setState({ request: command.request, open: true });
        }
      }),
    []
  );

  const handleOpenChange = useCallback((open: boolean) => {
    setState(prev => (prev ? { ...prev, open } : prev));
  }, []);

  if (!mounted || !state) return null;

  return (
    <Suspense fallback={null}>
      <LibraryImportSession
        open={state.open}
        request={state.request}
        onOpenChange={handleOpenChange}
      />
    </Suspense>
  );
};
