import type {
  AppAccountScope,
  AppActionClass,
  AppCatalogEntry,
} from "@multica/core/types";
import {
  formatCategoryName,
  knownCategory,
  type AppAccountStatus,
  type AppCategoryGroup,
} from "@/lib/connected-apps";

type Translate = (
  key: string,
  params?: Record<string, string | number>,
) => string;

export function appClassLabel(cls: AppActionClass, t: Translate): string {
  switch (cls) {
    case "read":
      return t("apps.classes.read.label");
    case "write":
      return t("apps.classes.write.label");
    case "send":
      return t("apps.classes.send.label");
    case "delete":
      return t("apps.classes.delete.label");
    case "share":
      return t("apps.classes.share.label");
  }
}

export function appClassDescription(cls: AppActionClass, t: Translate): string {
  switch (cls) {
    case "read":
      return t("apps.classes.read.description");
    case "write":
      return t("apps.classes.write.description");
    case "send":
      return t("apps.classes.send.description");
    case "delete":
      return t("apps.classes.delete.description");
    case "share":
      return t("apps.classes.share.description");
  }
}

export function appAccountStatusLabel(
  status: AppAccountStatus,
  t: Translate,
): string {
  switch (status) {
    case "connected":
      return t("apps.status.connected");
    case "not_connected":
      return t("apps.status.notConnected");
    case "needs_reconnecting":
      return t("apps.status.needsReconnecting");
    case "requested":
      return t("apps.status.requested");
  }
}

export function appScopeLabel(scope: AppAccountScope, t: Translate): string {
  return scope === "team" ? t("apps.scopes.team") : t("apps.scopes.personal");
}

export function appCallOutcomeLabel(outcome: string, t: Translate): string {
  switch (outcome) {
    case "ok":
      return t("apps.outcome.ok");
    case "error":
      return t("apps.outcome.error");
    case "blocked":
      return t("apps.outcome.blocked");
    case "pending":
      return t("apps.outcome.pending");
    case "approved":
      return t("apps.outcome.approved");
    case "rejected":
      return t("apps.outcome.rejected");
    case "rate_limited":
      return t("apps.outcome.rateLimited");
    case "quota_exceeded":
      return t("apps.outcome.quotaExceeded");
    default:
      return outcome;
  }
}

export function appRequestStatusLabel(status: string, t: Translate): string {
  switch (status) {
    case "approved":
      return t("apps.request.status.approved");
    case "rejected":
      return t("apps.request.status.rejected");
    case "failed":
      return t("apps.request.status.failed");
    case "expired":
      return t("apps.request.status.expired");
    case "cancelled":
      return t("apps.request.status.cancelled");
    default:
      return status;
  }
}

export function appCategoryLabel(
  categoryKey: string | null,
  fallbackName: string,
  t: Translate,
): string {
  switch (categoryKey) {
    case "ai_ml":
      return t("apps.category.aiMl");
    case "developer_tools":
      return t("apps.category.developerTools");
    case "data_analytics":
      return t("apps.category.dataAnalytics");
    case "productivity":
      return t("apps.category.productivity");
    case "collaboration":
      return t("apps.category.collaboration");
    case "marketing_social":
      return t("apps.category.marketingSocial");
    case "documents":
      return t("apps.category.documents");
    case "sales_support":
      return t("apps.category.salesSupport");
    case "crm":
      return t("apps.category.crm");
    case "finance":
      return t("apps.category.finance");
    case "workflow_automation":
      return t("apps.category.workflowAutomation");
    case "design":
      return t("apps.category.design");
    case "ecommerce":
      return t("apps.category.ecommerce");
    case "advertising":
      return t("apps.category.advertising");
    case "scheduling":
      return t("apps.category.scheduling");
    case "entertainment":
      return t("apps.category.entertainment");
    case "hr_recruiting":
      return t("apps.category.hrRecruiting");
    case "education":
      return t("apps.category.education");
    case "other":
      return t("apps.category.other");
    default:
      return fallbackName
        ? formatCategoryName(fallbackName)
        : categoryKey
          ? formatCategoryName(categoryKey.replace(/^name:/, "").replace(/_/g, " "))
          : t("apps.category.other");
  }
}

export function appEntryCategoryLabel(
  entry: AppCatalogEntry | undefined,
  t: Translate,
): string | null {
  if (!entry) return null;
  const known = knownCategory(entry);
  if (known) return appCategoryLabel(known, entry.category ?? "", t);
  if (entry.category?.trim()) return formatCategoryName(entry.category.trim());
  return null;
}

export function appCategoryGroupLabel(
  group: AppCategoryGroup,
  t: Translate,
): string {
  return appCategoryLabel(group.known ?? group.key, group.name, t);
}
