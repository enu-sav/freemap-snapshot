const sharp = require("sharp");

const { BadRequest } = require("./freemapUrl.js");

const TILE_SIZE = 256;

const MAX_ZOOM = 19;

const MAX_SIDE = 4096;

const DEFAULT_VIEWPORT = { width: 800, height: 600, deviceScaleFactor: 1 };

/** The pixel at lon/lat in a world of 256 × 2^zoom pixels (Web Mercator). */
function project([lon, lat], zoom) {
  const size = TILE_SIZE * 2 ** zoom;

  // The poles are infinitely far in Web Mercator.
  const sin = Math.sin(
    (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180,
  );

  return [
    ((lon + 180) / 360) * size,
    (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  ];
}

function* positionsOf(geometry) {
  switch (geometry.type) {
    case "Point":
      yield geometry.coordinates;
      break;
    case "LineString":
    case "MultiPoint":
      yield* geometry.coordinates;
      break;
    case "Polygon":
    case "MultiLineString":
      for (const line of geometry.coordinates) yield* line;
      break;
    case "MultiPolygon":
      for (const polygon of geometry.coordinates)
        for (const ring of polygon) yield* ring;
      break;
    case "GeometryCollection":
      for (const member of geometry.geometries) yield* positionsOf(member);
      break;
  }
}

/** As Leaflet's `fitBounds`: the deepest whole zoom showing all of it. */
function fitView(geometries, { width, height }) {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];

  for (const geometry of geometries) {
    for (const [lon, lat] of positionsOf(geometry)) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }

  if (west > east) {
    throw new Error("Nothing to fit the map to");
  }

  let zoom = MAX_ZOOM;

  for (; zoom > 0; zoom--) {
    const [x0, y0] = project([west, north], zoom);
    const [x1, y1] = project([east, south], zoom);

    if (x1 - x0 <= width && y1 - y0 <= height) {
      break;
    }
  }

  const [x0, y0] = project([west, north], zoom);
  const [x1, y1] = project([east, south], zoom);

  return { zoom, center: [(x0 + x1) / 2, (y0 + y1) / 2] };
}

// TODO cairo drops a whole path with a point over ~2^23 px away, so zoomed in
// past 15 on part of a long element its outline is lost: clip it to the image.

/** SVG path data of rings or lines, in pixels from the image's corner. */
function pathData(lines, toPixel, close) {
  return lines
    .map(
      (line) =>
        line
          .map((position, i) => {
            const [x, y] = toPixel(position);

            return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
          })
          .join("") + (close ? "Z" : ""),
    )
    .join("");
}

/** Lines and rings of the geometry, apart: only areas are filled. */
function shapesOf(geometry) {
  switch (geometry.type) {
    case "LineString":
      return { lines: [geometry.coordinates], rings: [] };
    case "MultiLineString":
      return { lines: geometry.coordinates, rings: [] };
    case "Polygon":
      return { lines: [], rings: geometry.coordinates };
    case "MultiPolygon":
      return { lines: [], rings: geometry.coordinates.flat() };
    case "GeometryCollection": {
      const parts = geometry.geometries.map(shapesOf);

      return {
        lines: parts.flatMap((part) => part.lines),
        rings: parts.flatMap((part) => part.rings),
      };
    }
    default:
      return { lines: [], rings: [] };
  }
}

const escapeXml = (text) =>
  String(text).replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Leaflet's path options as SVG attributes, with Leaflet's defaults; `null`
 * counts as unset.
 */
function strokeAttributes(style, filled) {
  const s = Object.fromEntries(
    Object.entries(style ?? {}).filter(([, value]) => value != null),
  );

  const color = s.color ?? "#3388ff";

  const dashArray = String(s.dashArray ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .join(" ");

  const attributes = {
    stroke: s.stroke === false ? "none" : color,
    "stroke-width": Number.parseFloat(s.weight ?? 3) || 0,
    "stroke-opacity": s.opacity ?? 1,
    "stroke-linecap": s.lineCap ?? "round",
    "stroke-linejoin": s.lineJoin ?? "round",
    "stroke-dasharray": dashArray || undefined,
    fill: filled && s.fill !== false ? (s.fillColor ?? color) : "none",
    "fill-opacity": s.fillOpacity ?? 0.2,
    // Leaflet's: a hole of a multipolygon stays a hole.
    "fill-rule": "evenodd",
  };

  return Object.entries(attributes)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `${name}="${escapeXml(value)}"`)
    .join(" ");
}

/** In CSS pixels of `width` × `height`, drawn at `size` pixels. */
function overlaySvg({
  geometries,
  style,
  width,
  height,
  size,
  toPixel,
  attribution,
}) {
  const paths = geometries.map((geometry) => {
    const { lines, rings } = shapesOf(geometry);

    return [
      rings.length > 0 &&
        `<path d="${pathData(rings, toPixel, true)}" ${strokeAttributes(style, true)}/>`,
      lines.length > 0 &&
        `<path d="${pathData(lines, toPixel, false)}" ${strokeAttributes(style, false)}/>`,
    ]
      .filter(Boolean)
      .join("");
  });

  // A rough width: the font's own is not known here.
  const textWidth = attribution ? attribution.length * 6.2 + 8 : 0;

  const credit = attribution
    ? `<rect x="${width - textWidth}" y="${height - 16}" width="${textWidth}" height="16" fill="#fff" fill-opacity="0.7"/>` +
      `<text x="${width - 4}" y="${height - 4}" text-anchor="end" font-family="sans-serif" font-size="11" fill="#333">${escapeXml(attribution)}</text>`
    : "";

  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${width} ${height}">${paths.join("")}${credit}</svg>`,
  );
}

/**
 * The map image: tiles of `tileUrl` under the geometries, at `view` (zoom and
 * centre pixel) or fitted to them.
 */
async function renderMap({
  geometries,
  view,
  viewport,
  style,
  attribution,
  tileUrl,
  getTile,
  imageProperties = { type: "jpeg", quality: 90 },
}) {
  const [width, height, scale] = ["width", "height", "deviceScaleFactor"].map(
    (key) => Number(viewport?.[key] ?? DEFAULT_VIEWPORT[key]),
  );

  // Bounds the tiles one request fetches and the memory its image takes.
  const valid =
    width > 0 &&
    height > 0 &&
    scale >= 0.5 &&
    scale <= 4 &&
    Math.max(width, height) * Math.max(scale, 1) <= MAX_SIDE &&
    (!view ||
      (view.zoom >= 0 &&
        view.zoom <= MAX_ZOOM &&
        Math.abs(view.lat) <= 85.05 &&
        Math.abs(view.lon) <= 540));

  if (!valid) {
    throw new BadRequest(
      `Out of bounds: image up to ${MAX_SIDE} px a side, deviceScaleFactor 0.5–4, zoom 0–${MAX_ZOOM}`,
    );
  }

  const { zoom, center } = view
    ? { zoom: view.zoom, center: project([view.lon, view.lat], view.zoom) }
    : fitView(geometries, { width, height });

  // Leaflet's: the nearest whole zoom, scaled.
  const tileZoom = Math.max(0, Math.min(MAX_ZOOM, Math.round(zoom)));

  const tileScale = 2 ** (zoom - tileZoom);

  const left = center[0] - width / 2;
  const top = center[1] - height / 2;

  const toPixel = (position) => {
    const [x, y] = project(position, zoom);

    return [x - left, y - top];
  };

  const tiles = 2 ** tileZoom;

  const x0 = Math.floor(left / tileScale / TILE_SIZE);
  const y0 = Math.floor(top / tileScale / TILE_SIZE);
  const x1 = Math.floor((left + width) / tileScale / TILE_SIZE);
  const y1 = Math.floor((top + height) / tileScale / TILE_SIZE);

  const jobs = [];

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (y < 0 || y >= tiles) {
        continue;
      }

      const url = tileUrl
        .replace("{z}", tileZoom)
        .replace("{x}", ((x % tiles) + tiles) % tiles)
        .replace("{y}", y);

      jobs.push(
        getTile(url).then(
          (input) => ({
            input,
            left: (x - x0) * TILE_SIZE,
            top: (y - y0) * TILE_SIZE,
          }),
          (err) => {
            // Left blank, as a map shows a tile it can't load.
            console.warn(`Tile ${url}: ${err.message}`);
          },
        ),
      );
    }
  }

  const mosaic = await sharp({
    create: {
      width: (x1 - x0 + 1) * TILE_SIZE,
      height: (y1 - y0 + 1) * TILE_SIZE,
      channels: 3,
      background: "#dddddd",
    },
  })
    .composite((await Promise.all(jobs)).filter(Boolean))
    .png()
    .toBuffer();

  const k = tileScale * scale;

  const box = {
    left: Math.round((left - x0 * TILE_SIZE * tileScale) * scale),
    top: Math.round((top - y0 * TILE_SIZE * tileScale) * scale),
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };

  // Rounded apart, the box may end a pixel past the enlarged mosaic.
  const image = sharp(mosaic)
    .resize({
      width: Math.max(
        Math.round((x1 - x0 + 1) * TILE_SIZE * k),
        box.left + box.width,
      ),
      height: Math.max(
        Math.round((y1 - y0 + 1) * TILE_SIZE * k),
        box.top + box.height,
      ),
      fit: "fill",
    })
    .extract(box)
    .composite([
      {
        input: overlaySvg({
          geometries,
          style,
          width,
          height,
          size: box,
          toPixel,
          attribution,
        }),
      },
    ]);

  // Of Puppeteer's screenshot options, the ones that still mean something.
  const { type = "jpeg", quality } = imageProperties;

  return image
    .toFormat(type, quality === undefined ? {} : { quality })
    .toBuffer();
}

module.exports = { fitView, project, renderMap, strokeAttributes };
