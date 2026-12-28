/**
 * Above-input `$skill` suggestion bar (aligned with Web
 * `packages/views/editor/extensions/skill-suggestion.tsx` — MUL-11460).
 *
 * Groups items into:
 *   1. Bound to target agent (`agent`)
 *   2. Workspace skills mounted ephemerally for this turn (`workspace`)
 */
import { useMemo } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Text } from "@/components/ui/text";
import { useTranslation } from "@/lib/i18n/react";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import type { SkillPickerItem, SkillPickerMode } from "@/lib/skill-trigger";

interface Props {
  visible: boolean;
  items: readonly SkillPickerItem[];
  query: string;
  mode?: SkillPickerMode;
  onSelect: (item: SkillPickerItem) => void;
}

export function SkillSuggestionBar({
  visible,
  items,
  query,
  mode = "execute",
  onSelect,
}: Props) {
  const { t } = useTranslation();
  const theme = useThemePalette();

  const sections = useMemo(() => {
    const agent = items.filter((item) => item.group === "agent");
    const workspace = items.filter((item) => item.group === "workspace");
    const out: Array<{ group: "agent" | "workspace"; items: SkillPickerItem[] }> = [];
    if (agent.length > 0) out.push({ group: "agent", items: agent });
    if (workspace.length > 0) out.push({ group: "workspace", items: workspace });
    return out;
  }, [items]);

  if (!visible) return null;

  return (
    <View
      className="absolute left-2 right-2 bottom-full mb-1 z-50 overflow-hidden rounded-xl border border-border bg-card shadow-lg"
      style={{ maxHeight: 260, elevation: 6 }}
    >
      {sections.length === 0 ? (
        <View className="px-3 py-2.5">
          <Text className="text-caption text-muted-foreground">
            {query.trim()
              ? t("composer.skillPicker.noResults")
              : t("composer.skillPicker.noSkills")}
          </Text>
        </View>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled>
          {sections.map((section, sectionIdx) => (
            <View
              key={section.group}
              className={sectionIdx > 0 ? "border-t border-border/70" : undefined}
            >
              <View className="px-3 pt-2 pb-1">
                <Text className="text-micro font-medium uppercase tracking-wider text-muted-foreground">
                  {section.group === "agent"
                    ? t("composer.skillPicker.groupEnabled")
                    : mode === "execute"
                      ? t("composer.skillPicker.groupWorkspace")
                      : t("composer.skillPicker.groupWorkspaceReference")}
                </Text>
              </View>
              {section.items.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => onSelect(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`$${item.label}`}
                  className="min-h-11 flex-row items-start gap-2 px-3 py-2 active:bg-secondary"
                >
                  <Ionicons
                    name="sparkles-outline"
                    size={15}
                    color={theme.info}
                    style={{ marginTop: 2 }}
                  />
                  <View className="flex-1 min-w-0">
                    <Text
                      className="font-mono text-caption font-medium text-foreground"
                      numberOfLines={1}
                    >
                      ${item.label}
                    </Text>
                    {item.description ? (
                      <Text
                        className="text-micro text-muted-foreground"
                        numberOfLines={1}
                      >
                        {item.description}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              ))}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}
