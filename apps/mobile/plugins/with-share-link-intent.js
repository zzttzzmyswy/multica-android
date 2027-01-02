// Multica web deep-link config plugin for Android.
//
// Registers host-scoped `https://<host><pathPrefix>` intent filters for the
// web URLs a user receives outside the app and should be able to complete
// directly inside the Android client:
//   - `/join`            — workspace invite share links
//   - `/lark/bind`       — Feishu / Lark account binding redemption
//   - `/slack/bind`      — Slack account binding redemption
//   - `/dingtalk/bind`   — DingTalk account binding redemption
//   - `/wecom/bind`      — WeCom account binding redemption
//   - `/telegram/bind`   — Telegram account binding redemption
//   - `/oauth/authorize` — Multica MCP OAuth 2.1 consent page
//   - `/cli/authorize`   — Multica CLI remote login authorization page
//
// Hosts come from `EXPO_PUBLIC_WEB_URL` and optional comma-separated
// `EXPO_PUBLIC_DEEPLINK_HOSTS`. With neither set, the plugin leaves the
// manifest untouched rather than claiming hosts it does not own.
//
// `android:autoVerify` stays off until the server serves
// `/.well-known/assetlinks.json`, because an unverified autoVerify filter is
// silently dropped by Android at install time.

const { withAndroidManifest } = require("@expo/config-plugins");

/** The path every Multica deployment serves share links from. */
const JOIN_PATH_PREFIX = "/join";

/** Every HTTPS path prefix handled directly inside the Android app. */
const DEEP_LINK_ROUTES = [
  { pathPrefix: "/join", label: "Multica invite" },
  { pathPrefix: "/lark/bind", label: "Multica Feishu / Lark binding" },
  { pathPrefix: "/slack/bind", label: "Multica Slack binding" },
  { pathPrefix: "/dingtalk/bind", label: "Multica DingTalk binding" },
  { pathPrefix: "/wecom/bind", label: "Multica WeCom binding" },
  { pathPrefix: "/telegram/bind", label: "Multica Telegram binding" },
  { pathPrefix: "/oauth/authorize", label: "Multica MCP authorization" },
  { pathPrefix: "/cli/authorize", label: "Multica CLI login authorization" },
];

const DEEP_LINK_PATH_PREFIXES = DEEP_LINK_ROUTES.map((r) => r.pathPrefix);
const MANAGED_PREFIX_SET = new Set(DEEP_LINK_PATH_PREFIXES);

/** Hosts this build answers HTTPS deep links for. */
function shareLinkHosts(env = process.env) {
  const hosts = [];

  const add = (raw) => {
    const value = (raw ?? "").trim();
    if (!value) return;
    let host = value;
    // Tolerate a full origin ("https://mu.zztweb.top/") as well as a bare host.
    try {
      host = new URL(value.includes("://") ? value : `https://${value}`).hostname;
    } catch {
      return;
    }
    // A hostname only: ports and paths are not valid in android:host, and an
    // empty or malformed value would make Android reject the whole filter.
    if (host && !hosts.includes(host)) hosts.push(host);
  };

  add(env.EXPO_PUBLIC_WEB_URL);
  for (const extra of (env.EXPO_PUBLIC_DEEPLINK_HOSTS ?? "").split(",")) {
    add(extra);
  }

  return hosts;
}

/**
 * Pure manifest transformer — drops any stale HTTPS filter for managed path
 * prefixes (including host-less or previous-host leftovers from earlier
 * prebuilds) and emits the current host-scoped set cleanly.
 */
function applyShareLinkIntentFilters(manifest, hosts) {
  const application = manifest?.manifest?.application?.[0];
  if (!application) return manifest;

  application.activity = application.activity ?? [];
  const main = application.activity.find((activity) =>
    (activity["intent-filter"] ?? []).some((filter) =>
      (filter.action ?? []).some(
        (action) => action.$?.["android:name"] === "android.intent.action.MAIN",
      ),
    ),
  );
  if (!main) return manifest;

  // Self-correcting and idempotent: clear any prior filter for our managed
  // HTTPS path prefixes before writing the current host list.
  main["intent-filter"] = (main["intent-filter"] ?? []).filter(
    (filter) =>
      !(filter.data ?? []).some(
        (data) =>
          data.$?.["android:scheme"] === "https" &&
          MANAGED_PREFIX_SET.has(data.$?.["android:pathPrefix"]),
      ),
  );

  for (const host of hosts) {
    for (const route of DEEP_LINK_ROUTES) {
      main["intent-filter"].push({
        // Deliberately no `android:autoVerify` — see header.
        $: { "android:label": route.label },
        action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
        category: [
          { $: { "android:name": "android.intent.category.DEFAULT" } },
          { $: { "android:name": "android.intent.category.BROWSABLE" } },
        ],
        data: [
          {
            $: {
              "android:scheme": "https",
              "android:host": host,
              "android:pathPrefix": route.pathPrefix,
            },
          },
        ],
      });
    }
  }

  return manifest;
}

function withShareLinkIntentFilters(config) {
  const hosts = shareLinkHosts();
  if (hosts.length === 0) return config;

  return withAndroidManifest(config, (cfg) => {
    cfg.modResults = applyShareLinkIntentFilters(cfg.modResults, hosts);
    return cfg;
  });
}

module.exports = withShareLinkIntentFilters;
module.exports.JOIN_PATH_PREFIX = JOIN_PATH_PREFIX;
module.exports.DEEP_LINK_ROUTES = DEEP_LINK_ROUTES;
module.exports.DEEP_LINK_PATH_PREFIXES = DEEP_LINK_PATH_PREFIXES;
module.exports.shareLinkHosts = shareLinkHosts;
module.exports.applyShareLinkIntentFilters = applyShareLinkIntentFilters;
