const assert = require("node:assert/strict");
const { test } = require("node:test");
const { serializeSearchStyle, withSearchStyle } = require("./searchStyle.js");

const hashParams = (url) => new URLSearchParams(new URL(url).hash.slice(1));

test("fills in Leaflet's defaults", () => {
  assert.equal(
    serializeSearchStyle({}),
    ["C#3388FFFF", "F#3388FF33", "W3", "Kr", "Jr"].join("\x1e"),
  );
});

test("maps every path option", () => {
  assert.equal(
    serializeSearchStyle({
      color: "purple",
      weight: 8,
      opacity: 0.5,
      fillColor: "#ff0000",
      fillOpacity: 1,
      dashArray: "10, 5",
      lineCap: "butt",
      lineJoin: "miter",
    }),
    ["C#80008080", "F#FF0000FF", "W8", "D10,5", "Kb", "Jm"].join("\x1e"),
  );
});

test("makes a disabled stroke and fill transparent", () => {
  assert.match(serializeSearchStyle({ stroke: false }), /^C#3388FF00/);
  assert.match(serializeSearchStyle({ weight: 0 }), /^C#3388FF00/);
  assert.match(serializeSearchStyle({ fill: false }), /F#3388FF00/);
});

test("takes null for unset, a numeric dash and a weight with a unit", () => {
  assert.equal(
    serializeSearchStyle({ color: null, opacity: null, lineCap: null }),
    serializeSearchStyle({}),
  );

  const style = serializeSearchStyle({ dashArray: 5, weight: "4px" });

  assert.match(style, /\x1eW4\x1eD5\x1e/);
});

test("keeps the selection Freemap zooms to when there is no position", () => {
  const query = new URL(withSearchStyle("https://www.freemap.sk/?osm-way=1"));

  assert.equal(query.hash, "");
  assert.equal(query.searchParams.get("osm-way"), "1");
  assert.ok(query.searchParams.has("search-style"));

  const hash = withSearchStyle(
    "https://www.freemap.sk/#osm-way=1&panel=osm-way/1",
  );

  assert.equal(hashParams(hash).get("panel"), "osm-way/1");
});

test("moves the query string to the hash", () => {
  const url = withSearchStyle(
    "https://www.freemap.sk/?map=13/48.6/20.8&layers=X&osm-relation=1&osm-relation=2",
    { color: "red" },
  );

  assert.equal(new URL(url).search, "");

  const params = hashParams(url);

  assert.equal(params.get("map"), "13/48.6/20.8");
  assert.deepEqual(params.getAll("osm-relation"), ["1", "2"]);
  assert.match(params.get("search-style"), /^C#FF0000FF/);
});

test("keeps the URL's own style unless one is asked for", () => {
  const url = "https://www.freemap.sk/#search-style=C%23ff0000";

  assert.equal(
    hashParams(withSearchStyle(url)).get("search-style"),
    "C#ff0000",
  );

  assert.match(
    hashParams(withSearchStyle(url, {})).get("search-style"),
    /^C#3388FFFF/,
  );
});

test("deselects an element shown anyway", () => {
  const panelOf = (hash) =>
    hashParams(
      withSearchStyle("https://www.freemap.sk/#map=9/48/19&" + hash),
    ).get("panel");

  assert.equal(panelOf("osm-way=1&panel=osm-way/1"), null);
  assert.equal(panelOf("panel=osm-way/1"), "osm-way/1");
});
