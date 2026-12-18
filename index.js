const http = require("http");

const { BadRequest, parseFreemapUrl } = require("./freemapUrl.js");
const { renderMap } = require("./render.js");
const { getOsmGeometry, getTile } = require("./sources.js");

async function createSnapshot({
  url,
  viewport,
  imageProperties,
  searchResultStyle,
  attribution,
}) {
  const map = parseFreemapUrl(url);

  // With a view, a map without an outline (a deleted element, the API down)
  // beats no image.
  const geometries = (
    await Promise.all(
      map.elements.map(({ type, id }) =>
        getOsmGeometry(type, id).catch((err) => {
          if (!map.view) {
            throw err;
          }

          console.warn(`Not outlined, ${type} ${id}: ${err.message}`);
        }),
      ),
    )
  ).filter(Boolean);

  return renderMap({
    geometries,
    view: map.view,
    viewport,
    style: searchResultStyle,
    attribution: attribution === undefined ? map.attribution : attribution,
    tileUrl: map.tileUrl,
    getTile,
    imageProperties,
  });
}

function fail(res, status, err) {
  console.error(err);

  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });

  res.end(String(err.message ?? err));
}

const MAX_BODY = 64 * 1024;

const server = http.createServer((req, res) => {
  const chunks = [];

  let size = 0;

  req.on("data", (chunk) => {
    size += chunk.length;

    if (size > MAX_BODY) {
      fail(res, 413, new Error("Request too large"));

      req.destroy();
    } else {
      chunks.push(chunk);
    }
  });

  req.on("end", () => {
    let data;

    try {
      data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch (err) {
      fail(res, 400, err);

      return;
    }

    createSnapshot(data).then(
      (buffer) => {
        res.writeHead(200, {
          "Content-Type": "image/" + (data.imageProperties?.type ?? "jpeg"),
        });

        res.end(buffer);
      },
      (err) => {
        fail(res, err instanceof BadRequest ? 400 : 500, err);
      },
    );
  });
});

const port = Number(process.env.PORT || 8080);

server.listen(port, () => {
  console.log(`Listening on port ${port}.`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => server.close(() => process.exit()));
}
