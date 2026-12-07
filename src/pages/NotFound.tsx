import { useLocation, Link } from "react-router-dom";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname,
    );
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 dark:bg-zinc-950">
      <div className="rounded-2xl border border-zinc-200/80 bg-white px-8 py-10 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <h1 className="mb-4 font-mono text-4xl font-bold text-primary">404</h1>
        <p className="mb-4 text-xl text-zinc-700 dark:text-zinc-200">Страница не найдена</p>
        <Link to="/" className="text-sm font-semibold text-primary underline underline-offset-4">
          Вернуться на главную
        </Link>
      </div>
    </div>
  );
};

export default NotFound;
