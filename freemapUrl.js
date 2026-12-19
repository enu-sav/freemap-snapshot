const OSM_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

const OSM_ATTRIBUTION = "© prispievatelia OpenStreetMap";

/** A request the server can't answer, its fault not ours. */
class BadRequest extends Error {}

/**
 * What a Freemap map URL shows that this server draws: the view (`map`), the
 * OSM ways and relations (`osm-way`, `osm-relation`, `panel`) and the base
 * map, always OpenStreetMap's own.
 */
function parseFreemapUrl(url) {
  let parsed;

  try {
    parsed = new URL(url);
  } catch {
    throw new BadRequest(`Not a URL: ${url}`);
  }

  // As Freemap reads it: the query string only without a hash.
  const params = new URLSearchParams((parsed.hash || parsed.search).slice(1));

  const [zoom, lat, lon] = (params.get("map") ?? "").split("/").map(Number);

  const view =
    [zoom, lat, lon].every(Number.isFinite) && params.has("map")
      ? { zoom, lat, lon }
      : null;

  const elements = ["way", "relation"].flatMap((type) =>
    params
      .getAll(`osm-${type}`)
      .filter((id) => /^\d+$/.test(id))
      .map((id) => ({ type, id })),
  );

  // A search result picked but not kept on the map, e.g. `osm-relation/123`.
  const [, type, id] =
    /^osm-(way|relation)\/(\d+)(?:\/history)?$/.exec(params.get("panel")) ?? [];

  if (type && !elements.some((e) => e.type === type && e.id === id)) {
    elements.push({ type, id });
  }

  if (!view && elements.length === 0) {
    throw new BadRequest(
      "The URL needs a view (map=zoom/lat/lon) or an OSM way or relation",
    );
  }

  return {
    view,
    elements,
    tileUrl: OSM_TILES,
    attribution: OSM_ATTRIBUTION,
  };
}

module.exports = { BadRequest, parseFreemapUrl };
