import { describe, expect, it } from "vitest";

// CommonJS config plugin loaded via require semantics.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require("../plugins/with-android-notifications.js") as {
  PACKAGE_MARKER: string;
  REQUIRED_PERMISSIONS: string[];
  applyManifestChanges: (manifest: {
    manifest: {
      "uses-permission"?: Array<{ $: { "android:name": string } }>;
      application?: Array<{
        service?: Array<{ $: Record<string, string> }>;
      }>;
    };
  }) => {
    manifest: {
      "uses-permission": Array<{ $: { "android:name": string } }>;
      application: Array<{
        service: Array<{ $: Record<string, string> }>;
      }>;
    };
  };
  spliceMainApplication: (contents: string, androidPackage: string) => string;
  buildKotlinFiles: (androidPackage: string) => Record<string, string>;
};

describe("with-android-notifications config plugin", () => {
  it("injects required Android permissions and services idempotently", () => {
    const manifest = {
      manifest: {
        "uses-permission": [{ $: { "android:name": "android.permission.INTERNET" } }],
        application: [{ service: [] }],
      },
    };

    const once = plugin.applyManifestChanges(manifest);
    const permNames = once.manifest["uses-permission"].map(
      (p) => p.$["android:name"],
    );
    for (const req of plugin.REQUIRED_PERMISSIONS) {
      expect(permNames).toContain(req);
    }

    const services = once.manifest.application[0]!.service;
    const fgs = services.find(
      (s) => s.$["android:name"] === ".notifications.MulticaRealtimePushService",
    );
    expect(fgs?.$["android:foregroundServiceType"]).toBe("remoteMessaging");
    expect(fgs?.$["android:exported"]).toBe("false");

    const job = services.find(
      (s) => s.$["android:name"] === ".notifications.MulticaNotificationJobService",
    );
    expect(job?.$["android:permission"]).toBe(
      "android.permission.BIND_JOB_SERVICE",
    );

    // Second run must be a strict no-op (no duplicate entries).
    const twice = plugin.applyManifestChanges(once);
    expect(twice.manifest["uses-permission"].length).toBe(
      once.manifest["uses-permission"].length,
    );
    expect(twice.manifest.application[0]!.service.length).toBe(
      once.manifest.application[0]!.service.length,
    );
  });

  it("splices MulticaNotificationPackage into MainApplication.kt idempotently", () => {
    const sample = `package ai.multica.mobile.dev

import android.app.Application
import com.facebook.react.PackageList

class MainApplication : Application() {
  override val reactHost by lazy {
    ExpoReactHostFactory.getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages
        }
    )
  }
}
`;
    const once = plugin.spliceMainApplication(sample, "ai.multica.mobile.dev");
    expect(once).toContain(
      "import ai.multica.mobile.dev.notifications.MulticaNotificationPackage",
    );
    expect(once).toContain("add(MulticaNotificationPackage())");
    expect(once).toContain(plugin.PACKAGE_MARKER);

    const twice = plugin.spliceMainApplication(once, "ai.multica.mobile.dev");
    expect(twice).toBe(once);
  });

  it("generates all 6 native Kotlin notification modules targeting the configured package", () => {
    const files = plugin.buildKotlinFiles("ai.multica.mobile.dev");
    expect(Object.keys(files).sort()).toEqual([
      "MulticaNotificationDispatcher.kt",
      "MulticaNotificationJobService.kt",
      "MulticaNotificationPackage.kt",
      "MulticaNotificationStore.kt",
      "MulticaNotificationsModule.kt",
      "MulticaRealtimePushService.kt",
    ]);

    for (const [name, src] of Object.entries(files)) {
      expect(src, name).toContain("package ai.multica.mobile.dev.notifications");
      expect(src, name).not.toContain("undefined");
    }
    expect(files["MulticaNotificationDispatcher.kt"]).toContain(
      "import ai.multica.mobile.dev.R",
    );
    expect(files["MulticaRealtimePushService.kt"]).toContain(
      "FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING",
    );
    expect(files["MulticaRealtimePushService.kt"]).toContain("chat:reply_notification");
    expect(files["MulticaRealtimePushService.kt"]).toContain("inbox:new");
  });
});
