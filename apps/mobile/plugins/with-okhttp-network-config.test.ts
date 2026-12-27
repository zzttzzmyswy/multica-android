import { describe, expect, it } from "vitest";
import plugin from "./with-okhttp-network-config.js";

const SAMPLE_MAIN_APPLICATION = `package ai.multica.mobile.dev

import android.app.Application
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative

class MainApplication : Application() {
  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
`;

describe("with-okhttp-network-config plugin", () => {
  it("injects OkHttpClientProvider factory with CGNAT-safe pool, finite timeouts, and HTTP/2 ping before loadReactNative", () => {
    const out = plugin.spliceOkHttpConfig(SAMPLE_MAIN_APPLICATION);
    expect(out).toContain("import com.facebook.react.modules.network.OkHttpClientProvider");
    expect(out).toContain("import okhttp3.ConnectionPool");
    expect(out).toContain("import java.util.concurrent.TimeUnit");
    expect(out).toContain("OkHttpClientProvider.setOkHttpClientFactory");
    expect(out).toContain(".connectionPool(ConnectionPool(5, 45, TimeUnit.SECONDS))");
    expect(out).toContain(".connectTimeout(10, TimeUnit.SECONDS)");
    expect(out).toContain(".readTimeout(20, TimeUnit.SECONDS)");
    expect(out).toContain(".writeTimeout(20, TimeUnit.SECONDS)");
    expect(out).toContain(".pingInterval(15, TimeUnit.SECONDS)");
    expect(out).toContain(".retryOnConnectionFailure(true)");
    expect(out.indexOf("setOkHttpClientFactory")).toBeLessThan(
      out.indexOf("loadReactNative(this)"),
    );
  });

  it("is idempotent across repeated prebuild runs", () => {
    const once = plugin.spliceOkHttpConfig(SAMPLE_MAIN_APPLICATION);
    const twice = plugin.spliceOkHttpConfig(once);
    expect(twice).toBe(once);
  });

  it("throws when loadReactNative anchor is absent", () => {
    expect(() =>
      plugin.spliceOkHttpConfig("package ai.multica.mobile.dev\nclass MainApplication"),
    ).toThrow(/loadReactNative/);
  });
});
