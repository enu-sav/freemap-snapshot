const http = require("http");

const puppeteer = require("puppeteer");

const { withSearchStyle } = require("./searchStyle.js");

// Puppeteer's own signal handlers close the browser but keep Node running.
puppeteer
  .launch({ handleSIGINT: false, handleSIGTERM: false })
  .then((browser) => {
    for (const signal of ["SIGINT", "SIGTERM"]) {
      process.once(signal, () => browser.close().finally(() => process.exit()));
    }

    const requestListener = function (req, res) {
      const chunks = [];

      req.on("data", (chunk) => {
        chunks.push(chunk);
      });

      req.on("end", () => {
        try {
          const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));

          createScreenshot(browser, data)
            .then((buffer) => {
              res.writeHead(200, {
                "Content-Type":
                  "image/" + (data.imageProperties?.type ?? "jpeg"),
              });

              res.end(buffer);
            })
            .catch((err) => {
              console.error(err);

              res.writeHead(500);

              res.end(err.toString());
            });
        } catch (err) {
          console.error(err);

          res.writeHead(500);

          res.end(err.toString());
        }
      });
    };

    const server = http.createServer(requestListener);

    const port = Number(process.env.PORT || 8080);

    server.listen(port, () => {
      console.log(`Listening on port ${port}.`);
    });
  });

// What stays on the page: the map (either map library's) and the image of
// MapTiler's required logo.
const KEPT =
  '.maplibregl-map, .leaflet-container, a[href="https://www.maptiler.com"] > img';

// `display`, not `visibility`: Freemap fits the map beside its open panels.
const HIDE_UI_CSS = `
  body *:not(:is(${KEPT}), :is(${KEPT}) *, :has(${KEPT})) {
    display: none !important;
  }
`;

const MAP_IDLE_TIMEOUT = 30_000;

/**
 *
 * @param {puppeteer.Browser} browser
 * @param {*} options
 * @returns
 */
async function createScreenshot(
  browser,
  {
    viewport = {},
    url,
    imageProperties = { type: "jpeg", quality: 90 },
    searchResultStyle,
  },
) {
  const pageUrl = withSearchStyle(url, searchResultStyle);

  // A context of its own: tabs of a shared window stop drawing once another
  // opens, and share the settings Freemap remembers.
  const context = await browser.createBrowserContext();

  try {
    const page = await context.newPage();

    await page.setViewport(viewport);

    // From the start, so that no layout ever counts with the UI.
    await page.evaluateOnNewDocument((css) => {
      const sheet = new CSSStyleSheet();

      sheet.replaceSync(css);

      document.adoptedStyleSheets.push(sheet);
    }, HIDE_UI_CSS);

    await page.goto(pageUrl, { waitUntil: "networkidle2" });

    // MapLibre may still be drawing once the network is quiet.
    await page
      .waitForFunction(
        () => {
          const map = document.querySelector(".maplibregl-map");

          return !map || map.hasAttribute("data-idle");
        },
        { timeout: MAP_IDLE_TIMEOUT },
      )
      .catch((err) => {
        if (!(err instanceof puppeteer.TimeoutError)) {
          throw err;
        }

        console.warn("Map not idle, taking the snapshot anyway:", pageUrl);
      });

    return await page.screenshot(imageProperties);
  } finally {
    await context.close();
  }
}
