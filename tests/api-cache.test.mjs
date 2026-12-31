import test from "node:test";
import assert from "node:assert/strict";
import { fetchJsonWithCache } from "../api-cache.mjs";

test("uses a fresh cached response without contacting PokéAPI", async () => {
  let fetchCount = 0;
  const cached = { data: { results: ["cached"] }, cachedAt: 9_950 };
  const result = await fetchJsonWithCache("/pokemon", cached, {
    now: 10_000,
    ttl: 100,
    fetchImpl: async () => { fetchCount += 1; throw new Error("unexpected request"); },
  });

  assert.deepEqual(result, { data: cached.data, source: "cache" });
  assert.equal(fetchCount, 0);
});

test("falls back to expired cached data when PokéAPI is unavailable", async () => {
  const cached = { data: { name: "pikachu" }, cachedAt: 1 };
  const result = await fetchJsonWithCache("/pokemon/25", cached, {
    now: 10_000,
    ttl: 100,
    fetchImpl: async () => { throw new Error("offline"); },
  });

  assert.equal(result.data, cached.data);
  assert.equal(result.source, "stale-cache");
  assert.match(result.error.message, /offline/);
});

test("uses stale cached data for HTTP errors but preserves errors without cache", async () => {
  const cached = { data: { name: "pikachu" }, cachedAt: 1 };
  const unavailableFetch = async () => ({ ok: false, status: 503 });
  const result = await fetchJsonWithCache("/pokemon/25", cached, {
    now: 10_000,
    ttl: 100,
    fetchImpl: unavailableFetch,
  });
  assert.equal(result.source, "stale-cache");
  assert.match(result.error.message, /503/);

  await assert.rejects(
    fetchJsonWithCache("/pokemon/25", null, { fetchImpl: unavailableFetch, ttl: 100 }),
    /503/,
  );
});

test("uses fresh network data and reports it for persistence", async () => {
  const result = await fetchJsonWithCache("/pokemon/25", null, {
    ttl: 100,
    fetchImpl: async () => ({ ok: true, json: async () => ({ name: "pikachu" }) }),
  });
  assert.deepEqual(result, { data: { name: "pikachu" }, source: "network" });
});
