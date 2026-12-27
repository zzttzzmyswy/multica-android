export const COMPOSIO_MCP_APPS_FLAG = "composio_mcp_apps";
export const PLUGINS_V1_FLAG = "plugins_v1";
export const BILLING_WORKSPACE_SUBSCRIPTIONS_FLAG =
  "billing_workspace_subscriptions";
export const PRIVATE_PLUGINS_V1_FLAG = "private_plugins_v1";
/** Gates the dashboard's 365-day history window. Off by default: a year of
 *  rows is a much heavier query, so a deployment opts in. Live self-hosted
 *  v0.13.0-myswy.1 reports it as true. */
export const DASHBOARD_HISTORY_365D_FLAG = "dashboard_history_365d";

/** Whether this deployment offers adding guests (MUL-9420).
 *
 *  Not a flag of its own on the server: `guestsReleased`
 *  (`server/internal/handler/guest.go:47`) derives it from the deployment mode
 *  and publishes it under this key in `/api/config`'s `feature_flags`. Live
 *  self-hosted `v0.13.0-myswy.1` reports it as `true`.
 *
 *  Sending the config value verbatim is the point: the server is the one that
 *  knows whether guests exist here, so the clients must not assume. */
export const WORKSPACE_GUESTS_FLAG = "workspace_guests";

/** Multica 1.0 (MUL-11612): workspace-scoped rollout flag shared across 1.0
 *  capabilities (Project Chat workbench, proactive check-ins, etc.), evaluated
 *  on the server and returned on `Workspace.feature_flags`. */
export const MULTICA_V1_FLAG = "multica_v1";
