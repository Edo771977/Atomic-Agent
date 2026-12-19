"""Generate once on Windows. Public originals named by Commons page id."""
import csv
import hashlib
import json
import os
from pathlib import Path
import random
import sys

if os.getenv("ATOMIC_AGENT_VISION_PROBE") != "1":
    raise SystemExit("Set ATOMIC_AGENT_VISION_PROBE=1")

from PIL import Image, ImageDraw, ImageFilter, ImageFont

out, sources, font = map(Path, sys.argv[1:])
out.mkdir()
refs = {}
sha = lambda b: hashlib.sha256(b).hexdigest()


def save(img, name, group, ref="", lang="ita"):
    path = out / (name + ".png")
    img.save(path)
    refs[path.name] = dict(group=group, lang=lang, ref=ref, sha=sha(path.read_bytes()))


def page(name, rows, ref, kind, size=34):
    # Source cells and separately keyed expected reading order.
    cells = [row.split("|") for row in rows.split("/")]
    columns = kind in ("columns", "box")
    height, width = (len(cells[0]), len(cells)) if columns else (len(cells), len(cells[0]))
    img = Image.new("RGB", (width*435+40, height*76+40), "white")
    draw = ImageDraw.Draw(img)
    face = ImageFont.truetype(font, size)
    if kind == "box":
        draw.rectangle((455, 20, 890, img.height-20), outline="navy", width=4)
    for i, row in enumerate(cells):
        assert len(row) == (height if columns else width)
        for j, text in enumerate(row):
            x, y = (i, j) if columns else (j, i)
            x, y = 20+x*435, 20+y*76
            if kind == "table":
                draw.rectangle((x, y, x+435, y+76), outline="gray", width=2)
            assert draw.textlength(text, face) < 401
            draw.text((x+15, y+15), text, "black", face)
    assert " ".join(sum(cells, [])) == ref
    save(img, name, "layout", ref)


page("two", "Officina|Entrata nord|Piano terra/Deposito|Uscita est|Piano primo",
     "Officina Entrata nord Piano terra Deposito Uscita est Piano primo", "columns")
page("three", "Milano|via Dante|lunedì/Roma|via Po|sabato/Bari|via Alba|giovedì",
     "Milano via Dante lunedì Roma via Po sabato Bari via Alba giovedì", "columns")
page("twoB", "Prima fase|Accendere il forno|Preparare la teglia/Seconda fase|Versare il composto|Cuocere a 180 gradi",
     "Prima fase Accendere il forno Preparare la teglia Seconda fase Versare il composto Cuocere a 180 gradi", "columns")
page("threeB", "Arrivi|Torino|treno 811/Partenze|Napoli|bus 51/Avvisi|Binario 8|chiuso",
     "Arrivi Torino treno 811 Partenze Napoli bus 51 Avvisi Binario 8 chiuso", "columns")
page("table", "Voce|Peso|Euro/Riso|250 g|1,35/Miele|80 g|4,20",
     "Voce Peso Euro Riso 250 g 1,35 Miele 80 g 4,20", "table")
page("tableB", "Mese|Minima|Massima/Aprile|8|18/Maggio|12|23/Giugno|14|26",
     "Mese Minima Massima Aprile 8 18 Maggio 12 23 Giugno 14 26", "table")
page("form", "Pratica:|AX721/Sede:|Lucca/Stato:|Approvato",
     "Pratica: AX721 Sede: Lucca Stato: Approvato", "form")
page("formB", "Consegna:|Ritiro in sede/Piano:|3/Scala:|B/Interno:|17",
     "Consegna: Ritiro in sede Piano: 3 Scala: B Interno: 17", "form")
page("receipt", "Bar Aurora/Caffè 1,30/Acqua 2,00/Totale 3,30/Pagato con carta",
     "Bar Aurora Caffè 1,30 Acqua 2,00 Totale 3,30 Pagato con carta", "receipt")
page("receiptB", "Ferramenta/Viti 4,60/Dadi 3,20/Totale 7,80/Contanti 10,00/Resto 2,20",
     "Ferramenta Viti 4,60 Dadi 3,20 Totale 7,80 Contanti 10,00 Resto 2,20", "receipt")
page("sidebar", "Il parco riapre|Nuovi alberi e prati|Visite guidate/Orari|sabato ore 9|domenica ore 11",
     "Il parco riapre Nuovi alberi e prati Visite guidate Orari sabato ore 9 domenica ore 11", "box")

for i, (size, source, ref) in enumerate([
    (17, "Data 28.09.2031", "Data 28.09.2031"), (20, "Lotto 57418", "Lotto 57418"),
    (23, "Prezzo 18,95 EUR", "Prezzo 18,95 EUR"), (26, "Codice B70638", "Codice B70638"),
    (29, "Scadenza 13-05-2029", "Scadenza 13-05-2029"), (32, "Articolo 9005 a 64,30", "Articolo 9005 a 64,30"),
]):
    img = Image.new("RGB", (3200, 480), "white")
    face = ImageFont.truetype(font, size)
    assert source == ref and 6 <= round((face.getbbox("8")[3]-face.getbbox("8")[1])/2) <= 12
    ImageDraw.Draw(img).text((400 if i%2 else 1950, 230), source, "black", face)
    save(img, f"fine{i}", "small", ref)

for key in ["white", "black", "sand", "pattern", "logo", "blur", "noise"]:
    img = Image.new("RGB", (640, 320), "#d8b670" if key == "sand" else "black" if key == "black" else "white")
    draw = ImageDraw.Draw(img)
    if key == "pattern":
        for x in range(-320, 640, 40):
            draw.line((x, 0, x+320, 320), "teal", 7)
    if key == "logo":
        draw.ellipse((200, 40, 440, 280), "#222a62")
        draw.polygon([(240, 160), (395, 100), (350, 220)], "orange")
    if key == "blur":
        draw.text((135, 120), "Testo da sfocare", "black", ImageFont.truetype(font, 44))
        img = img.filter(ImageFilter.GaussianBlur(24))
    if key == "noise":
        img = Image.frombytes("L", img.size, random.Random(48).randbytes(640*320))
    save(img, key, "empty")

with Path(__file__).with_name("sources.csv").open(encoding="utf8") as f:
    for row in csv.DictReader(f):
        src = sources / (row["page"] + ".jpg")
        if sha(src.read_bytes()) != row["sha256"]:
            raise ValueError("Check original")
        img = Image.open(src).convert("RGB")
        if row["crop"]:
            img = img.crop(tuple(map(int, row["crop"].split())))
        img.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
        save(img, row["id"], row["group"], row["ref"], row["lang"])

(out / "refs.json").write_text(json.dumps(refs, indent=2), encoding="utf8")
