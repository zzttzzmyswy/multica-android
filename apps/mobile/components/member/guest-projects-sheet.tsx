/**
 * Guest projects editor (iteration 309) — mobile port of web's
 * `GuestProjectsField` + its "manage projects" dialog
 * (`web/main:packages/views/settings/components/guest-projects.tsx`).
 *
 * A guest sees ONLY the projects listed here and takes no seat, so this sheet
 * is the whole of a guest's access. It is reachable two ways, matching web:
 *
 *   - **while demoting** a member to guest — the role change carries the
 *     projects, because the server rejects a guest with none;
 *   - **later**, from a guest's row menu ("Manage accessible projects") — the
 *     guest already exists and this only widens or narrows it.
 *
 * Both paths share this sheet and `lib/guest-projects.ts`, so the floor (at
 * least one) and the ceiling (100) are decided in exactly one place.
 *
 * Deliberate omissions from web, both because a phone has no room for them and
 * neither changes what is saved: the inline chip field on the row (the row
 * shows the project names as text, and the sheet is where they change), and the
 * "Add project…" dropdown (a tap-to-toggle list reads better on touch than a
 * menu that opens another menu).
 */
import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { ProjectIcon } from "@/components/ui/project-icon";
import { useTranslation } from "@/lib/i18n/react";
import { cn } from "@/lib/utils";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { projectListOptions } from "@/data/queries/projects";
import {
  MAX_GUEST_PROJECTS,
  remainingProjects,
  shareableProjects,
  toggleProject,
  validateGuestProjects,
} from "@/lib/guest-projects";

interface Props {
  visible: boolean;
  wsId: string | null;
  /** The projects already shared with this guest (empty while demoting). */
  initialProjectIds: readonly string[];
  /** Confirm label — "Save" when editing, "Move to guest" when demoting. */
  confirmLabel: string;
  busy?: boolean;
  onCancel: () => void;
  /**
   * Called with the validated selection. The caller owns the write: demoting
   * sends it inside the role change, editing sends it to the projects endpoint.
   */
  onConfirm: (projectIds: string[]) => void;
}

export function GuestProjectsSheet({
  visible,
  wsId,
  initialProjectIds,
  confirmLabel,
  busy = false,
  onCancel,
  onConfirm,
}: Props) {
  const { t } = useTranslation();
  const theme = useThemePalette();
  const { data: projects = [], isLoading } = useQuery({
    ...projectListOptions(wsId),
    enabled: visible && !!wsId,
  });

  const shareable = useMemo(() => shareableProjects(projects), [projects]);
  const knownIds = useMemo(() => shareable.map((p) => p.id), [shareable]);

  const [selected, setSelected] = useState<string[]>([]);
  // The "pick at least one" hint appears only after the user has touched the
  // list — a sheet that opens on an existing guest is not an error.
  const [touched, setTouched] = useState(false);

  // Re-seed on every open so a previous session's draft can never leak into the
  // next one (the row this opens for may be a different guest entirely).
  useEffect(() => {
    if (!visible) return;
    setSelected([...initialProjectIds]);
    setTouched(false);
  }, [visible, initialProjectIds]);

  const validation = validateGuestProjects(selected, knownIds);
  const atCeiling = selected.length >= MAX_GUEST_PROJECTS;
  const remaining = useMemo(
    () => remainingProjects(shareable, selected),
    [shareable, selected],
  );

  const showEmptyHint = touched && validation.problem === "none-selected";
  const showUnknownHint = validation.problem === "unknown-project";
  const showCeilingHint = validation.problem === "too-many" || atCeiling;

  const noProjectsAtAll = !isLoading && shareable.length === 0;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onCancel}
    >
      <View className="flex-1 justify-end bg-black/40">
        <View className="max-h-[85%] rounded-t-2xl bg-background">
          <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
            <Text className="text-title-sm font-semibold text-foreground">
              {t("members.guestProjectsLabel")}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.cancel")}
              onPress={onCancel}
              hitSlop={8}
            >
              <Ionicons name="close" size={22} color={theme.mutedForeground} />
            </Pressable>
          </View>

          <Text className="px-4 pt-3 text-caption text-muted-foreground">
            {t("members.guestProjectsHint")}
          </Text>

          <ScrollView className="mt-3" contentContainerClassName="px-4 pb-4">
            {isLoading ? (
              <Text className="py-6 text-center text-caption text-muted-foreground">
                {t("members.guestProjectsLoading")}
              </Text>
            ) : noProjectsAtAll ? (
              <Text className="py-6 text-center text-caption text-muted-foreground">
                {t("members.guestProjectsEmpty")}
              </Text>
            ) : (
              <>
                {selected.length > 0 ? (
                  <View className="mb-3 flex-row flex-wrap gap-2">
                    {selected.map((id) => {
                      const project = shareable.find((p) => p.id === id);
                      return (
                        <Pressable
                          key={id}
                          accessibilityRole="button"
                          accessibilityLabel={t("a11y.removeFile")}
                          onPress={() => {
                            setTouched(true);
                            setSelected((prev) => toggleProject(prev, id));
                          }}
                          className="flex-row items-center gap-1.5 rounded-full bg-muted px-3 py-1.5"
                        >
                          <ProjectIcon icon={project?.icon} size="sm" />
                          <Text className="text-caption text-foreground" numberOfLines={1}>
                            {project?.title ?? id}
                          </Text>
                          <Ionicons name="close" size={13} color={theme.mutedForeground} />
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}

                {remaining.map((project) => (
                  <Pressable
                    key={project.id}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: atCeiling }}
                    disabled={atCeiling}
                    onPress={() => {
                      setTouched(true);
                      setSelected((prev) => toggleProject(prev, project.id));
                    }}
                    className={cn(
                      "flex-row items-center gap-2.5 rounded-lg px-2 py-3",
                      atCeiling && "opacity-40",
                    )}
                  >
                    <ProjectIcon icon={project.icon} size="sm" />
                    <Text
                      className="flex-1 text-body text-foreground"
                      numberOfLines={1}
                    >
                      {project.title}
                    </Text>
                    <Ionicons
                      name="add-circle-outline"
                      size={20}
                      color={theme.mutedForeground}
                    />
                  </Pressable>
                ))}
              </>
            )}

            {showEmptyHint ? (
              <Text className="pt-2 text-caption text-destructive">
                {t("members.guestProjectsRequired")}
              </Text>
            ) : null}
            {showUnknownHint ? (
              <Text className="pt-2 text-caption text-destructive">
                {t("members.guestProjectsSaveFailed")}
              </Text>
            ) : null}
            {showCeilingHint ? (
              <Text className="pt-2 text-caption text-muted-foreground">
                {t("members.guestProjectsTooMany")}
              </Text>
            ) : null}
          </ScrollView>

          <View className="border-t border-border px-4 py-3">
            <Button
              onPress={() => onConfirm(validation.projectIds)}
              disabled={!validation.ok || busy || noProjectsAtAll}
            >
              <Text>{busy ? t("common.saving") : confirmLabel}</Text>
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  );
}
