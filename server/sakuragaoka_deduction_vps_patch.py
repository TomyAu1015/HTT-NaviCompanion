#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
新加坡 VPS (/opt/kon-ddz/ddz_relay.py) 樱丘大推理 (GD_ / convoy_GD_) 服务端扩展补丁
=============================================================================
说明：
1. 客户端默认使用 `convoy_GD_<房号>` 作为底层通信房间名，因此**即使不改 VPS 一行代码**，
   你现有的新加坡 `kon-ddz.service` (wss://azusa.online/ddz) 也已经原生支持最高 32 人同房、
   免 QQ 金币拦截、毫秒级 `convoy_ping/convoy_pong` 延迟测速与全员实时广播！
2. 如果你希望在新加坡 VPS 上进一步开启原生 `GD_` 前缀支持及服务端房间快照缓存（后进房玩家秒同步），
   可在 FinalShell 中执行：`python3 sakuragaoka_deduction_vps_patch.py`（自动备份原文件，零侵入其他服务）。
"""
import shutil
import time
from pathlib import Path

RELAY_PATH = Path("/opt/kon-ddz/ddz_relay.py")


def apply_patch():
    if not RELAY_PATH.exists():
        print(f"⚠️ 未在当前机器找到 {RELAY_PATH}（请在新加坡 VPS 上运行此脚本）")
        return
    src = RELAY_PATH.read_text(encoding="utf-8")
    if "is_deduction" in src:
        print("✅ 樱丘大推理 (GD_) 补丁已存在，无需重复写入。")
        return

    bak = RELAY_PATH.with_name(f"ddz_relay.py.bak.gd_{int(time.time())}")
    shutil.copy2(RELAY_PATH, bak)
    print(f"📦 已备份原文件至: {bak}")

    target = 'is_convoy = new_room.lower().startswith("convoy_")'
    replacement = (
        'is_deduction = new_room.upper().startswith("GD_") or new_room.lower().startswith("convoy_gd_")\n'
        '                    is_convoy = new_room.lower().startswith("convoy_") or is_deduction'
    )
    assert target in src, "未找到 is_convoy 标记行，请检查 ddz_relay.py 版本"
    patched = src.replace(target, replacement, 1)
    RELAY_PATH.write_text(patched, encoding="utf-8")
    print("✅ 樱丘大推理 (GD_ / convoy_GD_) 服务端扩展补丁写入成功！执行 `systemctl restart kon-ddz.service` 即可生效。")


if __name__ == "__main__":
    apply_patch()
