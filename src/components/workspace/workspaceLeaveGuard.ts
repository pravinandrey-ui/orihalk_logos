/**
 * Guard ухода из «Рабочей зоны» — одна точка, где страница спрашивает разрешение.
 *
 * `Index` переключает вкладки одним `changeTab`, и перед уходом из зоны написания
 * спрашивает зарегистрированный guard. Регистрирует его `WritingWorkspace`
 * (через `useWorldImpactPrompt`), снимает — на размонтировании.
 *
 * Почему модульная переменная, а не стор: guard — это функция на время жизни
 * зоны, он не данные приложения. Пока зона не смонтирована, уходить можно без
 * вопросов — `requestWorkspaceLeave` возвращает `true`.
 */
type WorkspaceLeaveGuard = () => Promise<boolean>;

let activeGuard: WorkspaceLeaveGuard | null = null;

/** Регистрирует guard; `null` — снять (зона размонтирована). */
export function registerWorkspaceLeaveGuard(guard: WorkspaceLeaveGuard | null): void {
  activeGuard = guard;
}

/**
 * Спрашивает разрешение на уход. `true` — уходить можно (guard ответил «да» или
 * его нет), `false` — вкладка не меняется.
 */
export async function requestWorkspaceLeave(): Promise<boolean> {
  if (!activeGuard) return true;
  return activeGuard();
}
