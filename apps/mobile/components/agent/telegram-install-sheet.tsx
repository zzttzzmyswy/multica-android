/**
 * Telegram BYO Bot connect sheet (iteration 330).
 *
 * Mirrors `web/main:packages/views/settings/components/channel-connect-dialog.tsx`
 * for Telegram: admin pastes a BotFather token, validated client-side and
 * verified live via `POST /api/workspaces/:id/telegram/install?agent_id=...`.
 */
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { ApiError } from "@/data/api";
import { useRegisterTelegramBot } from "@/data/mutations/channels";
import { telegramBotTokenError } from "@/lib/im-channel-flows";
import { keyboardBehavior } from "@/lib/keyboard";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

export function TelegramInstallSheet({
  agentId,
  onClose,
}: {
  agentId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const insets = useSafeAreaInsets();
  const register = useRegisterTelegramBot();

  const [token, setToken] = useState("");
  const [showError, setShowError] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fieldErrorKey = telegramBotTokenError(token);
  const pending = register.isPending;

  const submit = async () => {
    setShowError(true);
    if (fieldErrorKey || pending) return;
    setSubmitError(null);
    try {
      const inst = await register.mutateAsync({
        agentId,
        body: { bot_token: token.trim() },
      });
      if (!inst.id || inst.status !== "active") {
        setSubmitError(t("common.unknownError"));
        return;
      }
      onClose();
    } catch (e) {
      setSubmitError(
        e instanceof ApiError || e instanceof Error ? e.message : String(e),
      );
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        className="flex-1 bg-background"
        behavior={keyboardBehavior}
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        <View className="flex-row items-center gap-3 border-b border-border px-4 py-3">
          <View className="size-8 items-center justify-center rounded-lg bg-secondary">
            <Ionicons
              name="paper-plane-outline"
              size={16}
              color={theme.mutedForeground}
            />
          </View>
          <Text className="flex-1 text-title-sm font-semibold text-foreground">
            {t("agents.integrations.telegramDialogTitle")}
          </Text>
          <Pressable
            onPress={onClose}
            accessibilityLabel={t("agents.integrations.byoCancel")}
            hitSlop={8}
          >
            <Ionicons name="close" size={20} color={theme.mutedForeground} />
          </Pressable>
        </View>

        <ScrollView
          className="flex-1"
          contentContainerClassName="px-4 py-5 gap-4"
          keyboardShouldPersistTaps="handled"
        >
          <Text className="text-caption leading-5 text-muted-foreground">
            {t("agents.integrations.telegramDialogDescription")}
          </Text>

          <View className="gap-1.5">
            <Text className="text-caption font-medium text-foreground">
              {t("agents.integrations.telegramTokenLabel")}
            </Text>
            <TextField
              value={token}
              onChangeText={setToken}
              placeholder={t("agents.integrations.telegramTokenPlaceholder")}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              editable={!pending}
              invalid={showError && !!fieldErrorKey}
            />
            {showError && fieldErrorKey ? (
              <Text className="text-caption text-destructive">
                {t(fieldErrorKey)}
              </Text>
            ) : (
              <Text className="text-micro leading-4 text-muted-foreground">
                {t("agents.integrations.telegramTokenHint")}
              </Text>
            )}
          </View>

          {submitError ? (
            <Text className="text-caption leading-4 text-destructive">
              {submitError}
            </Text>
          ) : null}
        </ScrollView>

        <View className="flex-row gap-2 border-t border-border px-4 py-3">
          <Button
            variant="outline"
            className="flex-1"
            onPress={onClose}
            disabled={pending}
          >
            <Text>{t("agents.integrations.byoCancel")}</Text>
          </Button>
          <Button
            className="flex-1"
            onPress={() => void submit()}
            disabled={pending}
          >
            {pending ? (
              <ActivityIndicator
                size="small"
                color={theme.primaryForeground}
              />
            ) : null}
            <Text>{t("agents.integrations.telegramSubmit")}</Text>
          </Button>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
