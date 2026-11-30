// Multica share-link deep-link config plugin for Android.
//
// WHY THIS EXISTS
// ---------------
// `expo.scheme` ("multica") gives the app `multica://` links for free, but the
// link a workspace admin actually sends is the WEB url — `https://<host>/join?code=...`
// — because that is what the web members page's copy button puts on the
// clipboard (and what works for a recipient who has no app installed yet).
//
// Without an `https` intent filter Android hands that URL to the browser and
// the app is never consulted, so a recipient who DOES have the app installed
// still gets the web page — and, worse, a signed-out browser tab.
//
// WHY THE HOST IS DECLARED, NOT WILDCARDED
// ----------------------------------------
// The first attempt at this emitted a host-less `<data android:scheme="https"
// android:pathPrefix="/join"/>` so it would work against any deployment. That
// is registered by Android (`dumpsys package` shows it) but LOSES intent
// resolution to Chrome, whose filter also matches and is more specific: a
// real VIEW intent for `https://<host>/join?code=...` opened
// `com.android.chrome/FirstRunActivity`, not the app. A wildcard filter is
// therefore not a working fallback — the host has to be named.
//
// Which host, then? The app's server is a RUNTIME setting (the login screen's
// Server item, `data/server-config.ts`), but an intent filter is compiled into
// the manifest and cannot follow it. So the filter names the deployment this
// build targets, taken from the build environment:
//
//   EXPO_PUBLIC_WEB_URL      — the web origin the share links are minted from
//                              (e.g. https://mu.zztweb.top). This is the value
//                              the copy button's URL actually starts with.
//   EXPO_PUBLIC_DEEPLINK_HOSTS — optional, comma-separated extra hosts, for a
//                              build that must answer links from more than one
//                              origin. Hosts only, no scheme.
//
// With neither set the plugin emits nothing and leaves the manifest alone, so
// a build with no web origin configured simply keeps today's behaviour
// (browser only) rather than claiming a host it does not own.
//
// `multica://join/<code>` remains available and is host-independent by
// construction — that is the path for a link to a deployment this build did not
// name.
//
// WHY `autoVerify` IS OFF
// -----------------------
// Digital Asset Links verification needs `/.well-known/assetlinks.json` on the
// host. Measured on this deployment (mu.zztweb.top, v0.13.0-myswy.1) that file
// answers 404, and an `autoVerify` filter that fails verification is DROPPED BY
// ANDROID at install time — silently reverting to "the app never opens the
// link". Without it the app appears in the "open with" chooser: one extra tap,
// and it works. Once the server serves assetlinks.json, flipping this flag is
// the whole change.

const { withAndroidManifest } = require("@expo/config-plugins");

/** The path every Multica deployment serves share links from. */
const JOIN_PATH_PREFIX = "/join";

/** Hosts this build answers `https://<host>/join` for. */
function shareLinkHosts() {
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

  add(process.env.EXPO_PUBLIC_WEB_URL);
  for (const extra of (process.env.EXPO_PUBLIC_DEEPLINK_HOSTS ?? "").split(",")) {
    add(extra);
  }

  return hosts;
}

function withShareLinkIntentFilters(config) {
  const hosts = shareLinkHosts();
  if (hosts.length === 0) return config;

  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;
    const application = manifest.manifest.application?.[0];
    if (!application) return cfg;

    application.activity = application.activity ?? [];
    const main = application.activity.find((activity) =>
      (activity["intent-filter"] ?? []).some((filter) =>
        (filter.action ?? []).some(
          (action) => action.$?.["android:name"] === "android.intent.action.MAIN",
        ),
      ),
    );
    if (!main) return cfg;

    // Self-correcting, not merely idempotent: drop any /join filter an earlier
    // prebuild left behind (including the host-less variant this plugin used to
    // emit) before adding the current set. `android/` is gitignored and prebuild
    // patches an existing manifest in place, so a stale entry would otherwise
    // survive every future build.
    main["intent-filter"] = (main["intent-filter"] ?? []).filter(
      (filter) =>
        !(filter.data ?? []).some(
          (data) =>
            data.$?.["android:scheme"] === "https" &&
            data.$?.["android:pathPrefix"] === JOIN_PATH_PREFIX,
        ),
    );

    for (const host of hosts) {
      main["intent-filter"].push({
        // Deliberately no `android:autoVerify` — see the header.
        $: { "android:label": "Multica invite" },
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
              // Scoped to the invite path so the app is not offered as a handler
              // for every page of the web app — a filter claiming the whole host
              // would steal issue/project links from the browser, where they
              // read better.
              "android:pathPrefix": JOIN_PATH_PREFIX,
            },
          },
        ],
      });
    }

    return cfg;
  });
}

module.exports = withShareLinkIntentFilters;
module.exports.shareLinkHosts = shareLinkHosts;
