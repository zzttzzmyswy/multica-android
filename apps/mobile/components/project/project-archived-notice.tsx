/**
 * The "this project is archived" strip on the project detail page (iteration
 * 302) — web's `ArchivedProjectNotice` (`project-archive.tsx:214-243`).
 *
 * Why a strip rather than only the row badge: someone who opened the project
 * from a pin, a search hit or an old link does not necessarily know it is
 * archived, and the surface they are looking at will silently refuse to create
 * issues (`project_archived`, 409). The strip states both facts at the place
 * the refusal happens, and carries the way back.
 *
 * It says nothing about autopilots. Restore clears `archived_at` and nothing
 * else — the autopilots the archive paused stay paused — so a "restore
 * everything" phrasing here would be a promise the code does not keep.
 */
import { View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";

export function ProjectArchivedNotice({
  onRestore,
  restoring = false,
}: {
  onRestore?: () => void;
  /** A restore is in flight — the button says so and stops accepting taps
   *  rather than queueing a second write. */
  restoring?: boolean;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();

  return (
    <View
      accessibilityRole="alert"
      className="mx-4 mt-3 flex-row items-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2"
    >
      <Ionicons name="archive-outline" size={14} color={palette.mutedForeground} />
      <Text className="min-w-0 flex-1 text-caption text-muted-foreground">
        {t("project.archivedNotice")}
      </Text>
      {onRestore ? (
        <Button
          variant="outline"
          onPress={onRestore}
          disabled={restoring}
          accessibilityState={{ disabled: restoring, busy: restoring }}
          className="min-h-0 rounded-md px-2.5 py-1"
        >
          <Text className="text-caption">{t("projects.restore")}</Text>
        </Button>
      ) : null}
    </View>
  );
}
