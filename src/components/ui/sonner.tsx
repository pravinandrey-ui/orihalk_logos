import type { ComponentProps } from "react";
import { Toaster as Sonner } from "sonner";
import { DIALOG_GUARD_ATTR } from "@/utils/dialogGuard";
import { useApiStatsStore } from "@/stores/useApiStatsStore";
import { useEmbeddedChatStore } from "@/stores/useEmbeddedChatStore";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { useChatDockLayout } from "@/hooks/useChatDockLayout";

type ToasterProps = ComponentProps<typeof Sonner>;

/**
 * Тосты живут выше диалогов, поэтому клик по действию тоста («Открыть»,
 * «Отменить») не должен закрывать открытый модал. Атрибут ставится на обёртку:
 * `closest` идёт по дереву DOM, а не по раскладке, поэтому обёртка без стилей
 * ничего не меняет в позиционировании sonner (его `section` — `fixed`).
 */
const Toaster = ({ ...props }: ToasterProps) => {
  // Плашка «Генерация ИИ» живёт в правом нижнем углу. Пока запрос активен,
  // поднимаем тосты над ней: иначе ответ («Остановить», «Отменить») оказывался
  // под карточкой и был недоступен. Без запроса тосты возвращаются к обычному
  // нижнему краю — фиксированный отступ оставлял бы пустую полосу.
  const activityActive = useApiStatsStore(state => Boolean(state.activeRequest));
  const chatOpen = useEmbeddedChatStore(state => Boolean(state.chatId) && state.expanded);
  const chatWidth = useSettingsStore(state => state.chatDockWidth);
  const { docked } = useChatDockLayout();
  const rightOffset = chatOpen && docked ? chatWidth + 16 : 16;
  // Sonner на ширине ≤600px читает `mobileOffset`, а не `offset`: без него
  // тост остаётся на 16px и перекрывает нижнюю панель вкладок 48px. На
  // телефоне поднимаем тост над панелью, чтобы навигация оставалась доступной.
  const bottomOffset = activityActive ? 260 : 16;
  const mobileBottomOffset = activityActive ? 160 : 64;
  return (
    <div
      {...{ [DIALOG_GUARD_ATTR]: '' }}
      onPointerDown={event => event.stopPropagation()}
    >
      <Sonner
        className="toaster group"
        position="bottom-right"
        offset={{ bottom: bottomOffset, right: rightOffset }}
        mobileOffset={{ bottom: mobileBottomOffset, right: 16 }}
        toastOptions={{
          classNames: {
            toast:
              "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
            description: "group-[.toast]:text-muted-foreground",
            actionButton:
              "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
            cancelButton:
              "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
          },
        }}
        {...props}
      />
    </div>
  );
};

export { Toaster };
