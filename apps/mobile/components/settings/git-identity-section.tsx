/**
 * Personal Git identity & GitHub account binding section (MUL-10855).
 *
 * Mirrors web `packages/views/settings/components/git-identity-section.tsx`:
 *   - Shows personal GitHub binding status (`@github_login` + noreply email).
 *   - Opens `GET /api/me/github/connect?desktop=1` in the system browser and
 *     syncs `api.getMe()` automatically when returning to the foreground.
 *   - Disconnects via `DELETE /api/me/github` behind a confirmation alert.
 *   - Expandable manual `git_name` / `git_email` override with live
 *     `Co-authored-by: <name> <email>` preview and partial-PATCH save
 *     (`buildGitIdentityPatch` — never overwrites untouched fields).
 */
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Pressable,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { api } from "@/data/api";
import { useAuthStore } from "@/data/auth-store";
import { useEditedValue } from "@/lib/edited-value";
import {
  buildGitIdentityPatch,
  deriveCoAuthorTrailer,
  gitIdentityFormDirty,
} from "@/lib/git-identity";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";

export function GitIdentitySection() {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);

  const githubLogin = user?.github_login ?? null;
  const githubNoreply = user?.github_noreply_email ?? null;
  const savedGitName = user?.git_name ?? "";
  const savedGitEmail = user?.git_email ?? "";

  const gitNameField = useEditedValue(savedGitName, user?.id);
  const gitEmailField = useEditedValue(savedGitEmail, user?.id);
  const gitName = gitNameField.value;
  const gitEmail = gitEmailField.value;

  const [editingManual, setEditingManual] = useState(
    Boolean(savedGitName || savedGitEmail),
  );
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [awaitingSync, setAwaitingSync] = useState(false);

  // Open manual editor automatically when switching to an account that has
  // explicit manual overrides stored.
  useEffect(() => {
    setEditingManual(Boolean(user?.git_name || user?.git_email));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on user identity
  }, [user?.id]);

  // After launching personal GitHub OAuth in the external browser (`?desktop=1`
  // completes with a static confirmation page), refresh `/api/me` when the user
  // returns to the app so the linked login appears immediately.
  useEffect(() => {
    if (!awaitingSync) return;
    let active = true;
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") return;
      void api
        .getMe()
        .then((fresh) => {
          if (!active) return;
          setUser(fresh);
          if (fresh.github_login) {
            setAwaitingSync(false);
            Alert.alert(
              t("gitIdentity.sectionTitle"),
              t("gitIdentity.toastConnected"),
            );
          }
        })
        .catch(() => {
          // Transient foreground network failure — keep awaiting so the next
          // return or manual Sync still succeeds.
        });
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [awaitingSync, setUser, t]);

  const dirty = gitIdentityFormDirty(
    {
      gitName: gitNameField.edited ? user?.git_name : gitName,
      gitEmail: gitEmailField.edited ? user?.git_email : gitEmail,
    },
    { gitName, gitEmail },
  );

  const trailerPreview = deriveCoAuthorTrailer({
    gitName,
    gitEmail,
    userName: user?.name,
    githubLogin,
    githubNoreplyEmail: githubNoreply,
  });

  const handleConnectGitHub = async () => {
    if (connecting || disconnecting) return;
    setConnecting(true);
    try {
      const response = await api.getMyGitHubConnectURL({ desktop: true });
      if (!response.configured || !response.url) {
        Alert.alert(
          t("gitIdentity.sectionTitle"),
          t("gitIdentity.notConfigured"),
        );
        return;
      }
      setAwaitingSync(true);
      await Linking.openURL(response.url);
    } catch (err) {
      setAwaitingSync(false);
      Alert.alert(
        t("gitIdentity.connectFailedTitle"),
        err instanceof Error ? err.message : t("gitIdentity.connectFailed"),
      );
    } finally {
      setConnecting(false);
    }
  };

  const confirmDisconnectGitHub = () => {
    if (disconnecting || connecting) return;
    Alert.alert(
      t("gitIdentity.disconnectTitle"),
      t("gitIdentity.disconnectConfirm"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("gitIdentity.disconnect"),
          style: "destructive",
          onPress: () => {
            void (async () => {
              setDisconnecting(true);
              try {
                const updated = await api.disconnectMyGitHub();
                setAwaitingSync(false);
                setUser(updated);
                Alert.alert(
                  t("gitIdentity.sectionTitle"),
                  t("gitIdentity.toastDisconnected"),
                );
              } catch (err) {
                Alert.alert(
                  t("gitIdentity.disconnectFailedTitle"),
                  err instanceof Error
                    ? err.message
                    : t("gitIdentity.disconnectFailed"),
                );
              } finally {
                setDisconnecting(false);
              }
            })();
          },
        },
      ],
    );
  };

  const handleSaveManual = async () => {
    if (!dirty || saving) return;
    const patch = buildGitIdentityPatch(
      {
        gitName: gitNameField.edited ? user?.git_name : gitName,
        gitEmail: gitEmailField.edited ? user?.git_email : gitEmail,
      },
      { gitName, gitEmail },
    );
    if (Object.keys(patch).length === 0) return;
    setSaving(true);
    try {
      const updated = await api.updateMe(patch);
      if (patch.git_name !== undefined) gitNameField.markSaved(patch.git_name);
      if (patch.git_email !== undefined) {
        gitEmailField.markSaved(patch.git_email);
      }
      setUser(updated);
    } catch (err) {
      Alert.alert(
        t("gitIdentity.saveFailedTitle"),
        err instanceof Error ? err.message : t("gitIdentity.saveFailed"),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <View className="gap-3">
      <View className="gap-0.5">
        <Text className="text-title-sm font-semibold text-foreground">
          {t("gitIdentity.sectionTitle")}
        </Text>
        <Text className="text-caption text-muted-foreground leading-4">
          {t("gitIdentity.sectionDescription")}
        </Text>
      </View>

      <Card className="overflow-hidden">
        {/* Personal GitHub binding row */}
        <View className="p-4 gap-3">
          <View className="flex-row items-start gap-3">
            <View className="size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary">
              <Ionicons
                name="logo-github"
                size={18}
                color={palette.foreground}
              />
            </View>
            <View className="min-w-0 flex-1 gap-1">
              <View className="flex-row flex-wrap items-center gap-2">
                <Text className="text-body font-medium text-foreground">
                  {t("gitIdentity.githubLabel")}
                </Text>
                <View
                  className={
                    githubLogin
                      ? "rounded-full bg-emerald-500/15 px-2 py-0.5"
                      : "rounded-full bg-secondary px-2 py-0.5"
                  }
                >
                  <Text
                    className={
                      githubLogin
                        ? "text-micro font-medium text-emerald-600 dark:text-emerald-400"
                        : "text-micro font-medium text-muted-foreground"
                    }
                  >
                    {githubLogin
                      ? t("gitIdentity.statusConnected")
                      : t("gitIdentity.statusNotConnected")}
                  </Text>
                </View>
              </View>
              <Text className="text-caption text-muted-foreground leading-4">
                {githubLogin
                  ? `@${githubLogin}${githubNoreply ? ` · ${githubNoreply}` : ""}`
                  : t("gitIdentity.githubConnectHint")}
              </Text>
            </View>
          </View>

          {githubLogin ? (
            <View className="flex-row items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={connecting || disconnecting}
                onPress={() => void handleConnectGitHub()}
              >
                {connecting ? (
                  <ActivityIndicator size="small" />
                ) : (
                  <Ionicons
                    name="refresh-outline"
                    size={14}
                    color={palette.foreground}
                  />
                )}
                <Text>
                  {connecting
                    ? t("gitIdentity.githubConnecting")
                    : t("gitIdentity.githubSync")}
                </Text>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={disconnecting || connecting}
                onPress={confirmDisconnectGitHub}
              >
                <Ionicons
                  name="unlink-outline"
                  size={14}
                  color={palette.destructive}
                />
                <Text className="text-destructive">
                  {disconnecting
                    ? t("gitIdentity.disconnecting")
                    : t("gitIdentity.disconnect")}
                </Text>
              </Button>
            </View>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={connecting}
              onPress={() => void handleConnectGitHub()}
            >
              {connecting ? (
                <ActivityIndicator size="small" />
              ) : (
                <Ionicons
                  name="logo-github"
                  size={14}
                  color={palette.foreground}
                />
              )}
              <Text>
                {connecting
                  ? t("gitIdentity.githubConnecting")
                  : t("gitIdentity.githubConnect")}
              </Text>
            </Button>
          )}
        </View>

        <View className="h-px bg-border" />

        {/* Manual override & live Co-authored-by preview */}
        {!editingManual && githubLogin && trailerPreview ? (
          <View className="p-4 gap-2.5">
            <View className="flex-row items-center justify-between gap-2">
              <Text className="text-caption font-medium text-foreground">
                {t("gitIdentity.coAuthorLabel")}
              </Text>
              <Button
                variant="outline"
                size="sm"
                onPress={() => setEditingManual(true)}
              >
                <Ionicons
                  name="pencil-outline"
                  size={13}
                  color={palette.foreground}
                />
                <Text>{t("gitIdentity.customize")}</Text>
              </Button>
            </View>
            <View className="rounded-md border border-border bg-secondary/60 px-2.5 py-2">
              <Text
                selectable
                className="font-mono text-micro text-foreground"
              >
                {trailerPreview}
              </Text>
            </View>
          </View>
        ) : !editingManual ? (
          <Pressable
            onPress={() => setEditingManual(true)}
            accessibilityRole="button"
            className="flex-row items-center justify-between gap-3 p-4 active:bg-secondary/60"
          >
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-body font-medium text-foreground">
                {t("gitIdentity.manualLabel")}
              </Text>
              <Text className="text-caption text-muted-foreground leading-4">
                {t("gitIdentity.manualHint")}
              </Text>
            </View>
            <View className="flex-row items-center gap-1">
              <Text className="text-caption font-medium text-primary">
                {t("gitIdentity.manualAction")}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={14}
                color={palette.primary}
              />
            </View>
          </Pressable>
        ) : (
          <View className="p-4 gap-4">
            <View className="gap-1.5">
              <Text className="text-caption font-medium text-muted-foreground">
                {t("gitIdentity.gitNameLabel")}
              </Text>
              <TextField
                value={gitName}
                onChangeText={gitNameField.setValue}
                placeholder={t("gitIdentity.gitNamePlaceholder")}
                autoCapitalize="words"
                autoCorrect={false}
                editable={!saving}
              />
              <Text className="text-caption text-muted-foreground/70">
                {t("gitIdentity.gitNameHint")}
              </Text>
            </View>

            <View className="gap-1.5">
              <Text className="text-caption font-medium text-muted-foreground">
                {t("gitIdentity.gitEmailLabel")}
              </Text>
              <TextField
                value={gitEmail}
                onChangeText={gitEmailField.setValue}
                placeholder={t("gitIdentity.gitEmailPlaceholder")}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                editable={!saving}
              />
              <Text className="text-caption text-muted-foreground/70">
                {t("gitIdentity.gitEmailHint")}
              </Text>
            </View>

            {trailerPreview ? (
              <View className="gap-1.5">
                <Text className="text-caption font-medium text-muted-foreground">
                  {t("gitIdentity.previewLabel")}
                </Text>
                <View className="rounded-md border border-border bg-secondary/60 px-2.5 py-2">
                  <Text
                    selectable
                    className="font-mono text-micro text-foreground"
                  >
                    {trailerPreview}
                  </Text>
                </View>
              </View>
            ) : null}

            <View className="flex-row items-center justify-end gap-2">
              {githubLogin && !gitName.trim() && !gitEmail.trim() && !dirty ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onPress={() => setEditingManual(false)}
                >
                  <Text>{t("gitIdentity.doneCustomizing")}</Text>
                </Button>
              ) : null}
              <Button
                size="sm"
                disabled={!dirty || saving}
                onPress={() => void handleSaveManual()}
              >
                <Text>
                  {saving ? t("profile.saving") : t("gitIdentity.save")}
                </Text>
              </Button>
            </View>
          </View>
        )}
      </Card>
    </View>
  );
}
