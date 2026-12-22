import { useEffect } from "react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import { AppErrorBoundary } from "./components/layout/AppErrorBoundary";
import { useThemeStore } from "./stores/useThemeStore";
import { useUpdateStore } from "./stores/useUpdateStore";
import { registerAppServiceWorker } from "./utils/pwa/register";

/** Задержка фоновой проверки обновлений: старт важнее. */
const AUTO_CHECK_DELAY_MS = 5_000;

const App = () => {
  // Тост-уведомления следуют теме приложения, а не системной.
  const theme = useThemeStore(state => state.theme);

  useEffect(() => {
    // 1. Service worker: установка как приложение и офлайн-старт. Внутри —
    //    гейты `canRegisterServiceWorker()` (только PROD, только https/localhost).
    //    В Electron origin тоже localhost, поэтому воркер работает и там.
    void registerAppServiceWorker();

    // 2. Суточная проверка обновлений. Единственный сетевой запрос «сам по
    //    себе»: отключается тумблером в карточке «Обновления», троттлится
    //    сутками и не показывает тостов — только точку на бейдже версии.
    if (!import.meta.env.PROD) return;
    const timer = window.setTimeout(() => {
      void useUpdateStore.getState().check();
    }, AUTO_CHECK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <TooltipProvider>
      {/* Sonner понимает только light/dark: светлые темы («Светлая», «Бумага»,
          «Контраст») получают светлый тост, тёмные и «Глубина» — тёмный. */}
      <Sonner theme={theme === 'light' || theme === 'paper' || theme === 'contrast' ? 'light' : 'dark'} />
      <BrowserRouter>
        {/* Граница ошибок на уровне маршрутов: сбой любой страницы показывает
            экран восстановления вместо белого экрана. */}
        <AppErrorBoundary>
          <Routes>
            <Route path="/" element={<Index />} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </AppErrorBoundary>
      </BrowserRouter>
    </TooltipProvider>
  );
};

export default App;
