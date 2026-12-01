export const COMPOSIO_MCP_APPS_FLAG = "composio_mcp_apps";
export const PLUGINS_V1_FLAG = "plugins_v1";
export const BILLING_WORKSPACE_SUBSCRIPTIONS_FLAG =
  "billing_workspace_subscriptions";
export const PRIVATE_PLUGINS_V1_FLAG = "private_plugins_v1";
/** Gates the dashboard's 365-day history window. Off by default: a year of
 *  rows is a much heavier query, so a deployment opts in. Live self-hosted
 *  v0.13.0-myswy.1 reports it as true. */
export const DASHBOARD_HISTORY_365D_FLAG = "dashboard_history_365d";
