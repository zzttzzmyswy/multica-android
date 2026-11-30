/**
 * The members page's "share links" view (iteration 305) — web's fifth members
 * tab (`members-tab.tsx:1221`), which the phone had no equivalent for.
 *
 * Scope, matching web exactly:
 *   - owners/admins only. The server gates all three writes behind
 *     `RequireWorkspaceRoleFromURL(owner, admin)` and the list request is
 *     disabled for everyone else (`shareLinkListOptions`), so a member never
 *     fires a 403 on page load.
 *   - one row per *active* link. In practice that is at most one: creating a
 *     new link deactivates the previous one in the same transaction. The list
 *     is still rendered as a list because the server's query returns rows, and
 *     pre-judging "there is only ever one" is the kind of assumption that
 *     breaks silently when the server changes it.
 *   - a row shows: uses ("3 / ∞"), expiry, the full join URL, the granted role,
 *     copy, revoke.
 *
 * What the row deliberately does NOT do: offer `max_uses`. Web's create dialog
 * exposes only role + expiry, and `max_uses` is an API field its UI never
 * sends. Adding it here would be a phone-only feature with no web counterpart
 * to compare against.
 */
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Clipboard from "expo-clipboard";
import type { MemberRole, ShareLink } from "@multica/core/types";
import {
  SHARE_LINK_DEFAULT_EXPIRY_HOURS,
  SHARE_LINK_DEFAULT_ROLE,
  buildShareLinkJoinUrl,
  describeShareLinkUses,
  isShareLinkExpired,
  shareLinkRoleLabelFallback,
  shareLinkRoleOption,
} from "@multica/core/workspace/share-links";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { formatDateTime } from "@/lib/autopilot-format";
import { getWebBaseUrl } from "@/data/server-config";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";

/** Web's `expiryOptions` (members-tab.tsx:1195-1200), in its order. `null`
 *  means "never" — the API expresses that by omitting `expires_in`. */
const EXPIRY_CHOICES: { hours: number | null; labelKey: string }[] = [
  { hours: 24, labelKey: "members.shareLinkExpiry24h" },
  { hours: SHARE_LINK_DEFAULT_EXPIRY_HOURS, labelKey: "members.shareLinkExpiry7d" },
  { hours: 720, labelKey: "members.shareLinkExpiry30d" },
  { hours: null, labelKey: "members.shareLinkExpiryNever" },
];

export function ShareLinksSection({
  links,
  isLoading,
  error,
  canManage,
  creating,
  revokingId,
  onCreate,
  onRevoke,
}: {
  links: ShareLink[];
  isLoading: boolean;
  error: unknown;
  canManage: boolean;
  creating: boolean;
  revokingId: string | null;
  onCreate: (input: { role: MemberRole; expiresInHours: number | null }) => void;
  onRevoke: (link: ShareLink) => void;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const [createVisible, setCreateVisible] = useState(false);

  // Built once per render pass: the app's web origin can change at runtime
  // (self-hosted server override), so a link minted against deployment A must
  // carry A's origin, not the build-time default.
  const webBase = getWebBaseUrl();

  const onCopy = useCallback(
    (link: ShareLink) => {
      const url = buildShareLinkJoinUrl(webBase, link.code);
      if (!url) {
        // No web origin configured. Say so plainly rather than copying a
        // half-built URL the recipient cannot use or diagnose.
        Alert.alert(t("members.shareLinkCopyFailed"));
        return;
      }
      void Clipboard.setStringAsync(url).then((ok) =>
        Alert.alert(
          t(ok ? "members.shareLinkCopied" : "members.shareLinkCopyFailed"),
        ),
      );
    },
    [webBase, t],
  );

  const title = useMemo(
    () => t("members.shareLinksTitle"),
    [t],
  );

  return (
    <View>
      <Text className="px-4 pt-5 pb-2 text-caption uppercase tracking-wider text-muted-foreground font-medium">
        {title}
      </Text>

      {/* Create entry — the whole point of the view. Kept above the list so it
          is reachable in the empty state too, which is the first thing an
          admin sees. */}
      <Pressable
        onPress={() => setCreateVisible(true)}
        disabled={!canManage}
        className={cn(
          "mx-4 flex-row items-center gap-2 rounded-xl border border-border bg-background px-3 py-3",
          canManage ? "active:bg-secondary" : "opacity-50",
        )}
        accessibilityRole="button"
      >
        <Ionicons name="link-outline" size={17} color={theme.brand} />
        <View className="flex-1 min-w-0">
          <Text className="text-body font-medium text-foreground">
            {t("members.shareLinkCreateTitle")}
          </Text>
          <Text className="text-caption text-muted-foreground">
            {t("members.shareLinksDescription")}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={14} color={theme.mutedForeground} />
      </Pressable>

      {isLoading ? (
        <View className="items-center justify-center py-10">
          <ActivityIndicator />
        </View>
      ) : error ? (
        <View className="px-4 pt-3">
          <Text className="text-caption text-destructive">
            {t("members.shareLinkLoadFailed")}
            {error instanceof Error ? `: ${error.message}` : ""}
          </Text>
        </View>
      ) : links.length === 0 ? (
        <View className="pt-8 items-center justify-center px-6 gap-1">
          <Ionicons name="link-outline" size={32} color={theme.mutedForeground} />
          <Text className="text-body text-muted-foreground text-center mt-2">
            {t("members.shareLinksEmpty")}
          </Text>
        </View>
      ) : (
        <View className="mx-4 mt-3 rounded-xl border border-border bg-background overflow-hidden">
          {links.map((link, idx) => (
            <View key={link.id} className={cn(idx > 0 && "border-t border-border")}>
              <ShareLinkRow
                link={link}
                webBase={webBase}
                busy={revokingId === link.id}
                disabled={revokingId !== null}
                onCopy={() => onCopy(link)}
                onRevoke={() => onRevoke(link)}
              />
            </View>
          ))}
        </View>
      )}

      <CreateShareLinkModal
        visible={createVisible}
        saving={creating}
        onSubmit={(input) => {
          onCreate(input);
          setCreateVisible(false);
        }}
        onClose={() => setCreateVisible(false)}
      />
    </View>
  );
}

function ShareLinkRow({
  link,
  webBase,
  busy,
  disabled,
  onCopy,
  onRevoke,
}: {
  link: ShareLink;
  webBase: string;
  busy: boolean;
  disabled: boolean;
  onCopy: () => void;
  onRevoke: () => void;
}) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const uses = describeShareLinkUses(link);
  const expired = isShareLinkExpired(link);
  const joinUrl = buildShareLinkJoinUrl(webBase, link.code);

  // An unknown role is shown verbatim. Coercing it to `member` would display a
  // guest/admin link as an ordinary one, which is worse than a raw string.
  const knownRole = shareLinkRoleOption(link.role);
  const roleLabel = knownRole
    ? t(`members.role.${knownRole}`)
    : shareLinkRoleLabelFallback(link.role);

  return (
    <View className="px-4 py-3 flex-row items-center gap-3">
      <View className="h-9 w-9 items-center justify-center rounded-full bg-muted">
        <Ionicons name="link-outline" size={16} color={theme.mutedForeground} />
      </View>
      <View className="flex-1 min-w-0 gap-0.5">
        <View className="flex-row flex-wrap items-center gap-x-1">
          <Text
            className={cn(
              "text-body font-medium",
              expired ? "text-destructive" : "text-foreground",
            )}
          >
            {t("members.shareLinkUses", { used: uses.used, max: uses.max })}
          </Text>
          {link.expires_at ? (
            <Text
              className={cn(
                "text-caption",
                expired ? "text-destructive" : "text-muted-foreground",
              )}
              numberOfLines={1}
            >
              ·{" "}
              {expired
                ? t("members.shareLinkExpired")
                : t("members.shareLinkExpires", {
                    date: formatDateTime(link.expires_at),
                  })}
            </Text>
          ) : (
            <Text className="text-caption text-muted-foreground" numberOfLines={1}>
              · {t("members.shareLinkNeverExpires")}
            </Text>
          )}
        </View>
        {/* The full join URL, monospaced and truncated — web renders the same
            string in `font-mono` with a tooltip. On a phone the copy button is
            the tooltip. */}
        <Text
          className="font-mono text-caption text-muted-foreground"
          numberOfLines={1}
          ellipsizeMode="middle"
        >
          {joinUrl || link.code}
        </Text>
        <Text className="text-caption text-muted-foreground/70" numberOfLines={1}>
          {roleLabel}
        </Text>
      </View>
      <Pressable
        onPress={onCopy}
        accessibilityRole="button"
        accessibilityLabel={t("members.shareLinkCopy")}
        className="h-9 w-9 items-center justify-center rounded-full active:bg-secondary"
      >
        <Ionicons name="copy-outline" size={17} color={theme.mutedForeground} />
      </Pressable>
      <Pressable
        onPress={onRevoke}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={t("members.shareLinkRevoke")}
        className={cn(
          "h-9 w-9 items-center justify-center rounded-full active:bg-secondary",
          disabled && "opacity-40",
        )}
      >
        {busy ? (
          <ActivityIndicator size="small" color={theme.destructive} />
        ) : (
          <Ionicons name="trash-outline" size={17} color={theme.destructive} />
        )}
      </Pressable>
    </View>
  );
}

function CreateShareLinkModal({
  visible,
  saving,
  onSubmit,
  onClose,
}: {
  visible: boolean;
  saving: boolean;
  onSubmit: (input: { role: MemberRole; expiresInHours: number | null }) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [role, setRole] = useState<MemberRole>(
    shareLinkRoleOption(SHARE_LINK_DEFAULT_ROLE) ?? "member",
  );
  // HOURS throughout. Web's default is 168 (7 days) — passing 7 here would
  // mint a link that expires the same evening with nothing on screen saying so.
  const [expiryHours, setExpiryHours] = useState<number | null>(
    SHARE_LINK_DEFAULT_EXPIRY_HOURS,
  );

  const reset = () => {
    setRole(shareLinkRoleOption(SHARE_LINK_DEFAULT_ROLE) ?? "member");
    setExpiryHours(SHARE_LINK_DEFAULT_EXPIRY_HOURS);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={saving ? undefined : onClose}
    >
      <Pressable
        className="flex-1 bg-black/40"
        onPress={saving ? undefined : () => { reset(); onClose(); }}
      >
        <View className="flex-1 items-center justify-center px-6">
          <Pressable onPress={() => {}} className="w-full max-w-sm">
            <View className="bg-popover rounded-2xl p-4 gap-3">
              <Text className="text-title-sm font-semibold text-foreground">
                {t("members.shareLinkCreateTitle")}
              </Text>
              {/* Web states the rotation rule in its dialog description. On a
                  phone the same sentence matters more, because the previous
                  link disappears from the list the moment this succeeds. */}
              <Text className="text-caption text-muted-foreground">
                {t("members.shareLinkCreateDescription")}
              </Text>

              <View className="gap-1.5">
                <Text className="text-caption text-muted-foreground">
                  {t("members.shareLinkRoleLabel")}
                </Text>
                <View className="flex-row gap-2">
                  {(["member", "admin"] as const).map((option) => {
                    const selected = role === option;
                    return (
                      <Pressable
                        key={option}
                        onPress={() => setRole(option)}
                        disabled={saving}
                        className={cn(
                          "flex-1 items-center rounded-md border px-3 py-2",
                          selected
                            ? "border-brand bg-brand/10"
                            : "border-border bg-secondary/50",
                          saving && "opacity-50",
                        )}
                      >
                        <Text
                          className={cn(
                            "text-body font-medium",
                            selected ? "text-brand" : "text-foreground",
                          )}
                        >
                          {t(`members.role.${option}`)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View className="gap-1.5">
                <Text className="text-caption text-muted-foreground">
                  {t("members.shareLinkExpiryLabel")}
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {EXPIRY_CHOICES.map((choice) => {
                    const selected = expiryHours === choice.hours;
                    return (
                      <Pressable
                        key={choice.labelKey}
                        onPress={() => setExpiryHours(choice.hours)}
                        disabled={saving}
                        className={cn(
                          "rounded-full border px-3 py-1.5",
                          selected
                            ? "border-brand bg-brand/10"
                            : "border-border bg-secondary/50",
                          saving && "opacity-50",
                        )}
                      >
                        <Text
                          className={cn(
                            "text-caption font-medium",
                            selected ? "text-brand" : "text-foreground",
                          )}
                        >
                          {t(choice.labelKey)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View className="flex-row justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => { reset(); onClose(); }}
                  disabled={saving}
                >
                  <Text>{t("common.cancel")}</Text>
                </Button>
                <Button
                  size="sm"
                  onPress={() => { onSubmit({ role, expiresInHours: expiryHours }); reset(); }}
                  disabled={saving}
                >
                  <Text>
                    {saving
                      ? t("members.shareLinkCreating")
                      : t("members.shareLinkCreate")}
                  </Text>
                </Button>
              </View>
            </View>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}
