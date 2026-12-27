/**
 * Lightweight bottom-floating toast with optional Undo action button.
 * Used by snooze / unsnooze flows on both Inbox and Issue Detail screens.
 */
import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";

export interface ActionToastState {
  key: number;
  message: string;
  tone?: "default" | "error";
  actionLabel?: string;
  onAction?: () => void;
}

export function ActionToast({
  toast,
  onDismiss,
  bottomOffset = 16,
}: {
  toast: ActionToastState | null;
  onDismiss: () => void;
  bottomOffset?: number;
}) {
  if (!toast) return null;
  const isError = toast.tone === "error";
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", left: 16, right: 16, bottom: bottomOffset }}
    >
      <View
        accessibilityRole="alert"
        className={`flex-row items-center justify-between gap-3 rounded-xl px-4 py-3 shadow-md ${
          isError
            ? "bg-destructive"
            : "bg-foreground"
        }`}
      >
        <Text
          className={`flex-1 text-label ${
            isError ? "text-white" : "text-background"
          }`}
          numberOfLines={2}
        >
          {toast.message}
        </Text>
        {toast.actionLabel && toast.onAction ? (
          <Pressable
            onPress={() => {
              const fn = toast.onAction;
              onDismiss();
              fn?.();
            }}
            hitSlop={10}
            accessibilityRole="button"
            className="rounded-md bg-background/15 px-2.5 py-1 active:opacity-70"
          >
            <Text
              className={`text-label font-semibold ${
                isError ? "text-white" : "text-background"
              }`}
            >
              {toast.actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
