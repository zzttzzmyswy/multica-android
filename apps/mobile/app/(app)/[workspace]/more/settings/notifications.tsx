/**
 * Notification preferences subscreen.
 *
 * Combines:
 *   1. Android native device notification & background delivery controls
 *      (permission status, foreground/background toggles, remoteMessaging FGS
 *      keepalive, 15-min JobScheduler fallback, battery optimization shortcut,
 *      system channel settings, and 1-tap test notification).
 *   2. Workspace-scoped server notification groups (7 groups including
 *      `chat_replies` + `system_notifications`), each backed by an optimistic
 *      PATCH /api/notification-preferences.
 */
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import type {
  AutoArchiveKey,
  NotificationGroupKey,
  NotificationPreferences,
} from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { PickerSheet } from "@/components/issue/pickers/picker-sheet";
import { useWorkspaceStore } from "@/data/workspace-store";
import { notificationPreferenceOptions } from "@/data/queries/notification-preferences";
import {
  useResolveAutoArchivePrompt,
  useUpdateNotificationPreferences,
} from "@/data/mutations/notification-preferences";
import {
  AUTO_ARCHIVE_GROUPS,
  AUTO_ARCHIVE_PRESETS,
  AUTO_ARCHIVE_PRESET_ORDER,
  autoArchiveActionsOn,
  autoArchivePreferences,
  autoArchivePreset,
  notificationPreferenceValue,
  type AutoArchivePreset,
} from "@/lib/auto-archive-presets";
import { useDeviceNotificationStore } from "@/data/stores/device-notification-store";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { buildNotificationDeepLink } from "@/lib/mobile-notifications";
import {
  getNotificationPermissionStatus,
  isIgnoringBatteryOptimizations,
  isNativeNotificationsAvailable,
  openBatteryOptimizationSettings,
  openSystemNotificationSettings,
  requestNotificationPermission,
  sendNativeTestNotification,
  type NotificationPermissionStatus,
} from "@/lib/native-notifications";

const INBOX_GROUPS: {
  key: Exclude<
    NotificationGroupKey,
    "system_notifications" | "squad_handoffs" | "reactions" | "new_issues" | AutoArchiveKey
  >;
  labelKey: string;
  descriptionKey: string;
}[] = [
  {
    key: "chat_replies",
    labelKey: "notif.groupChatReplies",
    descriptionKey: "notif.groupChatRepliesDesc",
  },
  {
    key: "mentions",
    labelKey: "notif.groupMentions",
    descriptionKey: "notif.groupMentionsDesc",
  },
  {
    key: "assignments",
    labelKey: "notif.groupAssignments",
    descriptionKey: "notif.groupAssignmentsDesc",
  },
  {
    key: "comments",
    labelKey: "notif.groupComments",
    descriptionKey: "notif.groupCommentsDesc",
  },
  {
    key: "status_changes",
    labelKey: "notif.groupStatusChanges",
    descriptionKey: "notif.groupStatusChangesDesc",
  },
  {
    key: "updates",
    labelKey: "notif.groupUpdates",
    descriptionKey: "notif.groupUpdatesDesc",
  },
  {
    key: "agent_activity",
    labelKey: "notif.groupAgentActivity",
    descriptionKey: "notif.groupAgentActivityDesc",
  },
];

export default function NotificationsSettingsScreen() {
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const palette = useThemePalette();
  const { t } = useTranslation();

  const { data, isLoading, error } = useQuery(
    notificationPreferenceOptions(wsId),
  );
  const mutation = useUpdateNotificationPreferences();
  const resolvePrompt = useResolveAutoArchivePrompt();
  const [autoArchiveCustom, setAutoArchiveCustom] = useState(false);
  const [presetSheetOpen, setPresetSheetOpen] = useState(false);

  const deviceAlertsEnabled = useDeviceNotificationStore(
    (s) => s.deviceAlertsEnabled,
  );
  const foregroundAlertsEnabled = useDeviceNotificationStore(
    (s) => s.foregroundAlertsEnabled,
  );
  const backgroundRealtimeEnabled = useDeviceNotificationStore(
    (s) => s.backgroundRealtimeEnabled,
  );
  const periodicSyncEnabled = useDeviceNotificationStore(
    (s) => s.periodicSyncEnabled,
  );
  const updateDevicePrefs = useDeviceNotificationStore((s) => s.update);

  const nativeAvailable =
    Platform.OS === "android" && isNativeNotificationsAvailable();
  const [permStatus, setPermStatus] =
    useState<NotificationPermissionStatus>("unsupported");
  const [batteryIgnored, setBatteryIgnored] = useState(false);
  const [testing, setTesting] = useState(false);

  const refreshAndroidStatus = useCallback(async () => {
    if (!nativeAvailable) return;
    const [perm, ignored] = await Promise.all([
      getNotificationPermissionStatus(),
      isIgnoringBatteryOptimizations(),
    ]);
    setPermStatus(perm);
    setBatteryIgnored(ignored);
  }, [nativeAvailable]);

  useEffect(() => {
    void useDeviceNotificationStore.getState().hydrate();
    void refreshAndroidStatus();
    if (!nativeAvailable) return;
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") void refreshAndroidStatus();
    });
    return () => sub.remove();
  }, [nativeAvailable, refreshAndroidStatus]);

  const handleEnablePermission = useCallback(async () => {
    if (permStatus === "blocked") {
      await openSystemNotificationSettings();
      return;
    }
    const next = await requestNotificationPermission();
    setPermStatus(next);
    updateDevicePrefs({ permissionPrompted: true });
    if (next === "blocked") {
      await openSystemNotificationSettings();
    }
  }, [permStatus, updateDevicePrefs]);

  const handleSendTest = useCallback(async () => {
    if (testing) return;
    setTesting(true);
    try {
      if (permStatus !== "granted") {
        const next = await requestNotificationPermission();
        setPermStatus(next);
        if (next !== "granted") {
          Alert.alert(t("notif.androidTestButton"), t("notif.androidTestFailed"));
          return;
        }
      }
      const shown = await sendNativeTestNotification({
        title: t("notif.androidTestTitle"),
        body: t("notif.androidTestDesc"),
        deepLink: buildNotificationDeepLink({ workspaceSlug: wsSlug ?? "" }),
      });
      Alert.alert(
        t("notif.androidTestButton"),
        shown ? t("notif.androidTestSent") : t("notif.androidTestFailed"),
      );
    } finally {
      setTesting(false);
    }
  }, [testing, permStatus, t, wsSlug]);

  const preferences: NotificationPreferences = data?.preferences ?? {};

  const onToggle = (key: NotificationGroupKey, enabled: boolean) => {
    mutation.mutate({ ...preferences, [key]: enabled ? "all" : "muted" });
  };

  const autoArchiveOn = autoArchiveActionsOn(preferences);
  const autoArchiveChoice: AutoArchivePreset | "custom" = autoArchiveCustom
    ? "custom"
    : autoArchivePreset(preferences);

  const saveAutoArchive = (on: readonly AutoArchiveKey[]) => {
    const values = autoArchivePreferences(on);
    if (data?.auto_archive_prompt) {
      resolvePrompt.mutate(values);
    } else {
      mutation.mutate({ ...preferences, ...values });
    }
  };

  const handleAutoArchivePreset = (next: AutoArchivePreset | "custom") => {
    setAutoArchiveCustom(next === "custom");
    setPresetSheetOpen(false);
    if (next !== "custom") {
      saveAutoArchive(AUTO_ARCHIVE_PRESETS[next]);
    }
  };

  const handleAutoArchiveAction = (key: AutoArchiveKey, on: boolean) => {
    setAutoArchiveCustom(true);
    saveAutoArchive(
      on
        ? autoArchiveOn.includes(key)
          ? autoArchiveOn
          : [...autoArchiveOn, key]
        : autoArchiveOn.filter((k) => k !== key),
    );
  };

  const presetLabel = (choice: AutoArchivePreset | "custom"): string => {
    switch (choice) {
      case "handled":
        return t("notif.leaving.presetHandled");
      case "completed":
        return t("notif.leaving.presetCompleted");
      case "never":
        return t("notif.leaving.presetNever");
      case "custom":
        return t("notif.leaving.presetCustom");
    }
  };

  const actionLabelKey = (label: string): string => {
    switch (label) {
      case "completed":
        return "notif.leaving.actionCompleted";
      case "agentTrigger":
        return "notif.leaving.actionAgentTrigger";
      case "comment":
        return "notif.leaving.actionComment";
      case "status":
        return "notif.leaving.actionStatus";
      case "assignee":
        return "notif.leaving.actionAssignee";
      case "priority":
        return "notif.leaving.actionPriority";
      case "project":
        return "notif.leaving.actionProject";
      case "dates":
        return "notif.leaving.actionDates";
      case "labels":
      default:
        return "notif.leaving.actionLabels";
    }
  };

  const systemEnabled =
    notificationPreferenceValue(preferences, "system_notifications") !== "muted";

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator />
      </View>
    );
  }

  if (error) {
    return (
      <View className="flex-1 items-center justify-center bg-background px-6">
        <Text className="text-body text-destructive text-center">
          {t("notif.loadError")}
        </Text>
      </View>
    );
  }

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="px-4 py-4 gap-6 pb-10"
    >
      {nativeAvailable ? (
        <Section
          title={t("notif.androidSectionTitle")}
          description={t("notif.androidSectionDesc")}
        >
          {/* System permission status */}
          <View className="flex-row items-center px-4 py-3 gap-3">
            <View
              className="h-9 w-9 rounded-full items-center justify-center"
              style={{
                backgroundColor:
                  permStatus === "granted"
                    ? `${palette.success}20`
                    : `${palette.destructive}1A`,
              }}
            >
              <Ionicons
                name={
                  permStatus === "granted"
                    ? "notifications"
                    : "notifications-off-outline"
                }
                size={18}
                color={
                  permStatus === "granted"
                    ? palette.success
                    : palette.destructive
                }
              />
            </View>
            <View className="flex-1">
              <Text className="text-title-sm font-medium text-foreground">
                {permStatus === "granted"
                  ? t("notif.androidPermGranted")
                  : t("notif.androidPermDenied")}
              </Text>
              <Text className="text-caption text-muted-foreground mt-0.5">
                {permStatus === "granted"
                  ? t("notif.androidPermGrantedDesc")
                  : t("notif.androidPermDeniedDesc")}
              </Text>
            </View>
            {permStatus !== "granted" ? (
              <Button size="sm" onPress={handleEnablePermission}>
                <Text>
                  {permStatus === "blocked"
                    ? t("notif.androidPermSettings")
                    : t("notif.androidPermEnable")}
                </Text>
              </Button>
            ) : null}
          </View>
          <Separator />

          {/* Master device toggle */}
          <ToggleRow
            title={t("notif.androidDeviceAlerts")}
            description={t("notif.androidDeviceAlertsDesc")}
            checked={deviceAlertsEnabled}
            onCheckedChange={(checked) =>
              updateDevicePrefs({ deviceAlertsEnabled: checked })
            }
          />
          <Separator />

          {/* Foreground cross-screen toggle */}
          <ToggleRow
            title={t("notif.androidForegroundAlerts")}
            description={t("notif.androidForegroundAlertsDesc")}
            checked={deviceAlertsEnabled && foregroundAlertsEnabled}
            disabled={!deviceAlertsEnabled}
            onCheckedChange={(checked) =>
              updateDevicePrefs({ foregroundAlertsEnabled: checked })
            }
          />
          <Separator />

          {/* Background realtime push FGS toggle */}
          <ToggleRow
            title={t("notif.androidRealtimePush")}
            description={t("notif.androidRealtimePushDesc")}
            checked={deviceAlertsEnabled && backgroundRealtimeEnabled}
            disabled={!deviceAlertsEnabled}
            onCheckedChange={(checked) =>
              updateDevicePrefs({ backgroundRealtimeEnabled: checked })
            }
          />
          <Separator />

          {/* Periodic JobScheduler safety-net toggle */}
          <ToggleRow
            title={t("notif.androidPeriodicSync")}
            description={t("notif.androidPeriodicSyncDesc")}
            checked={deviceAlertsEnabled && periodicSyncEnabled}
            disabled={!deviceAlertsEnabled}
            onCheckedChange={(checked) =>
              updateDevicePrefs({ periodicSyncEnabled: checked })
            }
          />
          <Separator />

          {/* Battery optimization whitelist */}
          <Pressable
            onPress={() => void openBatteryOptimizationSettings()}
            accessibilityRole="button"
            className="flex-row items-center px-4 py-3 gap-3 active:bg-secondary"
          >
            <View className="flex-1">
              <Text className="text-title-sm font-medium text-foreground">
                {t("notif.androidBatteryAllow")}
              </Text>
              <Text className="text-caption text-muted-foreground mt-0.5">
                {t("notif.androidBatteryDesc")}
              </Text>
            </View>
            <View className="flex-row items-center gap-1">
              <Text
                className={
                  batteryIgnored
                    ? "text-caption font-medium text-success"
                    : "text-caption font-medium text-primary"
                }
              >
                {batteryIgnored
                  ? t("notif.androidBatteryIgnored")
                  : t("notif.androidBatteryRestricted")}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={15}
                color={palette.mutedForeground}
              />
            </View>
          </Pressable>
          <Separator />

          {/* System channels shortcut */}
          <Pressable
            onPress={() => void openSystemNotificationSettings()}
            accessibilityRole="button"
            className="flex-row items-center px-4 py-3 gap-3 active:bg-secondary"
          >
            <View className="flex-1">
              <Text className="text-title-sm font-medium text-foreground">
                {t("notif.androidOpenChannels")}
              </Text>
              <Text className="text-caption text-muted-foreground mt-0.5">
                {t("notif.androidOpenChannelsDesc")}
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={15}
              color={palette.mutedForeground}
            />
          </Pressable>
          <Separator />

          {/* 1-tap test notification */}
          <Pressable
            onPress={() => void handleSendTest()}
            disabled={testing}
            accessibilityRole="button"
            className="flex-row items-center px-4 py-3 gap-3 active:bg-secondary"
          >
            <View className="flex-1">
              <Text className="text-title-sm font-medium text-primary">
                {t("notif.androidTestButton")}
              </Text>
              <Text className="text-caption text-muted-foreground mt-0.5">
                {t("notif.androidTestDesc")}
              </Text>
            </View>
            {testing ? (
              <ActivityIndicator size="small" color={palette.primary} />
            ) : (
              <Ionicons
                name="paper-plane-outline"
                size={18}
                color={palette.primary}
              />
            )}
          </Pressable>
        </Section>
      ) : null}

      <Section
        title={t("notif.inboxTitle")}
        description={t("notif.inboxDescription")}
      >
        {INBOX_GROUPS.map((group, idx) => {
          const enabled =
            notificationPreferenceValue(preferences, group.key) !== "muted";
          const isLast = idx === INBOX_GROUPS.length - 1;
          return (
            <View key={group.key}>
              <ToggleRow
                title={t(group.labelKey)}
                description={t(group.descriptionKey)}
                checked={enabled}
                onCheckedChange={(checked) => onToggle(group.key, checked)}
              />
              {group.key === "comments" && enabled ? (
                <>
                  <Separator />
                  <View className="flex-row items-center pl-8 pr-4 py-3 gap-3">
                    <View className="flex-1">
                      <Text className="text-title-sm font-medium text-foreground">
                        {t("notif.groupSquadHandoffs")}
                      </Text>
                      <Text className="text-caption text-muted-foreground mt-0.5">
                        {t("notif.groupSquadHandoffsDesc")}
                      </Text>
                    </View>
                    <Switch
                      checked={
                        notificationPreferenceValue(
                          preferences,
                          "squad_handoffs",
                        ) !== "muted"
                      }
                      onCheckedChange={(checked) =>
                        onToggle("squad_handoffs", checked)
                      }
                      accessibilityLabel={t("notif.groupSquadHandoffs")}
                    />
                  </View>
                </>
              ) : null}
              {!isLast ? <Separator /> : null}
            </View>
          );
        })}
      </Section>

      <Section
        title={t("notif.leaving.title")}
        description={t("notif.leaving.autoDescription")}
      >
        <Pressable
          onPress={() => setPresetSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={t("notif.leaving.autoLabel")}
          className="flex-row items-center justify-between px-4 py-3.5 gap-3 active:bg-secondary"
        >
          <View className="flex-1 min-w-0">
            <Text className="text-title-sm font-medium text-foreground">
              {t("notif.leaving.autoLabel")}
            </Text>
          </View>
          <View className="flex-row items-center gap-1.5 shrink-0">
            <Text className="text-caption font-medium text-primary">
              {presetLabel(autoArchiveChoice)}
            </Text>
            <Ionicons
              name="chevron-forward"
              size={15}
              color={palette.mutedForeground}
            />
          </View>
        </Pressable>

        {autoArchiveChoice === "custom" ? (
          <>
            <Separator />
            <View className="px-4 py-3 gap-4">
              {AUTO_ARCHIVE_GROUPS.map((group) => (
                <View key={group.key} className="gap-2">
                  <Text className="text-caption font-medium text-muted-foreground">
                    {group.key === "settle"
                      ? t("notif.leaving.groupSettle")
                      : t("notif.leaving.groupTidy")}
                  </Text>
                  <View className="rounded-md border border-border overflow-hidden">
                    {group.actions.map((action, idx) => {
                      const on = autoArchiveOn.includes(action.key);
                      const label = t(actionLabelKey(action.label));
                      return (
                        <View key={action.key}>
                          {idx > 0 ? <Separator /> : null}
                          <View className="flex-row items-center justify-between px-3 py-2.5 gap-3">
                            <Text className="text-body text-foreground">
                              {label}
                            </Text>
                            <Switch
                              checked={on}
                              onCheckedChange={(checked) =>
                                handleAutoArchiveAction(action.key, checked)
                              }
                              accessibilityLabel={label}
                            />
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </Section>

      <PickerSheet
        title={t("notif.leaving.autoLabel")}
        visible={presetSheetOpen}
        onClose={() => setPresetSheetOpen(false)}
      >
        <View className="px-4 py-3 gap-1">
          {AUTO_ARCHIVE_PRESET_ORDER.map((preset) => {
            const selected = autoArchiveChoice === preset;
            return (
              <Pressable
                key={preset}
                onPress={() => handleAutoArchivePreset(preset)}
                accessibilityRole="button"
                className="flex-row items-center justify-between px-2 py-3 rounded-md active:bg-secondary"
              >
                <View className="flex-row items-center gap-2">
                  <Text className="text-body text-foreground">
                    {presetLabel(preset)}
                  </Text>
                  {preset === "handled" ? (
                    <View className="rounded-full bg-secondary px-2 py-0.5">
                      <Text className="text-micro font-medium text-muted-foreground">
                        {t("notif.leaving.recommended")}
                      </Text>
                    </View>
                  ) : null}
                </View>
                {selected ? (
                  <Ionicons
                    name="checkmark"
                    size={18}
                    color={palette.primary}
                  />
                ) : null}
              </Pressable>
            );
          })}
          <Separator />
          <Pressable
            onPress={() => handleAutoArchivePreset("custom")}
            accessibilityRole="button"
            className="flex-row items-center justify-between px-2 py-3 rounded-md active:bg-secondary"
          >
            <Text className="text-body text-foreground">
              {t("notif.leaving.presetCustomItem")}
            </Text>
            {autoArchiveChoice === "custom" ? (
              <Ionicons name="checkmark" size={18} color={palette.primary} />
            ) : null}
          </Pressable>
        </View>
      </PickerSheet>

      <Section
        title={t("notif.systemTitle")}
        description={t("notif.systemDescription")}
      >
        <ToggleRow
          title={t("notif.systemRow")}
          description={t("notif.systemRowDescription")}
          checked={systemEnabled}
          onCheckedChange={(checked) =>
            onToggle("system_notifications", checked)
          }
        />
      </Section>
    </ScrollView>
  );
}

function ToggleRow({
  title,
  description,
  checked,
  disabled,
  onCheckedChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <View
      className={
        disabled
          ? "flex-row items-center px-4 py-3 gap-3 opacity-50"
          : "flex-row items-center px-4 py-3 gap-3"
      }
    >
      <View className="flex-1">
        <Text className="text-title-sm font-medium text-foreground">
          {title}
        </Text>
        <Text className="text-caption text-muted-foreground mt-0.5">
          {description}
        </Text>
      </View>
      <Switch
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </View>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <View className="gap-2">
      <View className="px-1">
        <Text className="text-caption uppercase tracking-wider text-muted-foreground">
          {title}
        </Text>
        {description ? (
          <Text className="text-caption text-muted-foreground mt-1">
            {description}
          </Text>
        ) : null}
      </View>
      <View className="rounded-md border border-border bg-card overflow-hidden">
        {children}
      </View>
    </View>
  );
}
