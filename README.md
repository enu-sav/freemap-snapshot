# Freemap Snapshot

Server for creating map snapshots

## Installation

1. Install NodeJS 22.12 or above
1. In this directory run `npm ci`
1. As the user that runs the server, install the browser into `~/.cache/puppeteer`: `npx puppeteer browsers install chrome`
1. As root, install the browser's system libraries (Debian/Ubuntu): `npx puppeteer browsers install chrome --install-deps`

## Running

1. In this directory run `PORT=8080 node .`

## HTTP REST API

Request:

- Method: POST
- Path: /
- Content-Type: application/json
- Body: JSON object with properties:
  - `url` - URL of the page to snapshot, for example https://www.freemap.sk/?map=13/48.622667/20.884063&layers=X&osm-relation=2384692; without `map` Freemap zooms to the first OSM element, and highlights it
  - `viewport` - object with [viewport properties](https://pptr.dev/api/puppeteer.viewport)
  - `imageProperties` - optional object with [screenshot properties](https://pptr.dev/api/puppeteer.screenshotoptions), default `{ type: "jpeg", quality: 90 }`
  - `searchResultStyle` - optional object with the style of the shown OSM elements, as Leaflet's [path options](https://leafletjs.com/reference.html#path-option) `stroke`, `color`, `weight`, `opacity`, `fill`, `fillColor`, `fillOpacity`, `dashArray`, `lineCap` and `lineJoin`; colors are names, hex, `rgb()` or `hsl()`; it takes precedence over `search-style` in the `url`

Response:

- image
