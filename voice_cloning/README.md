# 🎸 HTT-NaviCompanion VoicePack v2 跨语种高保真克隆包制作指南

> **为什么不在本机直出音频？** 当前本机仅配备 Intel(R) Iris(R) Graphics 550 (1GB 核显 / 无 NVIDIA CUDA)，而 5 角色 × 1,250 条跨语种 **90%+ 高相似度 + 零「大佐音」** 必须使用 **GPT-SoVITS v2Pro GPU 少样本微调 + 多情感参考融合 + 自动声纹质检重抽**。本目录提供一键直跑的 Google Colab GPU 流水线。

## 📊 数据规模对比官方日语原声

- 官方 `轻音日语导航.zip`（1,122 条）剔除 `0001-0156` 系统播报员及双人/多人相声段子后，每角色纯单人条目数为 **95 条/人（共 475 条）**。
- 本仓库 `htt_voicepack_v2_corpus.json` 每角色每种语言提供 **125 条/人**（普通话 **625 条** + 港式粤语 **625 条** = **1,250 条**）：
  - **43 条传统原子拼接关键帧**（100% 向下兼容旧版拼接接口）
  - **22 条核心导航多变体**（`_v2` / `_v3`，避免每次转弯都同一句话）
  - **18 条驾驶/高速/测速/疲劳提示**（学区、隧道、收费站、服务区、汇入、测速/闯灯拍照、寻找泊车位、2h/4h 休息）
  - **14 条骑行/步行/公交港铁专属提示**
  - **16 条早晚问候/下午茶/天气/彩蛋互动**（保留轻音五人各自口吻与前辈称呼）
  - **12 条轻音音乐与联机桌游播报**（斗地主王炸/出牌、麻将碰胡、拉密破冰/梓喵百搭、车队同步）

## 🚫 三重「大佐音」防线与角色还原策略

1. **多音字与港式粤语隔离**：语料严格区分界面展示文本 `display_text` 与送入合成模型的 `tts_text`（例如国语 `重新→虫新`、`调头→掉头`、`单行道→单形道`、`换乘→换程`、`泊车→博车`；粤语 `重新→從新`、`調頭→掉頭` 并全部采用地道港式用词：`迴旋處 / 斑馬線 / 紅綠燈 / 巴士 / 港鐵 / 快相機 / 唔好超速`）。
2. **四情感参考音频精准映射**：每条语音自动绑定官方 `HTT_5Chars_StrictSolo_Colab_GPTSoVITS.zip` 中的 `refs_5s_pure_solo/{char}/ref_1_calm..ref_4_energetic.wav`，并用 `aux_ref_audio_paths` 融合其余 3 条参考音色、用 Whisper `large-v3` 自动对齐精准日语 `prompt_text`。
3. **自动声纹≥0.90 + CER≤0.14 质检抽卡**：每条生成后立即使用 `Resemblyzer` 计算与官方纯单人原声质心的余弦相似度，并使用 `faster-whisper` 转写检验国语/粤语发音准度；未达标自动换种子重抽最多 3 次。

## 🚀 一键生成与导入步骤

1. 将桌面的 `HTT_5Chars_StrictSolo_Colab_GPTSoVITS.zip` 上传至你的 Google Drive 根目录（`MyDrive/`）。
2. 在 Google Colab 打开 [HTT_VoicePack_v2_Colab_GPTSoVITS.ipynb](file:///voice_cloning/HTT_VoicePack_v2_Colab_GPTSoVITS.ipynb)，运行时切换为 **GPU (T4 / L4 / A100)**。
3. 顺序执行 Cell 1 ～ Cell 7，等待流水线自动完成转写、微调、1,250 句生成与质量检验。
4. 完成后在 Google Drive 的 `HTT_VoicePack_v2_Releases/` 目录领取：
   - `HTT_Cloned_VoicePack_ZH.zip`（国语 625 条 · iOS 15+ / Android 在设置页「导入自定义离线语音包」一键导入）
   - `HTT_Cloned_VoicePack_YUE.zip`（港式粤语 625 条 · 一键导入）
   - `HTT_Cloned_VoicePack_iOS6_Legacy.zip`（22.05kHz 轻量版 · 适合 iPhone 4S / iPad 2 等 iOS 6–9 设备）

## ✅ 本地校验

```powershell
powershell -ExecutionPolicy Bypass -File .\voice_cloning\verify_corpus.ps1
```
