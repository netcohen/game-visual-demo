# Player quarters gallery

A static page for reviewing the game's room graphics: the empty player quarters with
the basic furniture. Hover over a piece and the cursor turns into a hand; click it to
open the other styles of that piece and swap them in the room.

Not indexed by search engines (`noindex` + `robots.txt`). Only finished graphics are published here.

## Adding furniture

The furniture comes from the `dev-assets` branch of the game repo
(`DEV/ship/rooms/player-quarters/`). Every folder there with a `layer.png` and a
`shadow.png` (plus an optional additive `light.png`), all on the 1536x864 room canvas,
becomes one style.

```
python3 tools/build_catalog.py <checkout>/DEV/ship/rooms/player-quarters
```

That copies the layers into `assets/`, makes thumbnails and writes `catalog.json`.
Hebrew names for new models or looks go in `tools/names.json`; a new furniture
category (for example `lockers`) needs one line under `categories` there.

Layer order in the page: room, all shadows, all pieces, all lights (canvas `lighter`).

## Local preview

```
python3 -m http.server 8000
```
then open http://localhost:8000.
