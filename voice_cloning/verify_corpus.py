#!/usr/bin/env python3
"""Local / CI verifier for voice_cloning/htt_voicepack_v2_corpus.json."""

import json
import re
import sys
from pathlib import Path

LEGACY_43 = [
    "arrived_dest", "arrived_station", "bad_weather",
    "dist_50", "dist_100", "dist_150", "dist_200", "dist_300", "dist_400",
    "dist_500", "dist_600", "dist_700", "dist_800", "dist_900",
    "dist_1k", "dist_2k", "dist_3k", "dist_5k",
    "enter_highway", "enter_roundabout", "exit_highway", "go_straight",
    "good_weather", "keep_left", "keep_right", "night_care",
    "prefix_ahead", "prefix_then", "prepare_alight", "red_light", "reroute",
    "sharp_turn", "speed_warn", "start_trip", "traffic_jam", "transfer_walk",
    "turn_left", "turn_right", "turn_slight_left", "turn_slight_right",
    "turn_uturn", "walk_to_dest", "walk_to_station",
]

FORBIDDEN_YUE = ["公交", "地铁", "人行横道", "拐弯", "咱们", "这边", "怎么", "什么"]
VALID_EMOTIONS = {"calm", "steady", "bright", "energetic"}
CHARS = ["yui", "mio", "ritsu", "mugi", "azusa"]


def main() -> int:
    corpus_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("htt_voicepack_v2_corpus.json")
    data = json.loads(corpus_path.read_text(encoding="utf-8"))

    assert data["clips_per_char_per_lang"] > data["baseline_official_solo_per_char"], (
        "Clip count per char must exceed 95 official solo baseline"
    )

    errors = []
    total = 0
    for lang in ("zh", "yue"):
        for cid in CHARS:
            items = data["entries"][lang][cid]
            total += len(items)
            if len(items) < 120:
                errors.append(f"{lang}/{cid} has only {len(items)} items (< 120)")
            seen = set()
            for it in items:
                k = it["key"]
                if k in seen:
                    errors.append(f"Duplicate key {lang}/{cid}/{k}")
                seen.add(k)
                if not it["display_text"].strip() or not it["tts_text"].strip():
                    errors.append(f"Empty text in {lang}/{cid}/{k}")
                if it["emotion"] not in VALID_EMOTIONS:
                    errors.append(f"Invalid emotion {it['emotion']} in {lang}/{cid}/{k}")
                if not re.match(rf"^refs_5s_pure_solo/{cid}/ref_[1-4]_[a-z]+\.wav$", it["ref_wav"]):
                    errors.append(f"Bad ref_wav {it['ref_wav']} in {lang}/{cid}/{k}")
                if lang == "yue":
                    for fw in FORBIDDEN_YUE:
                        if fw in it["display_text"] or fw in it["tts_text"]:
                            errors.append(f"Forbidden Mandarinism '{fw}' in yue/{cid}/{k}")
                    if "重新" in it["tts_text"]:
                        errors.append(f"Un-normalized '重新' in yue/{cid}/{k}")
                else:
                    for p in ("重新", "调头", "单行道", "换乘", "泊车", "行车", "长途"):
                        if p in it["tts_text"]:
                            errors.append(f"Un-normalized '{p}' in zh/{cid}/{k}")
            for lk in LEGACY_43:
                if lk not in seen:
                    errors.append(f"Missing legacy key {lk} in {lang}/{cid}")

    if errors:
        for e in errors:
            print("ERROR:", e, file=sys.stderr)
        return 1

    print(
        f"PASS: 5 chars x 2 langs x {data['clips_per_char_per_lang']} clips = {total} total "
        f"(> {data['baseline_official_solo_per_char']} official solo baseline), 43/43 legacy keys OK, "
        f"0 forbidden Mandarinisms in yue, 0 errors."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
