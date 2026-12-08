// The provider sites this navigator may call. Public configuration only.
// Each entry must match agent-manifest.json "allowed_peers" and the provider_desk tools
// in doorstep_navigator.hocon (tests check this).

export const PROVIDERS = Object.freeze([
  Object.freeze({
    key: "eastside_pantry",
    label: "Eastside Community Pantry",
    networkUrl: "http://127.0.0.1:8181/eastside_pantry",
    origin: "http://127.0.0.1:8181",
    page: "http://127.0.0.1:8181/",
    offers: "free weekly groceries, baby supplies and a fresh produce market (demo organisation)",
  }),
]);

/**
 * Find the provider a peer load belongs to.
 *
 * :param base: The peer's site base, such as "http://127.0.0.1:8181".
 * :param network: The peer's network name.
 * :return: The provider, or undefined for a peer this navigator does not know.
 */
export function providerFor(base, network) {
  return PROVIDERS.find((provider) => provider.origin === base && provider.networkUrl.endsWith(`/${network}`));
}

/**
 * Find the provider whose network URL is exactly this one.
 *
 * :param url: A network URL, such as a cycle target from the runtime trace.
 * :return: The provider, or undefined.
 */
export function providerByUrl(url) {
  return PROVIDERS.find((provider) => provider.networkUrl === String(url || ""));
}
