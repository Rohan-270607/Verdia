"""Every language has every word, in its own script, and every crop has a name, a photo and a 3D field."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from backend.app import State, model

FRONT = Path(__file__).resolve().parent.parent / "frontend"
SCRIPT = {"hi": "Devanagari", "mr": "Devanagari", "ne": "Devanagari", "mai": "Devanagari", "kok": "Devanagari", "bn": "Bengali", "as": "Bengali", "te": "Telugu", "ta": "Tamil", "gu": "Gujarati",
          "ur": "Arabic", "kn": "Kannada", "or": "Oriya", "ml": "Malayalam", "pa": "Gurmukhi", "en": "Latin"}


@pytest.fixture(scope="module")
def text(tmp_path_factory):
    if not shutil.which("node"):
        pytest.skip("needs Node.js")
    code = f"import {{LANGS,T,PLACE_NAMES}} from '{(FRONT / 'text.js').as_uri()}';const S={json.dumps(SCRIPT)};" + r"""
const flat=o=>Object.values(o).flatMap(v=>typeof v==='string'?[v]:flat(v));
console.log(JSON.stringify({langs:LANGS,T,places:PLACE_NAMES,wrong:LANGS.flatMap(([l])=>{const re=new RegExp(`[^\\p{Script=${S[l]}}\\p{Script=Common}\\p{Script=Inherited}]`,'u');return [...flat(T[l]),...flat(PLACE_NAMES[l])].filter(s=>!s||re.test(s.replace(/3D|pH|\([NPK]\)/g,''))).map(s=>[l,s])})}))"""
    f = tmp_path_factory.mktemp("t") / "t.mjs"
    f.write_text(code, encoding="utf-8")
    return json.loads(subprocess.run(["node", str(f)], capture_output=True, text=True, check=True, encoding="utf-8").stdout)


def shape(o):
    return {k: shape(v) if isinstance(v, dict) else len(v) if isinstance(v, list) else 1 for k, v in o.items()}


def test_sixteen_complete_languages(text):
    assert len(text["langs"]) == 16 and text["wrong"] == []
    assert all(shape(t) == shape(text["T"]["en"]) for t in text["T"].values())
    assert all(sorted(p) == sorted(State.__args__) for p in text["places"].values())
    assert text["T"]["ta"]["verse"] == "சுழன்றும்ஏர்ப் பின்னது உலகம்"  # Tirukkural 1031 as written
    assert all(t["verse"] and t["verseby"].endswith("1031") for t in text["T"].values())


def test_every_crop_has_name_photo_and_field(text):
    app, plants = (FRONT / "app.js").read_text(encoding="utf-8"), (FRONT / "plants.js").read_text(encoding="utf-8")
    crops = re.findall(r"'(\w+)'", re.search(r"const CROPS = \[(.*?)\]", app, re.S)[1])
    assert set(model.classes) < set(crops) and len(crops) == len(set(crops)) == 26
    look = plants[plants.index("export const LOOK = {"):plants.index("export const STEM")]
    atlas = {n: json.loads(re.search(rf"export const {v} = (.*);", (FRONT / n).read_text(encoding="utf-8"))[1]) for n, v in (("photos.js", "PHOTO"), ("scene.js", "AIR"))}
    for c in crops:
        assert all(c in t for t in text["T"].values()) and (FRONT / f"img/{c}.jpg").stat().st_size > 5000
        assert re.search(rf"^\s*{c}: \[\[", look, re.M) and c in atlas["scene.js"], c
        if c != "coconut":  # palms are trees, built in scenery.js
            assert c in atlas["photos.js"] and (FRONT / f"photos/{c}.webp").stat().st_size > 3000, c
            assert re.search(rf"^(CROP\.{c} =|  {c}: )", plants, re.M), c


def test_photo_pieces_lie_inside_their_sheets():
    from struct import unpack_from
    sheets = json.loads(re.search(r"export const PHOTO = (.*);", (FRONT / "photos.js").read_text(encoding="utf-8"))[1])
    for name, sheet in sheets.items():
        head = (FRONT / f"photos/{name}.webp").read_bytes()[:40]
        assert head[8:16] == b"WEBPVP8X"
        w, h = (1 + int.from_bytes(head[k:k + 3], "little") for k in (24, 27))
        assert [w, h] == sheet["size"], name
        for x0, y0, x1, y1, stalk in sheet["s"].values():
            assert 0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1 and 0 <= stalk < 0.6, name
    assert unpack_from("<4s", head)[0] == b"RIFF"


def test_every_photo_is_credited():
    page = (FRONT / "credits.html").read_text(encoding="utf-8")
    listed = (FRONT.parent / "CREDITS.md").read_text(encoding="utf-8")
    links = set(re.findall(r'<td><a href="(https://[^"]+)"', page))
    assert len(links) >= 20 and all(u.replace("&#x27;", "'") in listed for u in links)
    assert "<script" not in page and "NC" not in re.findall(r"CC [A-Z0-9 .-]+", page)


def test_every_word_the_app_asks_for_exists(text):
    page = (FRONT / "index.html").read_text(encoding="utf-8") + (FRONT / "app.js").read_text(encoding="utf-8") + (FRONT / "style.css").read_text(encoding="utf-8")
    assert set(re.findall(r'data-t="(\w+)"', page)) <= set(text["T"]["en"])


def test_every_picture_is_used_and_credited():
    assert all(w in (FRONT / "credits.html").read_text(encoding="utf-8") for w in ("Gleaners", "Wellcome Collection", "Tiro", "Gloock"))
    used = (FRONT / "index.html").read_text(encoding="utf-8") + (FRONT / "app.js").read_text(encoding="utf-8") + (FRONT / "style.css").read_text(encoding="utf-8")
    for picture in (FRONT / "art").iterdir():  # nothing is shipped that no screen shows
        assert "art/" + picture.name in used or picture.stem.startswith("b-") and "art/b-${v}.webp" in used, picture.name
        if picture.suffix == ".svg":
            assert set(re.findall(r"<(\w+)", picture.read_text(encoding="utf-8"))) <= {"svg", "path", "circle", "rect"}, picture.name  # shapes only
