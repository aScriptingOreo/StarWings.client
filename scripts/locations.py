"""Regenerate assets/locations.tsv: Game.log location code -> localization key, English name.

Needs a built StarBreaker CLI and the game's Data.p4k. Run after each game patch:

    python -I scripts/locations.py <starbreaker.exe> <Data.p4k>

The names come from StarMapObject records (the record name is the code the log uses)
joined with the English localization. Codes the log writes in other shapes (rest stop
exteriors, object containers, QT points) are mapped onto these in src/places.rs.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

SYSTEMS = ["stanton", "pyro", "nyx", "castra", "magnus", "terra"]
OUTPUT = Path(__file__).resolve().parent.parent / "assets" / "locations.tsv"


def localization(path: Path) -> dict[str, str]:
    names = {}
    for line in path.read_text(encoding="utf-8-sig", errors="replace").splitlines():
        key, sep, value = line.partition("=")
        if sep:
            names[key.split(",")[0].lower()] = value
    return names


def records(path: Path):
    # The query dumps concatenated JSON objects.
    text, decoder, index = path.read_text(encoding="utf-8"), json.JSONDecoder(), 0
    while True:
        while index < len(text) and text[index].isspace():
            index += 1
        if index >= len(text):
            return
        record, index = decoder.raw_decode(text, index)
        yield record


def gateway(code: str) -> str | None:
    """Jump point stations are named after where they lead; the game data mislabels some."""
    if not code.startswith("rr_jp_"):
        return None
    pair = code[len("rr_jp_"):]
    for origin in SYSTEMS:
        destination = pair[len(origin):]
        if pair.startswith(origin) and destination in SYSTEMS:
            return f"{destination.capitalize()} Gateway"
    return None


def main(starbreaker: str, p4k: str) -> None:
    with tempfile.TemporaryDirectory() as scratch:
        work = Path(scratch)
        subprocess.run([starbreaker, "p4k", "extract", "--p4k", p4k, "-o", str(work),
                        "--filter", "**/Localization/english/global.ini"], check=True)
        dump = work / "starmap.json"
        with dump.open("w", encoding="utf-8") as out:
            subprocess.run([starbreaker, "dcb", "query", "--p4k", p4k, "StarMapObject"],
                           stdout=out, check=True)
        names = localization(work / "Data" / "Localization" / "english" / "global.ini")
        table = {}
        for record in records(dump):
            code = record["_RecordName_"].split(".", 1)[1].lower()
            key = (record["_RecordValue_"].get("name") or "").lstrip("@").lower()
            name = gateway(code) or names.get(key, "")
            if name and not name.startswith("@") and "UNINITIALIZED" not in name:
                # Gateways keep no key: their fixed names beat the mislabeled strings.
                table[code] = ("" if gateway(code) else key, name.strip())
    lines = [f"{code}\t{key}\t{name}" for code, (key, name) in sorted(table.items())
             if "\t" not in code + key + name]
    OUTPUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"wrote {len(lines)} locations to {OUTPUT}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
