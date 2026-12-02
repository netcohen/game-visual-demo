#!/usr/bin/env python3
"""Build the gallery from a dev-assets checkout.

Usage:  python3 tools/build_catalog.py <path to DEV/ship/rooms/player-quarters>

Copies only finished furniture (folders that hold a layer + shadow) into assets/,
makes a thumbnail per style, and writes catalog.json, which the page reads.
Re-run it whenever new furniture lands on dev-assets; nothing else needs editing
unless a new model or look needs a Hebrew name (tools/names.json).
"""
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
THUMB_W, THUMB_H = 240, 150
SKIP_DIRS = {"_work", "blender", "source", "references", "prints", "screens", "_provenance-archive"}


def find(d: Path, *names):
    for n in names:
        if (d / n).is_file():
            return d / n
    return None


def parse(cat: str, rel: Path):
    """beds/basic -> (basic, basic, None); beds/tier3/float-pod-G -> (tier3, float-pod, G)"""
    parts = rel.parts
    leaf = parts[-1]
    m = re.match(r"^(.*)-([A-Z])$", leaf)
    model, look = (m.group(1), m.group(2)) if m else (leaf, None)
    # desks/a1-N (no tier folder): the model is its own group
    tier = parts[0] if len(parts) > 1 else model
    return tier, model, look


def compose(room, shadow, layer, light):
    img = room.copy().convert("RGBA")
    img.alpha_composite(shadow)
    img.alpha_composite(layer)
    rgb = img.convert("RGB")
    if light is not None:
        from PIL import ImageChops
        rgb = ImageChops.add(rgb, light.convert("RGB"))
    return rgb


def thumb(room, shadow, layer, light, out: Path):
    bbox = layer.split()[3].point(lambda a: 255 if a > 24 else 0).getbbox()
    x0, y0, x1, y1 = bbox
    # pad to the thumbnail's aspect, with some room around the item
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    w = max(x1 - x0, (y1 - y0) * THUMB_W / THUMB_H) * 1.15
    h = w * THUMB_H / THUMB_W
    W, H = room.size
    w, h = min(w, W), min(h, H)
    x0 = min(max(cx - w / 2, 0), W - w)  # keep the crop inside the canvas (rugs sit at the bottom edge)
    y0 = min(max(cy - h / 2, 0), H - h)
    box = [int(x0), int(y0), int(x0 + w), int(y0 + h)]
    img = compose(room, shadow, layer, light).crop(box)
    img = img.resize((THUMB_W, THUMB_H), Image.LANCZOS)
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, "JPEG", quality=86)


def main(src: Path):
    names = json.loads((ROOT / "tools" / "names.json").read_text(encoding="utf-8"))
    if ASSETS.exists():
        shutil.rmtree(ASSETS)
    ASSETS.mkdir()
    room_src = src / "room-empty.png"
    shutil.copy(room_src, ASSETS / "room.png")
    room = Image.open(room_src).convert("RGBA")
    W, H = room.size

    cats = []
    for cat, meta in sorted(names["categories"].items(), key=lambda kv: kv[1]["order"]):
        cdir = src / cat
        if not cdir.is_dir():
            continue
        styles = []
        for d in sorted(p for p in cdir.rglob("*") if p.is_dir()):
            rel = d.relative_to(cdir)
            if SKIP_DIRS & set(rel.parts) or any(x.startswith("_") for x in rel.parts) or f"{cat}/{rel}" in names.get("exclude", []):
                continue
            layer_f = find(d, "layer.png", "bed-layer.png")
            shadow_f = find(d, "shadow.png", "bed-shadow.png")
            if not layer_f or not shadow_f:
                continue
            light_f = find(d, "light.png")
            layer = Image.open(layer_f).convert("RGBA")
            if layer.size != (W, H):
                print(f"skip {cat}/{rel}: layer is {layer.size}, room is {(W, H)}")
                continue
            shadow = Image.open(shadow_f).convert("RGBA")
            light = Image.open(light_f) if light_f else None

            sid = str(rel).replace("/", "_")
            out = ASSETS / cat / sid
            out.mkdir(parents=True)
            shutil.copy(layer_f, out / "layer.png")
            shutil.copy(shadow_f, out / "shadow.png")
            if light_f:
                shutil.copy(light_f, out / "light.png")
            thumb(room, shadow, layer, light, out / "thumb.jpg")

            tier, model, look = parse(cat, rel)
            base = f"assets/{cat}/{sid}/"

            def url(name):  # content hash in the URL, so an updated image is never served from cache
                h = hashlib.sha1((out / name).read_bytes()).hexdigest()[:10]
                return f"{base}{name}?h={h}"
            bb = layer.split()[3].point(lambda a: 255 if a > 24 else 0).getbbox()
            styles.append({
                "id": sid,
                "bbox": list(bb),
                "tier": tier,
                "tierName": names["tiers"].get(tier, None if tier == model else tier),
                "model": model,
                "modelName": names["models"].get(f"{cat}/{model}", model),
                "look": look,
                "lookName": names["looks"].get(look, look) if look else None,
                "layer": url("layer.png"),
                "shadow": url("shadow.png"),
                "light": url("light.png") if light_f else None,
                "thumb": url("thumb.jpg"),
            })
            print(f"{cat}/{rel}")
        if not styles:
            continue
        tier_order = list(names["tiers"].keys())
        styles.sort(key=lambda s: (tier_order.index(s["tier"]) if s["tier"] in tier_order else 99, s["model"],
                                   list(names["looks"]).index(s["look"]) if s["look"] in names["looks"] else 99))
        default = meta.get("default")
        if default not in {s["id"] for s in styles}:
            default = styles[0]["id"]
        cats.append({"id": cat, "name": meta["name"], "default": default, "floor": bool(meta.get("floor")), "styles": styles})

    room_h = hashlib.sha1((ASSETS / "room.png").read_bytes()).hexdigest()[:10]
    catalog = {"room": f"assets/room.png?h={room_h}", "width": W, "height": H, "categories": cats}
    (ROOT / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=1), encoding="utf-8")
    # bump the version on the CSS/JS links so browsers fetch the new files
    import time
    idx = ROOT / "index.html"
    v = time.strftime("%Y%m%d%H%M")
    html = re.sub(r'(style\.css|app\.js)(\?v=\d+)?"', lambda m: f'{m.group(1)}?v={v}"', idx.read_text(encoding="utf-8"))
    idx.write_text(html, encoding="utf-8")
    print(f"catalog.json: {sum(len(c['styles']) for c in cats)} styles in {len(cats)} categories")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
