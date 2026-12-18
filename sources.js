const osmtogeojson = require("osmtogeojson");

const { version } = require("./package.json");

// The OSM tile usage policy asks for an identifying User-Agent.
const USER_AGENT = `freemap-snapshot/${version} (+https://github.com/enu-sav/freemap-snapshot)`;

/**
 * Fetched once until its `Cache-Control` max-age runs out, or `maxAge` seconds
 * without one; `maxCached` values kept at most, `connections` fetched at once,
 * each for at most `timeout` seconds.
 */
function cachedFetcher(
  read,
  { maxCached, maxAge: defaultMaxAge, connections, timeout },
) {
  const cache = new Map();

  const inFlight = new Map();

  let active = 0;

  const waiting = [];

  // A slot freed goes straight to the next in line, so none can jump it.
  async function acquire() {
    if (active < connections) {
      active++;
    } else {
      await new Promise((resolve) => waiting.push(resolve));
    }
  }

  function release() {
    const next = waiting.shift();

    if (next) {
      next();
    } else {
      active--;
    }
  }

  return async (url) => {
    const hit = cache.get(url);

    if (hit && hit.expires > Date.now()) {
      return hit.value;
    }

    // Requests for the same URL while it loads share its answer.
    const loading = inFlight.get(url);

    if (loading) {
      return loading;
    }

    const promise = load(url).finally(() => inFlight.delete(url));

    inFlight.set(url, promise);

    return promise;
  };

  async function load(url) {
    await acquire();

    let res;

    let value;

    try {
      res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(timeout * 1000),
      });

      if (!res.ok) {
        throw new Error(`${res.status} ${res.statusText}`);
      }

      value = await read(res, url);
    } finally {
      release();
    }

    const maxAge = Number(
      res.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1] ??
        defaultMaxAge,
    );

    cache.delete(url);

    cache.set(url, { value, expires: Date.now() + maxAge * 1000 });

    // The oldest first: a Map keeps insertion order.
    for (const key of cache.keys()) {
      if (cache.size <= maxCached) {
        break;
      }

      cache.delete(key);
    }

    return value;
  }
}

// About 30 MB of tiles.
const getTile = cachedFetcher(
  async (res) => Buffer.from(await res.arrayBuffer()),
  // A browser's connections per host; the tile usage policy limits them.
  { maxCached: 2000, maxAge: 24 * 3600, connections: 6, timeout: 30 },
);

/**
 * The element's geometry, assembled from the OSM API's data. A relation that
 * makes no area or route of its own is drawn as its members.
 */
const getGeometryAt = cachedFetcher(
  async (res, url) => {
    const [, type, id] = url.match(/\/(way|relation)\/(\d+)\/full/);

    const features = osmtogeojson(await res.json()).features;

    const own = features.find((f) => f.id === `${type}/${id}`);

    // TODO an area whose rings don't close loses its member ways here too:
    // osmtogeojson drops them before it fails; build them from the raw data.
    const geometries = own
      ? [own.geometry]
      : features.map((f) => f.geometry).filter((g) => g && g.type !== "Point");

    if (geometries.length === 0) {
      throw new Error(`No geometry for ${type} ${id}`);
    }

    return { type: "GeometryCollection", geometries };
  },
  // The API sends no max-age; an outline an hour old is fine.
  // TODO bound by size: one country's boundary takes tens of MB.
  // A large boundary takes long to download.
  { maxCached: 200, maxAge: 3600, connections: 2, timeout: 180 },
);

const getOsmGeometry = (type, id) =>
  getGeometryAt(
    `https://api.openstreetmap.org/api/0.6/${type}/${id}/full.json`,
  );

module.exports = { getOsmGeometry, getTile };
