import type { FC } from "react";
import { Loader2 } from "lucide-react";

interface PanelFallbackProps {
  label?: string;
}

/** Заглушка для лениво загружаемых разделов. */
export const PanelFallback: FC<PanelFallbackProps> = ({ label = "Загрузка раздела…" }) => (
  <div className="flex flex-1 items-center justify-center gap-2 p-12 text-sm text-muted-foreground">
    <Loader2 className="h-4 w-4 animate-spin text-primary" />
    <span>{label}</span>
  </div>
);
