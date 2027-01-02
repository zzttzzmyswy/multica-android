import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const plugin = require("./with-share-link-intent.js") as {
  DEEP_LINK_PATH_PREFIXES: string[];
  shareLinkHosts: (env?: Record<string, string | undefined>) => string[];
  applyShareLinkIntentFilters: (manifest: unknown, hosts: string[]) => unknown;
};

type ManifestIntentFilter = {
  $?: Record<string, string>;
  action?: { $?: Record<string, string> }[];
  category?: { $?: Record<string, string> }[];
  data?: { $?: Record<string, string> }[];
};

type MockManifest = {
  manifest: {
    application: [
      {
        activity: [
          {
            "intent-filter": ManifestIntentFilter[];
          },
        ];
      },
    ];
  };
};

function makeManifest(extraFilters: ManifestIntentFilter[] = []): MockManifest {
  return {
    manifest: {
      application: [
        {
          activity: [
            {
              "intent-filter": [
                {
                  action: [{ $: { "android:name": "android.intent.action.MAIN" } }],
                  category: [
                    { $: { "android:name": "android.intent.category.LAUNCHER" } },
                  ],
                },
                ...extraFilters,
              ],
            },
          ],
        },
      ],
    },
  };
}

describe("with-share-link-intent plugin", () => {
  it("declares all 8 HTTPS deep-link prefixes", () => {
    expect(plugin.DEEP_LINK_PATH_PREFIXES).toEqual([
      "/join",
      "/lark/bind",
      "/slack/bind",
      "/dingtalk/bind",
      "/wecom/bind",
      "/telegram/bind",
      "/oauth/authorize",
      "/cli/authorize",
    ]);
  });

  it("extracts deduplicated hostnames from EXPO_PUBLIC_WEB_URL and EXPO_PUBLIC_DEEPLINK_HOSTS", () => {
    expect(
      plugin.shareLinkHosts({
        EXPO_PUBLIC_WEB_URL: "https://mu.zztweb.top/",
        EXPO_PUBLIC_DEEPLINK_HOSTS: "alt.example.com, https://mu.zztweb.top/path",
      }),
    ).toEqual(["mu.zztweb.top", "alt.example.com"]);
    expect(plugin.shareLinkHosts({})).toEqual([]);
  });

  it("self-corrects stale filters and stays idempotent across repeated runs", () => {
    const staleHostless: ManifestIntentFilter = {
      action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
      data: [{ $: { "android:scheme": "https", "android:pathPrefix": "/join" } }],
    };
    const staleOldHost: ManifestIntentFilter = {
      action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
      data: [
        {
          $: {
            "android:scheme": "https",
            "android:host": "old.example.com",
            "android:pathPrefix": "/lark/bind",
          },
        },
      ],
    };
    const unrelatedScheme: ManifestIntentFilter = {
      action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
      data: [{ $: { "android:scheme": "multica" } }],
    };

    const manifest = makeManifest([staleHostless, staleOldHost, unrelatedScheme]);
    plugin.applyShareLinkIntentFilters(manifest, ["mu.zztweb.top"]);
    plugin.applyShareLinkIntentFilters(manifest, ["mu.zztweb.top"]);

    const filters = manifest.manifest.application[0].activity[0]["intent-filter"];
    // MAIN + multica:// + 8 managed HTTPS routes = 10
    expect(filters).toHaveLength(10);

    const httpsData = filters
      .flatMap((f) => f.data ?? [])
      .filter((d) => d.$?.["android:scheme"] === "https");

    expect(httpsData.map((d) => d.$?.["android:pathPrefix"])).toEqual(
      plugin.DEEP_LINK_PATH_PREFIXES,
    );
    expect(httpsData.every((d) => d.$?.["android:host"] === "mu.zztweb.top")).toBe(
      true,
    );
    // Custom scheme filter stays untouched
    expect(
      filters.some((f) =>
        (f.data ?? []).some((d) => d.$?.["android:scheme"] === "multica"),
      ),
    ).toBe(true);
  });
});
