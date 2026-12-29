const { withMainApplication } = require('expo/config-plugins');

/**
 * Prefers IPv4 addresses ahead of IPv6 in React Native's global OkHttpClient.
 * Fixes multi-second/infinite SYN_SENT hangs on Wi-Fi routers with broken IPv6
 * routes (common for Google AI Studio, Wikipedia, and music metadata APIs),
 * while keeping IPv6 fallback for IPv6-only hosts.
 */
module.exports = function withIpv4FirstNetwork(config) {
  return withMainApplication(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (contents.includes('OkHttpClientProvider.setOkHttpClientFactory')) {
      return cfg;
    }
    const imports = [
      'import com.facebook.react.modules.network.OkHttpClientFactory',
      'import com.facebook.react.modules.network.OkHttpClientProvider',
      'import java.net.Inet4Address',
      'import java.net.InetAddress',
      'import java.util.concurrent.TimeUnit',
      'import okhttp3.Dns',
      'import okhttp3.OkHttpClient',
    ].join('\n');
    contents = contents.replace(
      'import expo.modules.ExpoReactHostFactory',
      `import expo.modules.ExpoReactHostFactory\n${imports}`
    );
    const snippet = `    OkHttpClientProvider.setOkHttpClientFactory(
      object : OkHttpClientFactory {
        override fun createNewNetworkModuleClient(): OkHttpClient {
          return OkHttpClientProvider.createClientBuilder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .dns(
              object : Dns {
                override fun lookup(hostname: String): List<InetAddress> {
                  return Dns.SYSTEM.lookup(hostname).sortedBy { addr ->
                    if (addr is Inet4Address) 0 else 1
                  }
                }
              }
            )
            .build()
        }
      }
    )
    loadReactNative(this)`;
    contents = contents.replace('    loadReactNative(this)', snippet);
    cfg.modResults.contents = contents;
    return cfg;
  });
};
