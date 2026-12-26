/**
 * Workspace Hub tab — replaces the legacy redirect stub & cramped floating
 * popover with a full-screen Multica 1.0 navigation hub.
 *
 * Draws its own `<Header right={<HeaderActions />} />` just like the other
 * tab roots (`inbox`, `chat`, `my-issues`, `projects`) so global search and
 * quick actions stay one tap away.
 */
import { View } from "react-native";
import { Header } from "@/components/ui/header";
import { HeaderActions } from "@/components/ui/app-header-actions";
import { WorkspaceHubBody } from "@/components/nav/workspace-hub-screen";
import { useTranslation } from "@/lib/i18n/react";

export default function MoreHubTab() {
  const { t } = useTranslation();
  return (
    <View className="flex-1 bg-background">
      <Header title={t("nav.workspaceHub")} right={<HeaderActions />} />
      <WorkspaceHubBody />
    </View>
  );
}
