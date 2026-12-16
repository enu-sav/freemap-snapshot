const { default: Color } = require("color");

/** Any CSS color at `opacity`, as RGBA hex. */
function hexColor(color, opacity) {
  const c = Color(color);

  return c.alpha(c.alpha() * Math.max(0, Math.min(1, opacity))).hexa();
}

/**
 * Leaflet-style path options as the value of Freemap's `search-style` URL
 * parameter (its `doc/url-params.md`, Style codec).
 */
function serializeSearchStyle(pathOptions) {
  const {
    stroke = true,
    color = "#3388ff",
    weight = 3,
    opacity = 1,
    fill = true,
    fillColor = color,
    fillOpacity = 0.2,
    dashArray = "",
    lineCap = "round",
    lineJoin = "round",
  } = Object.fromEntries(
    Object.entries(pathOptions).filter(([, value]) => value !== null),
  );

  // "3px" is a valid weight too.
  const width = Number.parseFloat(weight);

  const dashes = String(dashArray)
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
    .filter(Number.isFinite);

  return [
    // Freemap ignores a zero width, so no line is a transparent one.
    // TODO it makes the marker of an OSM node transparent too.
    "C" + hexColor(color, stroke && width > 0 ? opacity : 0),
    "F" + hexColor(fillColor, fill ? fillOpacity : 0),
    width > 0 && "W" + width,
    dashes.length > 0 && "D" + dashes.join(","),
    "K" + lineCap[0],
    "J" + lineJoin[0],
  ]
    .filter(Boolean)
    .join("\x1e");
}

/**
 * The page URL carrying the result style. With a position, nothing is left
 * selected, as Freemap highlights the selected element: not the first `osm-*`
 * element of a query string, hence the hash, nor the `panel` one. Without one
 * the selection stays, as it is what Freemap zooms to.
 */
function withSearchStyle(url, searchResultStyle) {
  const result = new URL(url);

  // As Freemap reads them: the query string only without a hash.
  const params = new URLSearchParams((result.hash || result.search).slice(1));

  if (searchResultStyle || !params.has("search-style")) {
    params.set("search-style", serializeSearchStyle(searchResultStyle ?? {}));
  }

  if (!params.has("map") && !params.has("geo")) {
    result[result.hash ? "hash" : "search"] = params.toString();

    return result.href;
  }

  // One only `panel` names is shown by it.
  const [, type, id] =
    params.get("panel")?.match(/^osm-(node|way|relation)\/(\d+)/) ?? [];

  if (type && params.getAll(`osm-${type}`).includes(id)) {
    params.delete("panel");
  }

  result.search = "";

  result.hash = params.toString();

  return result.href;
}

module.exports = { serializeSearchStyle, withSearchStyle };
