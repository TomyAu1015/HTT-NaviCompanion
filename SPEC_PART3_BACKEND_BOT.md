# HTT 轻音少女后端联机接口协议与 QQ 机器人完整开发规划汇总

本文档完整汇总了 **HTT 轻音少女多端联机后端（VPS API / WebSocket 实时联机与斗地主联机逻辑）** 以及 **放课后茶会伴侣 QQ 机器人（NoneBot + OneBot V11）** 的全部架构规范、接口协议、指令集、经济与运势联动规则及安全部署标准。

> **安全脱敏声明**：文中所有服务器地址、域名、端口、密码、密钥与 Token 均已替换为标准占位符（如 `<VPS_HOST>`、`<API_TOKEN>`），请在实际部署时通过环境变量 `.env` 注入。

---

## 一、系统总体架构与多端联动拓扑

后端系统部署于 Linux VPS（`/opt/qqbot` 与 `/opt/htt-backend`），通过统一数据存储与消息总线实现 **QQ 群机器人** 与 **四端客户端（Android / iOS 15+ / iOS 6–9 / Switch）** 的账号、金币、运势 Buff、导航语音包元数据以及多人联机房间互通。

```text
+-------------------------------------------------------------------+
|                     多端客户端 & QQ 群交互层                       |
|  [QQ 群 / NapCat OneBot V11]   [Android / iOS 15+ / iOS 6-9 / NS] |
+---------------+-----------------------------------+---------------+
                | HTTP / Reverse WS                 | REST API + WS
                v                                   v
+-------------------------------------------------------------------+
|                  VPS 后端服务层 (<VPS_HOST>)                       |
|  1. NoneBot2 服务 (qq-nonebot.service, 监听 <BOT_BIND_ADDR>:18080) |
|  2. 联机大厅 & 斗地主实时网关 (FastAPI + WebSocket, <API_PORT>)    |
|  3. 语音包分发与多音字字典配置接口 (/api/v1/voicepacks/*)          |
+---------------------------------+---------------------------------+
                                  |
                                  v
+-------------------------------------------------------------------+
|                     统一数据持久化层 (SQLite / Redis)              |
|  - 用户统一账户 (QQ号 <-> 客户端绑定码) & 共享茶会金币余额          |
|  - 每日运势状态 (大吉~大凶 & Luck Buff ±5%~10%)                   |
|  - 联机房间快照、斗地主牌局状态机 & 战绩排行榜                      |
+-------------------------------------------------------------------+
```

---

## 二、VPS 联机 API 接口协议（REST & WebSocket 联机规范）

### 1. 基础连接与鉴权规范

* **REST API 基础路径**：`https://<VPS_DOMAIN>/api/v1`（老旧设备 iOS 6–9 兼容内网/降级端点：`http://<VPS_HOST>:<LEGACY_PORT>/api/v1`）
* **WebSocket 联机端点**：`wss://<VPS_DOMAIN>/ws/lobby`（iOS 6–9 / Switch 兼容端点：`ws://<VPS_HOST>:<WS_PORT>/ws/lobby`）
* **鉴权方式**：请求头携带 `Authorization: Bearer <API_TOKEN>`；WebSocket 连接通过查询参数 `?token=<API_TOKEN>&uid=<USER_ID>&platform=<PLATFORM>` 鉴权。

### 2. 核心 REST API 接口清单

| 模块 | 方法与路径 | 功能说明 | 请求/响应核心字段 |
| :--- | :--- | :--- | :--- |
| **账号绑定** | `POST /auth/bind` | 客户端与 QQ 账号互通绑定，共享金币与运势 | 请求：`{"qq_id": "...", "bind_code": "<6位验证码>", "platform": "android\|ios15\|ios_legacy\|switch"}`<br>响应：`{"uid": "...", "token": "<API_TOKEN>", "coins": 120}` |
| **用户档案** | `GET /user/profile` | 获取用户金币、今日运势签、Luck Buff 及已解锁角色 | 响应：`{"uid": "...", "coins": 120, "fortune": "大吉", "luck_buff": 0.10, "active_char": "yui"}` |
| **语音包清单** | `GET /voicepacks/manifest` | 下发五人性格声线与四大出行场景语音包版本及校验值 | 查询参数：`?platform=ios_legacy`（自动返回 22.05kHz 轻量版）或 `standard`（40kHz 高清版） |
| **多音字字典** | `GET /tts/polyphone-rules` | 热更新普通话与标准港音粤语多音字纠偏映射表 | 响应：`{"zh": {"重新": "虫新", "调头": "掉头", ...}, "yue": {"重新": "從新", "調頭": "掉頭"}}` |
| **联机大厅** | `GET /rooms/list` | 拉取当前可加入的联机房间（斗地主 / 猜歌对战） | 响应：`[{"room_id": "10086", "game": "doudizhu", "players": 2, "max": 3, "status": "waiting"}]` |

### 3. WebSocket 实时联机与斗地主联机逻辑

#### （1）通用心跳与信令信封格式
所有 WebSocket 消息统一采用轻量化 JSON 信封（兼容 iOS 6–9 `NSJSONSerialization` 与 Switch C++ `nlohmann/json`）：

```json
{
  "type": "EVENT_NAME",
  "room_id": "10086",
  "seq": 42,
  "timestamp": 1796673600,
  "payload": {}
}
```

* **心跳保活**：客户端每 `15s` 发送 `{"type": "PING"}`，服务端回复 `{"type": "PONG"}`；超过 `45s` 无响应判定掉线，保留座位 `60s` 支持断线重连状态恢复（`ROOM_SYNC`）。

#### （2）三人斗地主联机状态机与业务规则
1. **房间生命周期**：
   * `WAITING`（等待中，支持 1~3 名真人玩家，空位可由轻音 AI 角色 `yui/mio/ritsu/mugi/azusa` 补位）→ `DEALING`（发牌：54 张牌，每人 17 张 + 3 张底牌）→ `BIDDING`（叫地主/抢地主：1分 / 2分 / 3分 / 不叫）→ `PLAYING`（出牌轮转）→ `SETTLEMENT`（结算金币与运势加成）。
2. **核心 WebSocket 事件流**：
   * `ROOM_CREATE` / `ROOM_JOIN` / `ROOM_READY`：创建房间（可设底分，如 `1~5` 金币）、加入房间与准备。
   * `GAME_DEAL`：服务端向各玩家单独下发手牌数组 `hand_cards`（防作弊，不下发他人手牌）。
   * `BID_ACTION` / `BID_RESULT`：玩家发送叫分 `{"score": 3}`，确定地主后广播 3 张底牌 `bottom_cards` 并更新地主手牌为 20 张。
   * `PLAY_CARDS` / `PASS_TURN`：
     * 服务端严格校验牌型合法性（单张、对子、三带一/二、顺子、连对、飞机、炸弹、王炸）及压制关系。
     * 触发炸弹/王炸时，底分倍数 `multiplier *= 2`，同时下发角色语音触发事件（如 `{"voice_cue": "bomb", "char": "ritsu"}`），客户端同步播放对应角色语音。
   * `GAME_OVER`（结算与运势 Buff 联动）：
     * 基础得失 = `底分 × 倍数`。
     * **运势 Buff 结算**：胜方若当日抽中正向运势签（如 `大吉 +10%`、`中吉 +5%`），额外获得运势加成金币（向上取整）；负向签（`小凶/大凶`）触发“茶会安慰保底”减少 `5%~10%` 扣分。
     * 结算结果实时写入统一账户数据库，QQ 群内发送 `/金币` 或 `/查询` 可即时看到最新余额。

---

## 三、QQ 机器人（放课后茶会伴侣）指令集与交互规则

机器人基于 **NoneBot2 + OneBot V11（NapCat WebUI）** 构建，部署在 `/opt/qqbot/nonebot/plugins/`，完整指令集与最新规则如下：

### 1. 完整指令速查表

| 插件模块 | 触发指令 / 关键词 | 权限要求 | 核心规则与最新改动 |
| :--- | :--- | :--- | :--- |
| **每日签到与运势**<br>(`coins_and_remind` & `fortune_buff`) | `/签到`、`签到`、`打卡` | 全员 | • 每日首次签到获得基础随机 **20～50 🪙**。<br>• 同步抽取当日茶会运势签（`大吉 / 中吉 / 小吉 / 吉 / 末吉 / 小凶 / 大凶`）与五人专属签文。<br>• **纯运气签规则**：已移除签级附带的固定金币奖励，运势仅作为当日运气展示并为全平台游戏/收益提供 **Luck Buff（±5%～10%）**。 |
| **前奏猜歌**<br>(`kon_intro_quiz`) | `测试猜歌`、`猜歌`、`放课后猜歌`<br>（直接发歌名抢答） | 全员 | • **纯正曲库**：接入网易云官方榜单（ACG 音乐榜、热歌榜、飙升榜）+ 轻音官方正版原曲搜索；彻底过滤念白、鬼畜、广播、DJ、伴奏、铃声、翻唱、恶搞词条及 `< 95s` 音频。<br>• **15 秒高清前奏**：音频缓冲扩大至 `1.6MB`，裁剪第 `2～17` 秒共 **15 秒**高清语音发送，限时 3 分钟。<br>• **双向模糊抢答**：自动剥离 `歌手 - 歌名` 前缀与“的”等助词，支持双向包含匹配（如《秋山澪-轻飘飘的时间》发 `轻飘飘时间` 即判定答对）。<br>• **奖励标准**：每题首答随机奖励 **1～5 🪙**（叠加当日运势 Buff）。 |
| **幸运轮盘**<br>(`roulette_game` / `lucky_wheel`) | `/轮盘`、`/抽奖`、`幸运轮盘 [1-10]` | 全员 | • 支持单抽及 **1～10 连抽**，带单人独立防刷屏冷却时间。<br>• 启用新版概率分布表，包含 **16% 概率免费触发“再来一次”**（不消耗金币与次数），中奖金币受当日运势 Buff 影响。 |
| **周末灯谜/猜谜**<br>(`weekend_riddle`) | `/猜谜`、`周末猜谜` | 全员 | • 周末定时/手动触发轻音与二次元主题灯谜，首答发放茶会金币奖励。 |
| **群管理工资**<br>(`group_admin`) | `/领工资`、`管理工资` | 群主 / 管理员 | • 群管理员每日可领取一次管理工资，随机发放 **1～20 🪙**。 |
| **跨端账号绑定**<br>(`qq_coin_api`) | `/绑定客户端`、`生成绑定码` | 全员 | • 生成 6 位一次性绑定码（有效期 10 分钟），供 Android / iOS / Switch 客户端绑定，打通多端金币与斗地主联机战绩。 |
| **资产与排行**<br>(`coin_leaderboard`) | `/金币`、`/钱包`、`/排行榜` | 全员 | • 查询当前金币余额、今日运势 Buff 百分比及本群金币富豪榜。 |
| **群管与门禁**<br>(`club_gatekeeper` & `anti_spam_repeat`) | 自动监听 | 系统后台 | • 入群审核与轻音部迎新播报、刷屏/复读机防刷拦截、每 15 日活动彩蛋（`movie_15th_bonus`）与群新闻播报（`group_engage_and_news`）。 |

### 2. 数据异常与防刷交互规范

* **在线接口容错**：所有外部音乐/榜单 API 返回结果强制经过 `isinstance(res, dict)` / `list` 类型校验，彻底杜绝因上游接口异常返回字符串导致的 `'str' object has no attribute 'get'` 崩溃。
* **缓存自愈机制**：发现无效曲目或解析异常时自动跳过并清理脏缓存条目，保证群聊游戏不卡死。

---

## 四、VPS 部署、运维与安全配置规范

### 1. 目录结构规范

```text
/opt/
├── qqbot/
│   ├── .env                         # 存放 <BOT_TOKEN>、<ADMIN_QQ>、<API_SECRET> 等敏感配置
│   ├── deploy_and_reset.sh          # 无损更新脚本（重启服务时保留当日签到与金币数据）
│   └── nonebot/
│       └── plugins/                 # 机器人业务插件目录
│           ├── kon_intro_quiz.py    # 15s前奏猜歌（1-5金币、净化曲库、双向模糊匹配）
│           ├── coins_and_remind.py  # 每日签到（20-50金币）与纯运气签
│           ├── fortune_buff.py      # 运势 Luck Buff 计算中枢
│           ├── roulette_game.py     # 幸运轮盘（1-10连抽、16%再来一次）
│           ├── group_admin.py       # 群管理每日工资（1-20金币）
│           └── qq_coin_api.py       # 跨端联机与金币互通 HTTP/WS 接口
└── htt-backend/
    ├── .env                         # 存放 <DB_URL>、<JWT_SECRET>、<VOICEPACK_CDN_KEY>
    └── app/                         # FastAPI + WebSocket 斗地主联机网关
```

### 2. 服务管理与无损更新标准

* **Systemd 服务托管**：
  * QQ 机器人服务：`systemctl status|restart qq-nonebot.service`（默认监听 `http://<BIND_IP>:18080`）。
  * 联机网关服务：`systemctl status|restart htt-lobby.service`（默认监听 `http://<BIND_IP>:<API_PORT>`）。
* **部署原则**：
  * 执行 `bash deploy_and_reset.sh` 更新代码时，严禁清空用户资产表与当日签到状态表；仅在曲库规则升级时清理临时音频/歌单缓存。
  * 所有敏感凭证统一通过 `.env` 加载，严禁硬编码进源码或提交至公开仓库。