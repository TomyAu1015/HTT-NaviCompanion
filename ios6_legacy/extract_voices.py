import json
import struct
import zipfile
from pathlib import Path

# 1. Extract K-ON Poker / Mahjong / Rummikub card sprites from doudizhu_cards.zip
cards_dir = Path("ios6_legacy/Resources/www/cards")
cards_dir.mkdir(parents=True, exist_ok=True)
suit_map = {"♠": "spade", "♥": "heart", "♣": "club", "♦": "diamond"}

zip_cands = [
    Path("android/app/src/main/assets/doudizhu_cards.zip"),
    Path("KOnNaviCompanion/doudizhu_cards.zip"),
]
for zc in zip_cands:
    if zc.exists():
        count = 0
        with zipfile.ZipFile(zc, "r") as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                fname = Path(info.filename).name
                for sym, asc in suit_map.items():
                    if fname.startswith(sym):
                        fname = asc + fname[len(sym):]
                        break
                (cards_dir / fname).write_bytes(zf.read(info.filename))
                count += 1
        print(f"Extracted {count} K-ON card/mahjong/rummikub images from {zc}")
        break

# 2. Extract mascot & tip voices
try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
except ImportError:
    print("cryptography not installed, skipping voice extraction")
    raise SystemExit(0)

mask = [30, 254, 163, 97, 161, 146, 92, 85, 118, 17, 194, 164, 24, 126, 224, 82,
        218, 189, 198, 123, 8, 163, 66, 144, 46, 148, 223, 181, 18, 87, 223, 120]
obf = [182, 120, 3, 228, 16, 50, 190, 145, 187, 31, 61, 122, 103, 177, 109, 114,
       203, 96, 0, 135, 106, 228, 210, 185, 45, 154, 176, 247, 221, 142, 192, 194]
aes = AESGCM(bytes([(a ^ b) & 0xFF for a, b in zip(mask, obf)]))

vdir = Path("ios6_legacy/Resources/voices")
vdir.mkdir(parents=True, exist_ok=True)
manifest = {"tips": []}

msc = Path("KOnNaviCompanion/mascot_assets.dat")
if msc.exists():
    data = msc.read_bytes()
    sc, vc = struct.unpack("<II", data[8:16])
    pstart = 16 + sc * 40 + vc * 12
    pos = 16 + sc * 40
    for i in range(vc):
        cid, off, length = struct.unpack("<III", data[pos:pos + 12])
        pos += 12
        blob = data[pstart + off : pstart + off + length]
        plain = aes.decrypt(blob[:12], blob[12:], None)
        fname = f"char_{cid}_{i}.mp3"
        (vdir / fname).write_bytes(plain)
        manifest.setdefault(f"char_{cid}", []).append(fname)

vdat = Path("KOnNaviCompanion/voice_assets.dat")
if vdat.exists():
    vdata = vdat.read_bytes()
    vcnt = struct.unpack("<I", vdata[8:12])[0]
    vp = 12 + vcnt * 8
    for i in range(min(15, vcnt)):
        off, length = struct.unpack("<II", vdata[12 + i * 8 : 20 + i * 8])
        blob = vdata[vp + off : vp + off + length]
        plain = aes.decrypt(blob[:12], blob[12:], None)
        fname = f"tip_{i}.mp3"
        (vdir / fname).write_bytes(plain)
        manifest["tips"].append(fname)

(vdir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
print("Extracted voices:", {k: len(v) for k, v in manifest.items()})
