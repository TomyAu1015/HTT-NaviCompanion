# HTT-NaviCompanion iOS ↔ Android 跨端功能对齐与同步清单

> **基准参考**：`KOnNaviCompanion/`（iOS 现代版） + `shared/FEATURE_SPEC.md` + `SPEC_PART2_CLIENTS.md`  
> **同步原则**：后续新增功能或修复缺陷时，优先在 `shared/FEATURE_SPEC.md` 与本表登记，再同步更新 `KOnNaviCompanion/` 与 `android/`，保持双端体验、数据结构与安全脱敏标准 1:1 对齐。

## 1. 模块对齐总表

| 功能模块 | iOS 基准实现 (`KOnNaviCompanion/`) | Android 对齐实现 (`android/`) | 同步状态 |
| :--- | :--- | :--- | :---: |
| **驾驶舱主界面 & 放大地图 HUD** | `ContentView.swift` (`ContentView` / `HTTSmoothMapView`) | `CockpitScreen.kt` + `OsmMapView.kt` | ✅ 已对齐 |
| **四大出行模式 & 骑行双子型** | `NavigationTravelMode` + 单车/电动单车双胶囊 | `NavigationTravelMode` + `CyclingVehicleType`（单车/电动单车） | ✅ 已对齐 |
| **驾车路线策略与车辆限行设置** | `RouteStrategyPreference` + `VehicleAndPlateSettingsSheetView` | `RouteStrategyPreference` + `VehicleAndRouteSheets.kt` | ✅ 已对齐 |
| **计划出发时间选择器** | `RouteDepartureTimePickerSheetView` | `IosParityNavigationSheets.kt` (`RouteDepartureTimePickerDialog`) | ✅ 已对齐 |
| **公交/地铁详细换乘 & 深圳地铁拓扑** | `InAppTransitPlanSheetView` + `szStationsDatabase` | `InAppTransitPlanDialog` + `MapAndRouteEngine.szStationsDatabase` | ✅ 已对齐 |
| **跨城高铁/航班时刻表** | `InAppTrainTicketScheduleSheetView` / `InAppFlightTicketScheduleSheetView` | `InAppTrainTicketScheduleDialog` / `InAppFlightTicketScheduleDialog` | ✅ 已对齐 |
| **出行服务聚合中心（打车/顺风车/票务/美食）** | `GaoDeLiveWebPortalSheetView` | `GaoDeLiveWebPortalDialog` | ✅ 已对齐 |
| **多车道引导 + 设施/红绿灯提醒** | `RoadLaneItem` + `ServiceAreaInfo` / `TollStationInfo` | `RoadLaneItem` + `currentRoadLanes` + `upcomingRoadFacility` | ✅ 已对齐 |
| **30 秒开箱自检卡（首次启动）** | `KOnCoreModules.swift` (`KOnSelfCheckSheetView`) | `IosParityNavigationSheets.kt` (`KOnSelfCheckDialog`) | ✅ 已对齐 |
| **局域网零服务器互传（18923 + 4位PIN）** | `KOnCoreModules.swift` (`KOnLanSyncServer`) | `KOnCoreModules.kt` (`KOnLanSyncServer`) + `CompanionSheets.kt` | ✅ 已对齐 |
| **黑匣子脱敏日志 + 100MB LRU 缓存** | `KOnDiagnostics` + `KOnAudioDiskCache` | `KOnDiagnostics` + `KOnAudioDiskCache`（支持一键清空） | ✅ 已对齐 |
| **`.httbackup` 备份导出与导入恢复** | `KOnAudioAndBackupKit.swift` (`KOnLocalBackupManager`) | `KOnCoreModules.kt` (`KOnLocalBackupManager`) + `CompanionSheets.kt` | ✅ 已对齐 |
| **三语语音拼接 + 自定义 ZIP 语音包导入** | `KOnVoiceStitcher.swift` (`importCustomVoicePack`) | `KOnVoiceStitcher.kt` (`importCustomVoicePack`) + `KOnPolyphoneNormalizer` | ✅ 已对齐 |
| **轻音音乐馆（网易云/酷狗/YT/本地导入）** | `KOnMusicManager.swift` | `KOnMusicManager.kt` + `CompanionSheets.kt` | ✅ 已对齐 |
| **放课后棋牌室（斗地主/麻将/拉密）** | `KOnDoudizhuManager` / `KOnMahjongManager` / `RummikubEngine` | `DoudizhuEngine.kt` / `MahjongEngine.kt` / `RummikubEngine.kt` | ✅ 已对齐 |
| **放课后派对（数字炸弹/谁是卧底/惩罚转盘）** | `KOnPartySheetView` | `NumberBombGameView.kt` + `UndercoverGameView.kt` + `KOnCreativeHubView.kt` | ✅ 已对齐 |
| **创意工坊（圣地巡礼/车队/排练室/游记/美食盲盒/天气/防坐过站）** | `KOnCreativeFeatures.swift` | `KOnCreativeHubView.kt` | ✅ 已对齐 |
| **AI 茶会（本地 GGUF + 云端多模型 + TTS）** | `KOnLocalLLMManager.swift` + `KOnAIChatSheetView.swift` | `LocalLLMManager.kt` + `LocalAIChatSheetDialog.kt` | ✅ 已对齐 |
| **桌面悬浮窗伴侣** | iOS 灵动岛 / CarPlay（平台专属） | `FloatingMascotService.kt`（Android 专属） | ✅ 平台特性 |

## 2. 后续双端同步开发约定

1. **安全配置统一**：后端域名统一走占位符 `<VPS_DOMAIN>`，不提交 `.jks` / `.p12` / `.env` / API Key 到公开仓库。
2. **数据与协议一致**：局域网互传端口固定 `18923` + 4 位 PIN，`.httbackup` 保持 `schemaVersion = 2`，导航滞回参数与色板遵循 `shared/design_tokens.json`。
3. **增量同步流程**：每次在一端新增功能或修复 Bug 时，同步更新本表的状态并在另一端补齐对应模块，保证两端版本始终齐头并进。
