// Configure Android OkHttpClientProvider with CGNAT-safe connection pool
// eviction, finite timeouts, HTTP/2 ping keep-alive, and connection-failure
// retry.
//
// React Native's default `OkHttpClientProvider.createClientBuilder()` sets
// `connectTimeout(0)`, `readTimeout(0)`, `writeTimeout(0)`, no `pingInterval`,
// and OkHttp's default 5-minute idle ConnectionPool. On 4G cellular networks
// (especially carrier CGNAT that silently drops idle NAT mappings after
// 60-120s), reusing a 2-minute-old pooled socket black-holes HTTP/2 frames
// with no TCP RST until the JS AbortController times out at 30s.
//
// Setting a 45s idle ConnectionPool ceiling + 15s HTTP/2 ping + finite
// 10s/20s socket timeouts ensures dead sockets are evicted or detected fast
// and retried transparently on a fresh connection before JS times out.
//
// Injected from app.config.ts plugins[]. CommonJS on purpose: Expo's
// config-plugin resolver requires plugin modules through Node `require`.
const { withMainApplication } = require("@expo/config-plugins");

const MARKER = "Multica: OkHttp resilience";

const IMPORTS = [
  "import com.facebook.react.modules.network.OkHttpClientProvider",
  "import okhttp3.ConnectionPool",
  "import java.util.concurrent.TimeUnit",
];

const FACTORY_SNIPPET = `    // ${MARKER} — CGNAT-safe pool eviction + finite timeouts + HTTP/2 ping prevent 4G dead-socket hangs.
    OkHttpClientProvider.setOkHttpClientFactory {
      OkHttpClientProvider.createClientBuilder(applicationContext)
        .connectionPool(ConnectionPool(5, 45, TimeUnit.SECONDS))
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .pingInterval(15, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()
    }
`;

/**
 * Idempotently splice the OkHttp factory setup into `MainApplication.kt`.
 * Exported pure so unit tests can pin both initial injection and idempotency.
 */
function spliceOkHttpConfig(contents) {
  if (contents.includes(MARKER)) return contents;

  let next = contents;
  for (const imp of IMPORTS) {
    if (!next.includes(imp)) {
      next = next.replace(
        /(package [^\n]+\n)/,
        `$1\n${imp}`,
      );
    }
  }

  const anchor = "loadReactNative(this)";
  const idx = next.indexOf(anchor);
  if (idx === -1) {
    throw new Error(
      `with-okhttp-network-config: could not find "${anchor}" in MainApplication`,
    );
  }
  const lineStart = next.lastIndexOf("\n", idx) + 1;
  return next.slice(0, lineStart) + FACTORY_SNIPPET + next.slice(lineStart);
}

module.exports = function withOkHttpNetworkConfig(config) {
  return withMainApplication(config, (cfg) => {
    cfg.modResults.contents = spliceOkHttpConfig(cfg.modResults.contents);
    return cfg;
  });
};

module.exports.MARKER = MARKER;
module.exports.spliceOkHttpConfig = spliceOkHttpConfig;
