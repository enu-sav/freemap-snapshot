const assert = require("node:assert/strict");
const { test } = require("node:test");

const sharp = require("sharp");

const { BadRequest, parseFreemapUrl } = require("./freemapUrl.js");
const {
  fitView,
  project,
  renderMap,
  strokeAttributes,
} = require("./render.js");

test("reads the view and the elements, from the hash or the query", () => {
  const map = parseFreemapUrl(
    "https://www.freemap.sk/#map=13/48.6/20.8&layers=O&osm-relation=1&osm-way=2&osm-node=3&embed=search",
  );

  assert.deepEqual(map.view, { zoom: 13, lat: 48.6, lon: 20.8 });
  assert.deepEqual(map.elements, [
    { type: "way", id: "2" },
    { type: "relation", id: "1" },
  ]);

  assert.deepEqual(
    parseFreemapUrl("https://www.freemap.sk/?osm-relation=5").elements,
    [{ type: "relation", id: "5" }],
  );
});

test("reads the picked element from panel", () => {
  const url = (panel) =>
    parseFreemapUrl(
      `https://www.freemap.sk/#map=13/48.7/17.8&osm-relation=14296&panel=${panel}`,
    ).elements;

  assert.deepEqual(url("osm-relation/1556721"), [
    { type: "relation", id: "14296" },
    { type: "relation", id: "1556721" },
  ]);
  assert.deepEqual(url("osm-relation/14296"), [
    { type: "relation", id: "14296" },
  ]);
  assert.deepEqual(url("osm-node/5"), [{ type: "relation", id: "14296" }]);
});

test("refuses a URL with nothing to show", () => {
  assert.throws(
    () => parseFreemapUrl("https://www.freemap.sk/#layers=O"),
    BadRequest,
  );
  assert.throws(() => parseFreemapUrl("not a url"), BadRequest);
});

test("projects as Web Mercator in 256 px tiles", () => {
  assert.deepEqual(project([0, 0], 0), [128, 128]);
  assert.deepEqual(project([180, 0], 1), [512, 256]);
});

test("fits the geometry at the deepest whole zoom", () => {
  const square = {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 0],
      ],
    ],
  };

  const { zoom } = fitView([square], { width: 800, height: 600 });

  const [x0, y0] = project([0, 1], zoom);
  const [x1, y1] = project([1, 0], zoom);

  assert.ok(x1 - x0 <= 800 && y1 - y0 <= 600);
  assert.ok((x1 - x0) * 2 > 800 || (y1 - y0) * 2 > 600);
});

test("takes Leaflet's defaults, null as unset", () => {
  const attributes = strokeAttributes({ color: null, weight: "4px" }, true);

  assert.match(attributes, /stroke="#3388ff"/);
  assert.match(attributes, /stroke-width="4"/);
  assert.match(attributes, /fill="#3388ff"/);
  assert.match(attributes, /fill-opacity="0.2"/);

  assert.match(strokeAttributes({ fill: false }, true), /fill="none"/);
  assert.match(strokeAttributes({}, false), /fill="none"/);
  assert.match(strokeAttributes({ stroke: false }, true), /stroke="none"/);
  assert.match(
    strokeAttributes({ dashArray: [10, 5] }, false),
    /stroke-dasharray="10 5"/,
  );
});

const render = (view, viewport) =>
  renderMap({
    geometries: [],
    view,
    viewport,
    tileUrl: "t/{z}/{x}/{y}",
    getTile: () => Promise.reject(new Error("offline")),
    imageProperties: { type: "png" },
  });

test("refuses an image or a zoom out of bounds", async () => {
  const view = { zoom: 13, lat: 48, lon: 17 };

  await assert.rejects(
    render(view, { width: 100000, height: 100 }),
    BadRequest,
  );
  await assert.rejects(render({ ...view, zoom: -5 }, {}), BadRequest);
  await assert.rejects(render({ ...view, lon: 1e14 }, {}), BadRequest);
  await assert.rejects(
    render(view, { width: 400000, height: 400000, deviceScaleFactor: 0.01 }),
    BadRequest,
  );
});

test("takes numbers written as strings", async () => {
  const image = await render(
    { zoom: 13, lat: 48, lon: 17 },
    { width: "300", height: "200" },
  );

  const { width, height } = await sharp(image).metadata();

  assert.deepEqual([width, height], [300, 200]);
});

test("fits any fractional size and scale", async () => {
  const sizes = [
    [801, 601, 1.5],
    [334, 333, 1.3],
  ];

  for (const [w, h, deviceScaleFactor] of sizes) {
    for (const zoom of [12.3, 12.5, 12.77]) {
      for (const lon of [17.0001, 17.1234567, 17.5]) {
        const image = await render(
          { zoom, lat: 48.1234, lon },
          { width: w, height: h, deviceScaleFactor },
        );

        const { width, height } = await sharp(image).metadata();

        assert.deepEqual(
          [width, height],
          [
            Math.round(w * deviceScaleFactor),
            Math.round(h * deviceScaleFactor),
          ],
        );
      }
    }
  }
});

test("draws an image of the viewport's size, scaled", async () => {
  const tile = await sharp({
    create: { width: 256, height: 256, channels: 3, background: "#fff" },
  })
    .png()
    .toBuffer();

  const urls = [];

  const image = await renderMap({
    geometries: [
      {
        type: "LineString",
        coordinates: [
          [17, 48],
          [18, 49],
        ],
      },
    ],
    view: { zoom: 9.5, lat: 48.5, lon: 17.5 },
    viewport: { width: 300, height: 200, deviceScaleFactor: 2 },
    attribution: "© test",
    tileUrl: "t/{z}/{x}/{y}",
    getTile: async (url) => {
      urls.push(url);

      return tile;
    },
    imageProperties: { type: "png" },
  });

  const { width, height, format } = await sharp(image).metadata();

  assert.deepEqual([width, height, format], [600, 400, "png"]);
  assert.ok(urls.length > 0 && urls.every((url) => url.startsWith("t/10/")));
});
