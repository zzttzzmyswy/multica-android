/**
 * Display settings sheet for Multica 1.0 Inbox Working section.
 * Lets users toggle Compact view and Show all workspace scope (persisted per
 * workspace via `useInboxV1PrefsStore`).
 */
import { Switch, View } from "react-native";
import { PickerSheet } from "@/components/issue/pickers/picker-sheet";
import { Text } from "@/components/ui/text";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import type { V1InboxWorkingScope } from "@/lib/v1-inbox-sections";

export function V1WorkingSettingsSheet({
  visible,
  onClose,
  compact,
  scope,
  canToggleWorkspaceScope,
  onCompactChange,
  onScopeChange,
}: {
  visible: boolean;
  onClose: () => void;
  compact: boolean;
  scope: V1InboxWorkingScope;
  canToggleWorkspaceScope: boolean;
  onCompactChange: (compact: boolean) => void;
  onScopeChange: (scope: V1InboxWorkingScope) => void;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();

  return (
    <PickerSheet
      title={t("inbox.v1.workingSettingsTitle")}
      visible={visible}
      onClose={onClose}
    >
      <View className="px-4 py-3 gap-3">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1 min-w-0">
            <Text className="text-body font-medium text-foreground">
              {t("inbox.v1.workingCompactLabel")}
            </Text>
            <Text className="text-caption text-muted-foreground mt-0.5">
              {t("inbox.v1.workingCompactHint")}
            </Text>
          </View>
          <Switch
            value={compact}
            onValueChange={onCompactChange}
            trackColor={{ false: palette.border, true: palette.primary }}
            accessibilityLabel={t("inbox.v1.workingCompactLabel")}
          />
        </View>

        {canToggleWorkspaceScope ? (
          <>
            <View className="h-px bg-border" />
            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-1 min-w-0">
                <Text className="text-body font-medium text-foreground">
                  {t("inbox.v1.workingWorkspaceLabel")}
                </Text>
                <Text className="text-caption text-muted-foreground mt-0.5">
                  {t("inbox.v1.workingWorkspaceHint")}
                </Text>
              </View>
              <Switch
                value={scope === "workspace"}
                onValueChange={(checked) =>
                  onScopeChange(checked ? "workspace" : "mine")
                }
                trackColor={{ false: palette.border, true: palette.primary }}
                accessibilityLabel={t("inbox.v1.workingWorkspaceLabel")}
              />
            </View>
          </>
        ) : null}
      </View>
    </PickerSheet>
  );
}
