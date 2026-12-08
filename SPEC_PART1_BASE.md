# HTT-NaviCompanion（放课后茶会伴侣）全量基础架构、功能逻辑与规范文档

> **项目名称**：`HTT-NaviCompanion` / `KOnNaviCompanion`（放课后茶会伴侣）  
> **Bundle Identifier**：`com.kon.navicompanion`  
> **当前版本**：`2.0.0`（`CFBundleShortVersionString = 2.0.0`，`CFBundleVersion = 1.0`）  
> **目标平台**：iOS 15.0+（SwiftUI + MapKit + CarPlay + CoreLocation + CoreBluetooth + MultipeerConnectivity，支持 TrollStore IPA 免签分发）  
> **跨平台配套端**：Android（v1.6.3）  
> **构建方式**：GitHub Actions（`.github/workflows/build-ipa.yml`）自动编译打包 TrollStore IPA

---

## 1. 早期基础架构与工程模块划分

项目以 2012 年日本 RWC 推出的《K-ON! 轻音部》限定版便携式导航仪 **RM-500HTT** 为设计原型与资源母体，采用“核心业务单例管理器 + SwiftUI 声明式视图 + MapKit 底层渲染桥接 + CarPlay 独立场景”的分层架构。

### 1.1 源码文件与职责矩阵

| 文件名 | 代码规模 / 职责定位 |
| :--- | :--- |
| `KOnNaviCompanionApp.swift` | `@main` 入口，协调 `PhoneSceneDelegate` 与 CarPlay `CPTemplateApplicationScene` 多场景生命周期 |
| `AudioPlayerManager.swift` | 全局核心引擎（`AudioPlayerManager` 单例 + `PlaceSearchEngine` + `CoordinateConverter` + `KOnDoudizhuManager`），负责定位与坐标纠偏、路线规划、公交/地铁拓扑计算、语音/立绘资源解码播放、及斗地主网络状态机 |
| `ContentView.swift` | 主界面与全弹窗交互层，包含 `HTTSmoothMapView`（`UIViewRepresentable` 包装 `MKMapView`）、`GaoDeArrowRouteRenderer`、导航浮窗、Apple Maps 1:1 路线 Sheet 及全部功能面板 |
| `CarPlaySceneDelegate.swift` | Apple CarPlay 车载模板实现，响应车载屏模板交互并与手机端实时同步车速、导航状态与角色语音播报 |
| `KOnMusicManager.swift` | 放课后茶会专属加密曲库播放器（`KOnMusicManager`、`KOnMusicLibraryView`、`KOnMusicMiniPlayerBar`、`AudioDocumentPicker`） |
| `KeyConfig.swift` | 资源解密密钥与基础配置常量 |
| `Info.plist` / `Entitlements.plist` | 应用权限描述、URL Schemes、后台模式（音频/定位）及 TrollStore 签名权限 |

---

## 2. 地图引擎、坐标体系与导航核心逻辑

### 2.1 多区域坐标系转换（`CoordinateConverter`）
为做到中国大陆、港澳台及全球区域与 **Apple Maps** 定位、路线和站点完全一致，底层内置 `CoordinateConverter`：
* **`isOutOfChina(_ coord: CLLocationCoordinate2D)`**：精准判断当前坐标是否位于中国大陆境内。
* **`wgs84ToGCJ02(_ coord: CLLocationCoordinate2D)`**：对大陆境内硬件 GPS（WGS-84）实时施加 GCJ-02 加密偏移，保证底图道路贴合、公交/地铁站距与 Apple Maps 完全一致；港澳台及海外直接保留 WGS-84。
* **`bd09ToGCJ02(lat:lon:)`**：兼容百度坐标系（BD-09）到 GCJ-02 的反解转换，用于外部 URL Scheme 或第三方分享坐标导入。

### 2.2 实时定位与防滞后策略
* `CLLocationManager` 强制配置为：
  * `desiredAccuracy = kCLLocationAccuracyBestForNavigation`
  * `distanceFilter = kCLDistanceFilterNone`（零距离过滤延迟，实时响应 GPS + Wi-Fi/基站混合定位）
* 启动导航与切换出发地时，主动调用 `requestLocation()` 刷新实时坐标，彻底解决跨城移动（如从深圳到广州番禺）后仍沿用旧城市缓存定位作为起点的问题。

### 2.3 地图渲染与搜索（`HTTSmoothMapView` & `PlaceSearchEngine`）
* **自定义路线渲染器**：`GaoDeArrowRouteRenderer` 在 `MKMapView` 上绘制带方向箭头的路线折线；`RouteTimeBubbleAnnotation` 在路线中段显示预计耗时气泡。
* **防卡顿与防闪退优化**：
  * `HTTSmoothMapView` 将自车头像（`VehicleAvatarAnnotation`）与路线箭头图像缓存（`lastAppliedArrowImage`），避免高频 `didUpdateLocations` 时重复重绘引发界面卡顿或闪退。
  * 原生拼音/中文搜索栏 `NativePinyinSearchBar` 配合 `PlaceSearchEngine` 执行增量地点检索，支持周边餐饮/商家、POI 点击逆地理编码与地址详情展示。
* **视角模式（`NavigationCameraMode`）**：支持跟随车头朝向旋转、2D/3D 俯仰角切换与全览缩略视角。

### 2.4 顶层四大出行模式与骑行双子型
顶层枚举 `NavigationTravelMode` 严格固定为 4 项：
1. **开车（`.driving`）**：
   * 支持车辆能源类型（`VehicleEnergyType`：燃油 / 纯电 / 混动）、车身与限行设置（`VehicleBodyType`）、路线避让选项（`DrivingAvoidanceOption`：避开拥堵 / 不走高速 / 避开收费）及策略偏好（`RouteStrategyPreference`）。
   * 实时显示车道引导（`RoadLaneItem`）、红绿灯倒计时相位（`TrafficLightPhase`）、沿途服务区（`ServiceAreaInfo`）、收费站（`TollStationInfo`）与道路事件/测速提醒（`RoadHazardKind` / `RoadHazardAnnotation`）。
2. **骑行（`.ebike`）**：
   * **初始默认车辆**：`CyclingVehicleType.bicycle`（**单车**）。
   * **Apple Maps 1:1 顶部双胶囊切换**：在路线选择面板（`bottomPreNavRouteSelectionCard` 与横屏 `landscapeCompactPreNavCard`）内紧邻 `[🚲 单车 ⌄]` 放置 **`[电动单车 ⌄]`**（`.electricScooter`）切换胶囊，二者提供符合实际骑行速度与禁行路段的差异化路线与耗时（如单车 `1小时54分钟` vs 电动单车 `1小时15分钟`）。
   * **Apple Maps 1:1 卡片细节**：展示 `建议路线` / `最快` / `最简单` 徽章，以及橙色提示 `! 路线在最接近目的地的道路上完结。可能需要步行。`。
3. **步行（`.walking`）**：全步行路径规划、转弯提示与到达前步行收尾引导。
4. **公交/地铁（`.transit`）**：
   * **数据结构**：`TransitPlanOption`（方案总览）与 `TransitStepItem`（分段步骤，区分 `.walk`、`.subway`、`.bus`、`.intercity`、`.train`、`.ferry`），支持排序策略（`TransitSortStrategy`）与载具筛选（`TransitVehicleMode`）。
   * **首段步行接驳**：准确计算从当前实时 GPS 到上车公交站/地铁站（`originBusItem` / `originMetroItem`）的步行距离与分钟数，并在地图绘制首段接驳路径。
   * **内置大湾区/深圳地铁高精度拓扑**：包含 `szMetroOrderedLines`（`1 / 2 / 3 / 4 / 5 / 6 / 7 / 9 / 10 / 11 / 14 号线`）及 `szStationsDatabase`（`StationCoord`），通过 `solveOrderedMetroLegOrTransfer` 求解最多 2 次换乘的精确站序、换乘步行耗时、出口标识（如 `G` 口）与线路色号胶囊。
   * **实时站距追踪条（`liveTransitStepGuidanceBar`）**：在进入 `inTransitVehicle` 阶段后，基于 GCJ-02 实时坐标计算到下一站与目标下车站的距离，动态高亮当前进度并触发下车提醒。
   * **跨城联运面板**：支持跨市/跨省检索时展示 `IntercityTrainBannerInfo`（高铁/火车/跨城航班），通过 `InAppTrainTicketScheduleSheetView` 与 `InAppFlightTicketScheduleSheetView` 在 App 内直接查看班次。

### 2.5 `UserDefaults` 状态持久化键名
| 键名 | 对应属性 | 默认/说明 |
| :--- | :--- | :--- |
| `kon_app_language` | `language` | 界面语言（`简体` / `繁體` / `EN`） |
| `kon_show_map_mode` | `showMapMode` | 舞台模式 / 地图模式开关 |
| `kon_is_map_enlarged` | `isMapEnlarged` | 地图放大/全览模式 |
| `kon_selected_travel_mode` | `travelMode` | 顶层出行模式（默认 `.driving`） |
| `kon_cycling_vehicle_type` | `cyclingVehicleType` | 骑行子类型（初始 `.bicycle` 单车） |

---

## 3. RM-500HTT 语音包、精灵立绘与加密曲库规范

### 3.1 语音包（`voice_assets.dat`）
* **来源**：提取自 RM-500HTT 原厂 `VOICE.DB`。
* **容量与结构**：共 **984 句** 5 位轻音少女原声语音（`VoiceEntry` / `MascotVoiceEntry`），包含转向引导、距离播报、超速提醒、到达目的地祝贺及斗地主出牌/抢地主互动语音。
* **播报机制**：支持按当前选定角色或全员轮换（`.all`）触发，兼容后台音频会话（`UIBackgroundModes: audio`）与 CarPlay 同步出声。

### 3.2 角色精灵与自车换装（`mascot_assets.dat`）
* **来源**：提取自 RM-500HTT `CONTENTS.DB2`～`CONTENTS.DB7`。
* **容量与结构**：
  * **144 帧角色动作精灵**（对应 `MascotActionState`：待机、行走、演奏、欢呼等状态动画）。
  * **189 帧导航自车图标与服装造型**（`RM500ArrowOutfit`），可在 `RM500AlbumAndOutfitSheetView` 中浏览相册立绘并切换地图自车图标（支持像素风无插值渲染 `.interpolation(.none)`）。

### 3.3 专属加密音乐库（`Music/` & `KOnMusicManager.swift`）
* **内置曲库**：包含 **27 首**《K-ON!》加密音频文件，由 `KOnMusicManager` 解密加载为 `KOnSongItem` 列表。
* **播放器功能**：支持按类别筛选（`MusicCategoryFilter`）、播放模式切换（`MusicPlayMode`：顺序 / 单曲循环 / 随机）、底部常驻迷你播控条（`KOnMusicMiniPlayerBar`）、曲库管理视图（`KOnMusicLibraryView`）以及通过 `AudioDocumentPicker` 导入本地音频。

---

## 4. 界面架构、角色设定与多语言本地化

### 4.1 角色体系（`CharacterFilter`）
系统定义 5 位主角与 1 个轮换模式：
* `.all`：轻音全员轮换
* `.yui`（`charId = 1`）：平泽唯
* `.mio`（`charId = 2`）：秋山澪
* `.ritsu`（`charId = 3`）：田井中律
* `.mugi`（`charId = 4`）：琴吹紬
* `.azusa`（`charId = 5`）：中野梓

### 4.2 视觉主题与界面弹窗路由（`ActiveModalSheet`）
* **主色板**：HTT 绯红 `RGB(0.78, 0.18, 0.22)`、HTT 金色 `RGB(0.88, 0.68, 0.24)`、奶油白 `RGB(0.99, 0.96, 0.90)`，搭配 Apple Maps 深色毛玻璃卡片。
* **全功能弹窗视图清单**：
  * `DestinationSearchSheetView`：目的地搜索、历史记录与周边 POI 检索
  * `InAppTransitPlanSheetView`：Apple Maps 1:1 公交/地铁详细换乘与站点折叠时间轴
  * `RouteDepartureTimePickerSheetView`：出发/到达时间滚轮选择器（`NativeSmoothWheelDatePicker`）
  * `VehicleAndPlateSettingsSheetView`：车辆动力、车牌限行与避让偏好设置
  * `SoundboardSheetView`：984 句原声语音试听板
  * `RM500AlbumAndOutfitSheetView`：RM-500HTT 原厂相册与自车立绘换装中心
  * `GaoDeLiveWebPortalSheetView`：原生内置服务聚合中心（聚合打车 `RideHailingCarTier`、顺风车 `HitchhikeOrderOption`、班次票务 `LiveTransportScheduleItem`、商家菜品 `DishItem`）
  * `AboutAndFeedbackSheetView` / `AboutAndFeedbackContentView`：关于与反馈页，内置 `AuthorQRCodeAssets` 与 `PhotoAlbumSaver`（一键保存二维码到系统相册）
  * `KOnDoudizhuSheetView`：放课后茶会 3 人斗地主完整大厅与横竖屏自适应牌桌

### 4.3 多语言、作者署名与社交渠道
* **三语实时切换（`AppLanguage`）**：`简体`（`zhHans`）、`繁體`（`zhHant`）、`EN`（`en`），所有文本通过 `tr(zhHans, zhHant, en)` 统一映射。
* **开发者署名**：简体中文显示 **`君殇`**，繁体中文与英文显示 **`Tomy`**。
* **官方反馈渠道（随工程内置二维码）**：
  * 抖音 / TikTok：`@不懂二次元的君殇`（ID：`363314224`）
  * 小红书：`小君殇`（ID：`638021380`）
  * Bilibili：`小君殇`（UID：`239899475`）
  * Instagram：`@tomy.au1015`
  * QQ 交流群：`186613694`

---

## 5. 放课后茶会斗地主（`KOnDoudizhuManager`）引擎与跨平台联机规范

### 5.1 牌局规则与牌型评估器
* **核心数据模型**：`DoudizhuSuit`、`DoudizhuCard`（3～15 对应 3～2，16 为小王，17 为大王）、`DoudizhuPlayerSeat`、`DoudizhuGamePhase`（`lobby` / `bidding` / `playing` / `roundOver`）。
* **牌型引擎（`DoudizhuHandEvaluator`）**：完整支持 `DoudizhuHandCategory`（单张、对子、三张、三带一、三带二、顺子、连对、飞机、飞机带翅膀、四带二、炸弹、王炸）及智能出牌提示（`findHints`）。
* **局制与辅助**：支持局数（3 / 5 / 10 / 无限局）、底分（50 / 100 / 200 / 500）、封顶倍数（16 / 32 / 64 / 不封顶）、回合倒计时（15 / 25 / 30 / 不限时）、剩余牌记牌器、以及 3 档 AI 自动补位。

### 5.2 四通道面对面免流秒连 + 在线服务器架构
统一使用 `DoudizhuNetPacket`（`Codable` JSON：`joinRequest`、`stateSync`、`bidAction`、`playCardsAction`、`passAction`、`chatVoiceAction`、`roomClosed`）：
1. **Apple `MCSession`（`serviceType = "kon-ddz"`）**：保留原生 iOS ↔ iOS 隔空蓝牙 + 点对点 Wi-Fi 发现与直连。
2. **UDP `47788` 广播与 `/24` 快扫探测**：向 `255.255.255.255`、局域网子网 `.255` 及 iOS 个人热点广播地址 `172.20.10.15` 发送房间信标，兼容 JSON 与 `KON_DDZ|...` 管道格式，实现 iOS ↔ 安卓自动互相发现。
3. **TCP `47789` + 内嵌 RFC-6455 WebSocket `47790`**：房主双端口监听（纯 Swift SHA-1 握手），客机点击房间卡片即可免输 IP 一键秒连。
4. **CoreBluetooth BLE 低功耗蓝牙**：Service UUID `0000DD70-0000-1000-8000-00805F9B34FB`（备选 `FFE0`），Char UUID `0000DD71-0000-1000-8000-00805F9B34FB`（备选 `FFE1`），支持无 Wi-Fi 环境下 180 字节自动分包重组直连。
5. **在线联机服务器（`wss://<VPS_DOMAIN>/ddz`）**：配套 `kon_ddz_server.py` 与 `deploy_kon_ddz_server.sh`，监听 `47790` 端口并通过 Nginx `/ddz` 反代提供异地跨网联机。

---

## 6. 系统权限与已排查的待修复缺陷清单

### 6.1 `Info.plist` 关键配置
* **定位**：`NSLocationWhenInUseUsageDescription`、`NSLocationAlwaysAndWhenInUseUsageDescription`、`UIBackgroundModes: [audio, location]`
* **本地网络与 Bonjour**：`NSLocalNetworkUsageDescription`、`NSBonjourServices: [_kon-ddz._tcp, _kon-ddz._udp]`
* **蓝牙**：`NSBluetoothAlwaysUsageDescription`、`NSBluetoothPeripheralUsageDescription`
* **相册与文件共享**：`NSPhotoLibraryAddUsageDescription`、`UIFileSharingEnabled`、`LSSupportsOpeningDocumentsInPlace`

### 6.2 已知待优化缺陷（静态代码审计结果）
1. **缺少 ATS 例外配置**：`Info.plist` 需补充 `NSAppTransportSecurity`（`NSAllowsLocalNetworking` / `NSAllowsArbitraryLoads`），避免 iOS 拦截 `ws://` 明文连接。
2. **同昵称座位冲突**：若多台设备使用相同默认昵称，`.stateSync` 按昵称匹配 `mySeatIndex` 会撞号，建议为 `peerDisplayName` 增加短随机后缀。
3. **在线模式客机误触发牌**：需限制仅 `mySeatIndex == 0` 的房主在联机状态下可触发发牌，并在离房时彻底清空 `connectedPeerNames`。
4. **残余强制解包风险**：`ContentView.swift`（第 393、693 行 `snappedRouteHeading!`）及 `AudioPlayerManager.swift`（第 8595、8600、8605 行 `originBusItem!`、`originMetroItem!`、`destMetroItem!`）需改为安全可选绑定。
5. **单文件体量过大**：`AudioPlayerManager.swift`（14,979 行）与 `ContentView.swift`（10,474 行）建议后续按模块拆分为独立 Swift 文件以降低 Xcode 类型推断编译耗时。
