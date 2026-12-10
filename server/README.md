# HTT-NaviCompanion 统一 WebSocket 联机中继服务 (`server/`)

本目录将原本散落在 VPS 端的 `/ddz` 中继服务正式纳入仓库版本控制，支持：
- **四端互通**：iOS 15+、Android、iOS 6–9 怀旧版、Nintendo Switch 自制版
- **车队同行 & 实时对讲机**：GPS 位置同步、实时语音流切片转发、Switch 后排点歌/加油互动
- **跨端棋牌室**：斗地主、广东红中麻将、拉密数字牌房号联机
- **显式回执与延迟检测**：`roomAck`（权威房间人数确认）+ `convoy_ping` / `convoy_pong`（毫秒级 RTT 检测）

## 快速部署
```bash
cd server
npm install
PORT=8765 npm start
```
配合 Nginx 反向代理至 `wss://<VPS_DOMAIN>/ddz` 即可在四端 App 中填写 `https://<VPS_DOMAIN>` 使用。
