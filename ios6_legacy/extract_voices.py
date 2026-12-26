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

# 2. Extract mascot sprites, sprite sheets & voices from mascot_assets.dat + voice_assets.dat
sdir = Path("ios6_legacy/Resources/www/sprites")
sdir.mkdir(parents=True, exist_ok=True)
vdir = Path("ios6_legacy/Resources/voices")
vdir.mkdir(parents=True, exist_ok=True)
manifest = {"tips": []}

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    has_crypto = True
except ImportError:
    print("cryptography not installed, keeping existing bundled mascot/ja voices and continuing to VoicePack v2 extraction")
    has_crypto = False

if has_crypto:
    mask = [30, 254, 163, 97, 161, 146, 92, 85, 118, 17, 194, 164, 24, 126, 224, 82,
            218, 189, 198, 123, 8, 163, 66, 144, 46, 148, 223, 181, 18, 87, 223, 120]
    obf = [182, 120, 3, 228, 16, 50, 190, 145, 187, 31, 61, 122, 103, 177, 109, 114,
           203, 96, 0, 135, 106, 228, 210, 185, 45, 154, 176, 247, 221, 142, 192, 194]
    aes = AESGCM(bytes([(a ^ b) & 0xFF for a, b in zip(mask, obf)]))

    wanted_sprites = {
        "desk00", "desk01", "ase00",
        "yui00", "yui01", "mio00", "mio01",
        "ritsu00", "ritsu01", "tsumugi00", "tsumugi01",
        "azusa00", "azusa01",
        "rm_teacup", "rm_stg_yui_1", "rm_stg_mio_1", "rm_stg_ritsu_1",
        "rm_stg_mugi_1", "rm_stg_azusa_1", "rm_stg_ton_1",
    }

    msc = Path("KOnNaviCompanion/mascot_assets.dat")
    if msc.exists():
        data = msc.read_bytes()
        sc, vc = struct.unpack("<II", data[8:16])
        pstart = 16 + sc * 40 + vc * 12

        # Extract key sprite sheets for 1:1 WebView canvas animation
        spos = 16
        scount = 0
        for _ in range(sc):
            raw_name = data[spos:spos + 32].split(b"\x00", 1)[0].decode("utf-8", errors="ignore")
            off, length = struct.unpack("<II", data[spos + 32:spos + 40])
            spos += 40
            if raw_name in wanted_sprites or raw_name.startswith("rm_stg_"):
                blob = data[pstart + off : pstart + off + length]
                plain = aes.decrypt(blob[:12], blob[12:], None)
                (sdir / f"{raw_name}.png").write_bytes(plain)
                scount += 1
        print(f"Extracted {scount} mascot sprite sheets to {sdir}")

        # Extract mascot voices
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

# Preserve existing pre-extracted ja char_*.mp3 / tip_*.mp3 if .dat extraction was skipped
if not manifest.get("tips"):
    existing_tips = sorted(p.name for p in vdir.glob("tip_*.mp3"))
    if existing_tips:
        manifest["tips"] = existing_tips
for cid_str in ("1", "2", "3", "4", "5"):
    if not manifest.get(f"char_{cid_str}"):
        existing_c = sorted(p.name for p in vdir.glob(f"char_{cid_str}_*.mp3"))
        if existing_c:
            manifest[f"char_{cid_str}"] = existing_c

# 3. Extract new VoicePack v2 (zh + yue, 1,250 cloned clips) for iOS 6-9 with per-language + per-event manifest
legacy_zip = Path("ios6_legacy/HTT_Cloned_VoicePack_iOS6_Legacy.zip")
manifest["ja_tips"] = list(manifest.get("tips", []))
for cid_str in ("1", "2", "3", "4", "5"):
    manifest[f"ja_char_{cid_str}"] = list(manifest.get(f"char_{cid_str}", []))
manifest["events"] = {}

if legacy_zip.exists():
    char_to_id = {"yui": "1", "mio": "2", "ritsu": "3", "mugi": "4", "azusa": "5"}
    lang_char_files = {
        f"{lg}_char_{cid}": []
        for lg in ("zh", "yue")
        for cid in char_to_id.values()
    }
    lang_tips = {"zh": [], "yue": []}
    tip_prefixes = ("start_trip", "go_straight", "turn_", "speed_warn", "arrived_", "greet_", "weather_", "school_zone", "tunnel_ahead", "parking_")
    mascot_primary = ("mascot_tap",)
    mascot_secondary = ("encourage", "greet_", "birthday_wish", "good_weather")
    lang_char_primary = {
        f"{lg}_char_{cid}": []
        for lg in ("zh", "yue")
        for cid in char_to_id.values()
    }
    total_v2 = 0
    with zipfile.ZipFile(legacy_zip, "r") as zf:
        for info in sorted(zf.infolist(), key=lambda x: x.filename):
            if info.is_dir() or not info.filename.endswith(".mp3"):
                continue
            parts = info.filename.split("/")
            if len(parts) != 3:
                continue
            lang, char_name, mp3_name = parts
            if lang not in ("zh", "yue") or char_name not in char_to_id:
                continue
            cid_str = char_to_id[char_name]
            stem = Path(mp3_name).stem
            flat_name = f"v2_{lang}_{char_name}_{mp3_name}"
            (vdir / flat_name).write_bytes(zf.read(info.filename))
            total_v2 += 1
            manifest["events"][f"{lang}_{cid_str}_{stem}"] = flat_name
            if mp3_name.startswith(mascot_primary):
                lang_char_primary[f"{lang}_char_{cid_str}"].append(flat_name)
            elif mp3_name.startswith(mascot_secondary):
                lang_char_files[f"{lang}_char_{cid_str}"].append(flat_name)
            if mp3_name.startswith(tip_prefixes):
                lang_tips[lang].append(flat_name)
    for k, flist in lang_char_files.items():
        combined = lang_char_primary.get(k, []) + flist
        if combined:
            manifest[k] = combined
    for lg, tlist in lang_tips.items():
        if tlist:
            manifest[f"{lg}_tips"] = tlist
    print(f"Extracted VoicePack v2 legacy clips from {legacy_zip}: {total_v2} clips, {len(manifest['events'])} event keys")

(vdir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
print("Extracted voices summary:", {k: len(v) for k, v in manifest.items() if k != "events"}, "events:", len(manifest["events"]))
# VoicePack v2 legacy packaging ready
