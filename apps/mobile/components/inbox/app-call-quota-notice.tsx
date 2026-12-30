/**
 * Inbox detail notice for `app_tool_calls_quota_exceeded` (MUL-10047).
 * Displays the workspace's monthly limit & reset time and links directly to
 * Billing settings so owners/admins can upgrade or add seats.
 */
import { View } from "react-native";
import { router } from "expo-router";
import type { InboxItem } from "@multica/core/types";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useIntlLocale, useTranslation } from "@/lib/i18n/react";

function formatResetAt(value: string | undefined, locale: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function AppCallQuotaNotice({ item }: { item: InboxItem }) {
  const { t } = useTranslation();
  const locale = useIntlLocale();
  const wsSlug = useWorkspaceStore((s) => s.currentWorkspaceSlug);
  const details = item.details ?? {};
  const resetAt = formatResetAt(details.reset_at, locale);
  const body =
    details.limit && resetAt
      ? t("inbox.detail.appToolCallsQuotaBody", {
          limit: details.limit,
          resetAt,
        })
      : item.body;

  return (
    <View className="mt-4 gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
      {body ? (
        <Text className="text-body leading-relaxed text-foreground">{body}</Text>
      ) : null}
      {wsSlug ? (
        <View className="flex-row">
          <Button
            size="sm"
            onPress={() =>
              router.push(`/${wsSlug}/more/settings/billing` as never)
            }
          >
            <Text>{t("inbox.detail.appToolCallsQuotaAction")}</Text>
          </Button>
        </View>
      ) : null}
    </View>
  );
}
