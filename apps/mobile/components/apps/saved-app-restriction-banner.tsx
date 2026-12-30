import { useState } from "react";
import { Alert, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";

/**
 * One-click recovery banner for legacy saved restrictions (`catalog`,
 * `account`, or `agent`). Mirrors web `SavedAppRestriction`.
 */
export function SavedAppRestrictionBanner({
  kind,
  onRestore,
  restoreHint,
}: {
  kind: "account" | "agent" | "catalog";
  onRestore?: () => Promise<unknown>;
  restoreHint?: string;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const [pending, setPending] = useState(false);

  const actionLabel =
    kind === "catalog"
      ? t("apps.savedAccess.openCatalog")
      : t("apps.savedAccess.allowActions");
  const bodyKey =
    kind === "catalog"
      ? "apps.savedAccess.catalog"
      : kind === "agent"
        ? "apps.savedAccess.agent"
        : "apps.savedAccess.account";
  const confirmKey =
    kind === "catalog"
      ? "apps.savedAccess.catalogConfirm"
      : kind === "agent"
        ? "apps.savedAccess.agentConfirm"
        : "apps.savedAccess.accountConfirm";

  const handlePress = () => {
    if (!onRestore || pending) return;
    Alert.alert(actionLabel, t(confirmKey), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: actionLabel,
        onPress: () => {
          setPending(true);
          void onRestore()
            .catch(() => {
              Alert.alert(t("common.error"), t("apps.toast.failed"));
            })
            .finally(() => setPending(false));
        },
      },
    ]);
  };

  return (
    <View className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 gap-2">
      <View className="flex-row items-start gap-2">
        <Ionicons
          name="warning-outline"
          size={16}
          color={theme.warning}
          style={{ marginTop: 1 }}
        />
        <Text className="flex-1 text-caption leading-5 text-foreground">
          {t(bodyKey)}
        </Text>
      </View>
      {onRestore ? (
        <View className="flex-row justify-end">
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onPress={handlePress}
          >
            <Text>{actionLabel}</Text>
          </Button>
        </View>
      ) : (
        <Text className="text-caption text-muted-foreground">
          {restoreHint ?? t("apps.savedAccess.adminRequired")}
        </Text>
      )}
    </View>
  );
}
