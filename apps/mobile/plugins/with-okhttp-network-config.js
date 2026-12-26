// Configure Android OkHttpClientProvider with finite timeouts, HTTP/2 ping
// keep-alive, and connection-failure retry.
//
// React Native's default `OkHttpClientProvider.createClientBuilder()` sets
// `connectTimeout(0)`, `readTimeout(0)`, `writeTimeout(0)` and no
// `pingInterval`. On Android devices behind NAT / Wi-Fi↔cellular handoffs /
// Doze, pooled HTTP/2 or keep-alive sockets silently go half-open and hang
// until the JS AbortController timeout aborts the request (30s) — manifesting
// as intermittent inbox timeout errors.
//
// Setting `pingInterval(20s)`, finite socket timeouts, and
// `retryOnConnectionFailure(true)` detects dead sockets quickly and retries
// transparently on a fresh connection before JS times out.
//
// Injected from app.config.ts plugins[]. CommonJS on purpose: Expo's
// config-plugin resolver requires plugin modules through Node `require`.
const { withMainApplication } = require("@expo/config-plugins");

const MARKER = "Multica: OkHttp resilience";

const IMPORTS = [
  "import com.facebook.react.modules.network.OkHttpClientProvider",
  "import java.util.concurrent.TimeUnit",
];

const FACTORY_SNIPPET = `    // ${MARKER} — finite timeouts + HTTP/2 ping keep-alive prevent dead-socket hangs.
    OkHttpClientProvider.setOkHttpClientFactory {
      OkHttpClientProvider.createClientBuilder(applicationContext)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(25, TimeUnit.SECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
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
