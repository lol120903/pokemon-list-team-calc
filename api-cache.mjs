export async function fetchJsonWithCache(url, cached, {
  fetchImpl = globalThis.fetch,
  now = Date.now(),
  ttl,
} = {}) {
  const hasCachedData = cached && Object.hasOwn(cached, "data");
  if (hasCachedData && Number.isFinite(cached.cachedAt) && now - cached.cachedAt < ttl) {
    return { data: cached.data, source: "cache" };
  }

  try {
    const response = await fetchImpl(url);
    if (!response.ok) throw new Error(`PokéAPI request failed (${response.status}): ${url}`);
    return { data: await response.json(), source: "network" };
  } catch (error) {
    if (hasCachedData) return { data: cached.data, source: "stale-cache", error };
    throw error;
  }
}
