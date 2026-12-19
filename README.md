# Freemap Snapshot

Server drawing images of maps given as Freemap URLs: the OpenStreetMap base map with the outlines of OSM ways and relations, without a browser and without the Freemap site.

## Installation

1. Install NodeJS 22.12 or above
1. In this directory run `npm ci`

The attribution is drawn with a system font; on a server without any, install one, for example `apt install fonts-dejavu-core`.

## Running

In this directory run `PORT=8080 node .`

To run it as a systemd service, which starts at boot and restarts after a crash, create `/etc/systemd/system/freemap-snapshot.service` (the user, the directory and the path to `node`, from `which node`, as on your server):

```ini
[Unit]
Description=Freemap Snapshot
After=network-online.target
Wants=network-online.target

[Service]
User=encysav
WorkingDirectory=/var/www/freemap-snapshot
Environment=PORT=8080
ExecStart=/usr/bin/node .
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Then `systemctl daemon-reload` and `systemctl enable --now freemap-snapshot`; its log is in `journalctl -u freemap-snapshot`.

## HTTP REST API

Request:

- Method: POST
- Path: /
- Content-Type: application/json
- Body: JSON object with properties:
  - `url` - Freemap URL of the map, for example https://www.freemap.sk/#map=13/48.622667/20.884063&layers=O&osm-relation=2384692. Of its parameters, `map` (zoom/lat/lon) sets the view, and `osm-relation`, `osm-way` and an element in `panel` (as `panel=osm-relation/123`) the elements outlined; without `map` the view fits them. The base map is always OpenStreetMap's, whatever `layers` says.
  - `viewport` - optional object with `width` and `height` of the image in pixels, default 800 × 600, and `deviceScaleFactor`, default 1, by which the image is enlarged (2 for a sharp image on a high-density screen)
  - `imageProperties` - optional object with `type` (`jpeg`, `png` or `webp`) and `quality` (1–100) of the image, default `{ type: "jpeg", quality: 90 }`
  - `searchResultStyle` - optional object with the style of the outlines, as Leaflet's [path options](https://leafletjs.com/reference.html#path-option) `stroke`, `color`, `weight`, `opacity`, `fill`, `fillColor`, `fillOpacity`, `dashArray`, `lineCap` and `lineJoin`, with Leaflet's defaults
  - `attribution` - optional text drawn in the bottom right corner, default `© prispievatelia OpenStreetMap`; `""` for none

Response:

- the image, or an error message with status 400 for a bad request and 500 for a failure

## Examples

A municipality at the view of its URL, in the default style:

```sh
curl -X POST http://localhost:8080 -H 'Content-Type: application/json' -o map.jpg -d '{
  "url": "https://www.freemap.sk/#map=12/47.812914/18.094826&layers=O&osm-relation=2218900&embed=search"
}'
```

Dashed and unfilled, at double resolution, as PNG:

```sh
curl -X POST http://localhost:8080 -H 'Content-Type: application/json' -o map.png -d '{
  "url": "https://www.freemap.sk/#map=12/47.812914/18.094826&layers=O&osm-relation=2218900&embed=search",
  "viewport": { "width": 800, "height": 600, "deviceScaleFactor": 2 },
  "imageProperties": { "type": "png" },
  "searchResultStyle": { "color": "purple", "weight": 3, "dashArray": "10,8", "fill": false }
}'
```

Without `map`, fitted to the relation, without the attribution:

```sh
curl -X POST http://localhost:8080 -H 'Content-Type: application/json' -o map.jpg -d '{
  "url": "https://www.freemap.sk/#osm-relation=2203812",
  "searchResultStyle": { "color": "darkgreen", "fillColor": "yellow", "fillOpacity": 0.35 },
  "attribution": ""
}'
```

The tiles come from `tile.openstreetmap.org`, kept in memory for as long as its `Cache-Control` allows, per the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/); the elements come from the OpenStreetMap API, kept for an hour.
