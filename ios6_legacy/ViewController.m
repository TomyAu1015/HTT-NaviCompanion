#import "ViewController.h"
#import <AudioToolbox/AudioToolbox.h>
#import <objc/message.h>

@interface ViewController ()
@property (nonatomic, retain) UIWebView *webView;
@property (nonatomic, retain) CLLocationManager *locationManager;
@property (nonatomic, retain) id speechSynthesizer;
@property (nonatomic, retain) AVAudioPlayer *musicPlayer;
@property (nonatomic, retain) AVAudioPlayer *voicePlayer;
@property (nonatomic, retain) NSArray *musicList;
@property (nonatomic, assign) NSUInteger musicPayloadOffset;
@property (nonatomic, copy) NSString *musicDatPath;
@property (nonatomic, retain) NSDictionary *voiceManifest;
@property (nonatomic, retain) NSTimer *musicTimer;
// Dynamic MultipeerConnectivity (iOS 7-9 only; nil & disabled automatically on iOS 6)
@property (nonatomic, assign) BOOL p2pSupported;
@property (nonatomic, retain) id mcPeerID;
@property (nonatomic, retain) id mcSession;
@property (nonatomic, retain) id mcAdvertiser;
@property (nonatomic, retain) id mcBrowser;
@end

@implementation ViewController

- (void)dealloc {
    [self stopP2P];
    [_musicTimer invalidate];
    [_musicTimer release];
    _webView.delegate = nil;
    [_webView release];
    _locationManager.delegate = nil;
    [_locationManager release];
    [_speechSynthesizer release];
    _musicPlayer.delegate = nil;
    [_musicPlayer release];
    [_voicePlayer release];
    [_musicList release];
    [_musicDatPath release];
    [_voiceManifest release];
    [super dealloc];
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor colorWithRed:0.12 green:0.10 blue:0.09 alpha:1.0];

    // Auto-detect iOS 7-9 MultipeerConnectivity support (iOS 6 automatically sets NO)
    float sysVer = [[[UIDevice currentDevice] systemVersion] floatValue];
    self.p2pSupported = (sysVer >= 7.0f && NSClassFromString(@"MCSession") != nil && NSClassFromString(@"MCPeerID") != nil);

    AVAudioSession *session = [AVAudioSession sharedInstance];
    [session setCategory:AVAudioSessionCategoryPlayback error:nil];
    [session setActive:YES error:nil];

    CGFloat topPad = (sysVer >= 7.0f) ? 20.0f : 0.0f;
    CGRect frame = self.view.bounds;
    frame.origin.y = topPad;
    frame.size.height -= topPad;

    self.webView = [[[UIWebView alloc] initWithFrame:frame] autorelease];
    self.webView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.webView.delegate = self;
    self.webView.backgroundColor = self.view.backgroundColor;
    self.webView.opaque = NO;
    if ([self.webView respondsToSelector:@selector(scrollView)]) {
        self.webView.scrollView.bounces = NO;
    }
    [self.view addSubview:self.webView];

    [self loadMusicContainerIndex];
    [self loadVoiceManifest];

    NSString *htmlPath = [[NSBundle mainBundle] pathForResource:@"index" ofType:@"html" inDirectory:@"www"];
    if (htmlPath) {
        NSURL *url = [NSURL fileURLWithPath:htmlPath];
        [self.webView loadRequest:[NSURLRequest requestWithURL:url]];
    }

    [self setupLocation];
    self.musicTimer = [NSTimer scheduledTimerWithTimeInterval:1.0 target:self selector:@selector(tickMusicProgress) userInfo:nil repeats:YES];
}

- (void)evalJS:(NSString *)js {
    if ([NSThread isMainThread]) {
        [self.webView stringByEvaluatingJavaScriptFromString:js];
    } else {
        dispatch_async(dispatch_get_main_queue(), ^{
            [self.webView stringByEvaluatingJavaScriptFromString:js];
        });
    }
}

#pragma mark - Dynamic MultipeerConnectivity P2P (iOS 7-9 Only)
- (void)stopP2P {
    if (self.mcAdvertiser) {
        [self.mcAdvertiser performSelector:@selector(stopAdvertisingPeer)];
        self.mcAdvertiser = nil;
    }
    if (self.mcBrowser) {
        [self.mcBrowser performSelector:@selector(stopBrowsingForPeers)];
        self.mcBrowser = nil;
    }
    if (self.mcSession) {
        [self.mcSession performSelector:@selector(disconnect)];
        self.mcSession = nil;
    }
    self.mcPeerID = nil;
}

- (void)startP2PWithMode:(NSString *)mode service:(NSString *)serviceType nick:(NSString *)nick room:(NSString *)roomCode {
    if (!self.p2pSupported) {
        [self evalJS:@"if(window.onP2PStatus){window.onP2PStatus('当前为 iOS 6 系统，已自动隐藏近场 P2P，请使用公网联机');}"];
        return;
    }
    [self stopP2P];
    Class peerCls = NSClassFromString(@"MCPeerID");
    Class sessCls = NSClassFromString(@"MCSession");
    Class advCls = NSClassFromString(@"MCNearbyServiceAdvertiser");
    Class brwCls = NSClassFromString(@"MCNearbyServiceBrowser");
    if (!peerCls || !sessCls || !advCls || !brwCls) return;

    NSString *dispName = (nick && nick.length > 0) ? nick : [[UIDevice currentDevice] name];
    self.mcPeerID = [[peerCls alloc] performSelector:@selector(initWithDisplayName:) withObject:dispName];
    [self.mcPeerID autorelease];

    // MCSession(peer:securityIdentity:encryptionPreference:) -> encryptionPreference = 0 (MCEncryptionOptional)
    id sess = ((id (*)(id, SEL, id, id, NSInteger))objc_msgSend)([sessCls alloc], @selector(initWithPeer:securityIdentity:encryptionPreference:), self.mcPeerID, nil, 0);
    self.mcSession = [sess autorelease];
    [self.mcSession performSelector:@selector(setDelegate:) withObject:self];

    NSString *svc = (serviceType && serviceType.length > 0) ? serviceType : @"kon-ddz";
    if ([mode isEqualToString:@"host"]) {
        NSDictionary *info = [NSDictionary dictionaryWithObjectsAndKeys:(roomCode ? roomCode : @"1001"), @"code", dispName, @"host", nil];
        id adv = ((id (*)(id, SEL, id, id, id))objc_msgSend)([advCls alloc], @selector(initWithPeer:discoveryInfo:serviceType:), self.mcPeerID, info, svc);
        self.mcAdvertiser = [adv autorelease];
        [self.mcAdvertiser performSelector:@selector(setDelegate:) withObject:self];
        [self.mcAdvertiser performSelector:@selector(startAdvertisingPeer)];
        [self evalJS:[NSString stringWithFormat:@"if(window.onP2PStatus){window.onP2PStatus('📡 已开启 iOS7-9 近场 P2P 建房 (%@) 等待附近设备加入...');}", svc]];
    } else {
        id brw = ((id (*)(id, SEL, id, id))objc_msgSend)([brwCls alloc], @selector(initWithPeer:serviceType:), self.mcPeerID, svc);
        self.mcBrowser = [brw autorelease];
        [self.mcBrowser performSelector:@selector(setDelegate:) withObject:self];
        [self.mcBrowser performSelector:@selector(startBrowsingForPeers)];
        [self evalJS:[NSString stringWithFormat:@"if(window.onP2PStatus){window.onP2PStatus('🔍 正在搜索附近 %@ P2P 房间...');}", svc]];
    }
}

- (void)sendP2PText:(NSString *)jsonText {
    if (!self.p2pSupported || !self.mcSession || !jsonText) return;
    NSArray *peers = [self.mcSession performSelector:@selector(connectedPeers)];
    if (!peers || peers.count == 0) return;
    NSData *data = [jsonText dataUsingEncoding:NSUTF8StringEncoding];
    NSError *err = nil;
    // sendData:toPeers:withMode:error: (mode 0 = MCSessionSendDataReliable)
    ((BOOL (*)(id, SEL, id, id, NSInteger, NSError **))objc_msgSend)(self.mcSession, @selector(sendData:toPeers:withMode:error:), data, peers, 0, &err);
}

// MCNearbyServiceAdvertiserDelegate
- (void)advertiser:(id)advertiser didReceiveInvitationFromPeer:(id)peerID withContext:(NSData *)context invitationHandler:(void (^)(BOOL, id))invitationHandler {
    if (invitationHandler && self.mcSession) {
        invitationHandler(YES, self.mcSession);
    }
}

// MCNearbyServiceBrowserDelegate
- (void)browser:(id)browser foundPeer:(id)peerID withDiscoveryInfo:(NSDictionary *)info {
    if (self.mcBrowser && self.mcSession && peerID) {
        ((void (*)(id, SEL, id, id, id, NSTimeInterval))objc_msgSend)(self.mcBrowser, @selector(invitePeer:toSession:withContext:timeout:), peerID, self.mcSession, nil, 15.0);
        NSString *pName = [peerID performSelector:@selector(displayName)];
        [self evalJS:[NSString stringWithFormat:@"if(window.onP2PStatus){window.onP2PStatus('🤝 发现附近主机「%@」，正在连接...');}", pName ? pName : @"设备"]];
    }
}

- (void)browser:(id)browser lostPeer:(id)peerID {}

// MCSessionDelegate
- (void)session:(id)session peer:(id)peerID didChangeState:(NSInteger)state {
    NSString *pName = [peerID performSelector:@selector(displayName)];
    if (state == 2) { // MCSessionStateConnected
        [self evalJS:[NSString stringWithFormat:@"if(window.onP2PStatus){window.onP2PStatus('✅ P2P 已连上「%@」！可直接收发牌局指令');}", pName ? pName : @"设备"]];
    } else if (state == 0) {
        [self evalJS:@"if(window.onP2PStatus){window.onP2PStatus('⚠️ P2P 连接已断开');}"];
    }
}

- (void)session:(id)session didReceiveData:(NSData *)data fromPeer:(id)peerID {
    if (!data) return;
    NSString *txt = [[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] autorelease];
    if (!txt) return;
    NSData *jArr = [NSJSONSerialization dataWithJSONObject:[NSArray arrayWithObject:txt] options:0 error:nil];
    NSString *jStr = jArr ? [[[NSString alloc] initWithData:jArr encoding:NSUTF8StringEncoding] autorelease] : @"[""]";
    [self evalJS:[NSString stringWithFormat:@"if(window.onP2PMessage){window.onP2PMessage((%@)[0]);}", jStr]];
}

- (void)session:(id)session didReceiveStream:(NSInputStream *)stream withName:(NSString *)streamName fromPeer:(id)peerID {}
- (void)session:(id)session didStartReceivingResourceWithName:(NSString *)resourceName fromPeer:(id)peerID withProgress:(NSProgress *)progress {}
- (void)session:(id)session didFinishReceivingResourceWithName:(NSString *)resourceName fromPeer:(id)peerID atURL:(NSURL *)localURL withError:(NSError *)error {}

#pragma mark - Music Container (music_assets.dat)
- (void)loadMusicContainerIndex {
    NSString *path = [[NSBundle mainBundle] pathForResource:@"music_assets" ofType:@"dat"];
    if (!path) return;
    NSFileHandle *fh = [NSFileHandle fileHandleForReadingAtPath:path];
    if (!fh) return;
    NSData *hdrData = [fh readDataOfLength:16384];
    [fh closeFile];
    if (!hdrData || hdrData.length < 32) return;

    NSString *prefix = @"KON_ENC_MUSIC_V1\n";
    NSData *prefixData = [prefix dataUsingEncoding:NSUTF8StringEncoding];
    if (hdrData.length < prefixData.length || ![[hdrData subdataWithRange:NSMakeRange(0, prefixData.length)] isEqualToData:prefixData]) {
        return;
    }
    NSData *markerData = [@"\nHEADER_END\n" dataUsingEncoding:NSUTF8StringEncoding];
    NSRange markerRange = [hdrData rangeOfData:markerData options:0 range:NSMakeRange(prefixData.length, hdrData.length - prefixData.length)];
    if (markerRange.location == NSNotFound) return;

    NSData *jsonData = [hdrData subdataWithRange:NSMakeRange(prefixData.length, markerRange.location - prefixData.length)];
    id parsed = [NSJSONSerialization JSONObjectWithData:jsonData options:0 error:nil];
    if ([parsed isKindOfClass:[NSArray class]]) {
        self.musicList = (NSArray *)parsed;
        self.musicPayloadOffset = markerRange.location + markerRange.length;
        self.musicDatPath = path;
    }
}

- (void)pushInitStateToWeb {
    NSMutableArray *titles = [NSMutableArray array];
    for (NSDictionary *item in self.musicList) {
        NSString *fname = [item objectForKey:@"filename"];
        if (fname) [titles addObject:fname];
    }
    NSData *jData = [NSJSONSerialization dataWithJSONObject:titles options:0 error:nil];
    NSString *jStr = jData ? [[[NSString alloc] initWithData:jData encoding:NSUTF8StringEncoding] autorelease] : @"[]";

    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    NSString *apiKey = [ud stringForKey:@"htt_ai_key"] ? [ud stringForKey:@"htt_ai_key"] : @"";
    NSString *provider = [ud stringForKey:@"htt_ai_provider"] ? [ud stringForKey:@"htt_ai_provider"] : @"siliconflow";
    NSString *model = [ud stringForKey:@"htt_ai_model"] ? [ud stringForKey:@"htt_ai_model"] : @"deepseek-ai/DeepSeek-V3";
    NSString *sysVer = [[UIDevice currentDevice] systemVersion];
    NSDictionary *cfg = [NSDictionary dictionaryWithObjectsAndKeys:
                         apiKey, @"key",
                         provider, @"provider",
                         model, @"model",
                         [NSNumber numberWithBool:self.p2pSupported], @"p2pSupported",
                         (sysVer ? sysVer : @"6.0"), @"iosVersion",
                         nil];
    NSData *cData = [NSJSONSerialization dataWithJSONObject:cfg options:0 error:nil];
    NSString *cStr = cData ? [[[NSString alloc] initWithData:cData encoding:NSUTF8StringEncoding] autorelease] : @"{}";

    NSString *js = [NSString stringWithFormat:@"if(window.onNativeInit){window.onNativeInit(%@, %@);}", jStr, cStr];
    [self evalJS:js];
}

- (void)playMusicAtIndex:(NSInteger)idx {
    if (!self.musicList || idx < 0 || idx >= (NSInteger)self.musicList.count || !self.musicDatPath) {
        [self evalJS:@"if(window.onMusicState){window.onMusicState(-1, false, 0, 0, '曲库未加载');}"];
        return;
    }
    NSDictionary *item = [self.musicList objectAtIndex:idx];
    unsigned long long off = [[item objectForKey:@"offset"] unsignedLongLongValue];
    NSUInteger len = [[item objectForKey:@"length"] unsignedIntegerValue];
    NSString *fname = [item objectForKey:@"filename"];

    NSFileHandle *fh = [NSFileHandle fileHandleForReadingAtPath:self.musicDatPath];
    if (!fh) return;
    [fh seekToFileOffset:(self.musicPayloadOffset + off)];
    NSData *encData = [fh readDataOfLength:len];
    [fh closeFile];
    if (!encData || encData.length == 0) return;

    NSMutableData *decData = [NSMutableData dataWithData:encData];
    uint8_t *bytes = (uint8_t *)[decData mutableBytes];
    const char *keyStr = "K-On!AfterSchoolTeaTimeNavi2026";
    NSUInteger keyLen = strlen(keyStr);
    NSUInteger kIdx = 0;
    for (NSUInteger i = 0; i < decData.length; i++) {
        bytes[i] ^= (uint8_t)keyStr[kIdx];
        kIdx++;
        if (kIdx >= keyLen) kIdx = 0;
    }

    NSString *ext = [fname pathExtension];
    if (!ext || ext.length == 0) ext = @"mp3";
    NSString *tmpPath = [NSTemporaryDirectory() stringByAppendingPathComponent:[NSString stringWithFormat:@"kon_play.%@", ext]];
    [decData writeToFile:tmpPath atomically:YES];

    if (self.musicPlayer) {
        self.musicPlayer.delegate = nil;
        [self.musicPlayer stop];
        self.musicPlayer = nil;
    }
    NSError *err = nil;
    self.musicPlayer = [[[AVAudioPlayer alloc] initWithContentsOfURL:[NSURL fileURLWithPath:tmpPath] error:&err] autorelease];
    if (self.musicPlayer && !err) {
        self.musicPlayer.delegate = self;
        [self.musicPlayer prepareToPlay];
        [self.musicPlayer play];
        NSString *js = [NSString stringWithFormat:@"if(window.onMusicState){window.onMusicState(%ld, true, 0, %.0f, '');}",
                        (long)idx, self.musicPlayer.duration];
        [self evalJS:js];
    } else {
        [self evalJS:@"if(window.onMusicState){window.onMusicState(-1, false, 0, 0, '音频解码失败');}"];
    }
}

- (void)toggleMusicPause {
    if (!self.musicPlayer) return;
    if (self.musicPlayer.isPlaying) {
        [self.musicPlayer pause];
        [self evalJS:@"if(window.onMusicPaused){window.onMusicPaused(true);}"];
    } else {
        [self.musicPlayer play];
        [self evalJS:@"if(window.onMusicPaused){window.onMusicPaused(false);}"];
    }
}

- (void)tickMusicProgress {
    if (self.musicPlayer && self.musicPlayer.isPlaying) {
        NSString *js = [NSString stringWithFormat:@"if(window.onMusicProgress){window.onMusicProgress(%.0f, %.0f);}",
                        self.musicPlayer.currentTime, self.musicPlayer.duration];
        [self evalJS:js];
    }
}

- (void)audioPlayerDidFinishPlaying:(AVAudioPlayer *)player successfully:(BOOL)flag {
    if (player == self.musicPlayer) {
        [self evalJS:@"if(window.onMusicEnded){window.onMusicEnded();}"];
    }
}

#pragma mark - Voices
- (void)loadVoiceManifest {
    NSString *mPath = [[NSBundle mainBundle] pathForResource:@"manifest" ofType:@"json" inDirectory:@"voices"];
    if (!mPath) return;
    NSData *d = [NSData dataWithContentsOfFile:mPath];
    if (!d) return;
    id obj = [NSJSONSerialization JSONObjectWithData:d options:0 error:nil];
    if ([obj isKindOfClass:[NSDictionary class]]) {
        self.voiceManifest = (NSDictionary *)obj;
    }
}

- (void)playCharVoice:(NSInteger)charId {
    NSString *key = [NSString stringWithFormat:@"char_%ld", (long)charId];
    NSArray *files = [self.voiceManifest objectForKey:key];
    if (files && files.count > 0) {
        static NSUInteger sCharIdx = 0;
        NSUInteger idx = sCharIdx++;
        while (idx >= files.count) idx -= files.count;
        sCharIdx = idx + 1;
        [self playBundledVoiceFile:[files objectAtIndex:idx]];
    } else {
        AudioServicesPlaySystemSound(1104);
    }
}

- (void)playTipVoice {
    NSArray *files = [self.voiceManifest objectForKey:@"tips"];
    if (files && files.count > 0) {
        static NSUInteger sTipIdx = 0;
        NSUInteger idx = sTipIdx++;
        while (idx >= files.count) idx -= files.count;
        sTipIdx = idx + 1;
        [self playBundledVoiceFile:[files objectAtIndex:idx]];
    } else {
        AudioServicesPlaySystemSound(1104);
    }
}

- (void)playBundledVoiceFile:(NSString *)fname {
    NSString *baseName = [fname stringByDeletingPathExtension];
    NSString *ext = [fname pathExtension];
    NSString *path = [[NSBundle mainBundle] pathForResource:baseName ofType:ext inDirectory:@"voices"];
    if (!path) return;
    if (self.voicePlayer) {
        [self.voicePlayer stop];
        self.voicePlayer = nil;
    }
    self.voicePlayer = [[[AVAudioPlayer alloc] initWithContentsOfURL:[NSURL fileURLWithPath:path] error:nil] autorelease];
    if (self.voicePlayer) {
        self.voicePlayer.volume = 1.0;
        [self.voicePlayer prepareToPlay];
        [self.voicePlayer play];
    }
}

#pragma mark - Cloud Tea-Party AI
- (void)handleCloudAIChat:(NSDictionary *)params {
    NSString *prompt = [params objectForKey:@"prompt"] ? [params objectForKey:@"prompt"] : @"";
    NSString *persona = [params objectForKey:@"persona"] ? [params objectForKey:@"persona"] : @"平泽唯";
    NSString *apiKey = [params objectForKey:@"key"] ? [params objectForKey:@"key"] : @"";
    NSString *provider = [params objectForKey:@"provider"] ? [params objectForKey:@"provider"] : @"siliconflow";
    NSString *model = [params objectForKey:@"model"] ? [params objectForKey:@"model"] : @"deepseek-ai/DeepSeek-V3";

    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    if (apiKey.length > 0) [ud setObject:apiKey forKey:@"htt_ai_key"];
    if (provider.length > 0) [ud setObject:provider forKey:@"htt_ai_provider"];
    if (model.length > 0) [ud setObject:model forKey:@"htt_ai_model"];
    [ud synchronize];

    if (apiKey.length == 0) {
        [self evalJS:@"if(window.onCloudAIReply){window.onCloudAIReply(false, '请先在上方输入云端 API Key（支持硅基流动 / DeepSeek / OpenAI 兼容接口）');}"];
        return;
    }

    NSString *endpoint = @"https://api.siliconflow.cn/v1/chat/completions";
    if ([provider isEqualToString:@"deepseek"]) {
        endpoint = @"https://api.deepseek.com/v1/chat/completions";
        if (model.length == 0 || [model rangeOfString:@"/"].location != NSNotFound) model = @"deepseek-chat";
    } else if ([provider isEqualToString:@"openai"]) {
        endpoint = @"https://api.openai.com/v1/chat/completions";
        if (model.length == 0 || [model rangeOfString:@"/"].location != NSNotFound) model = @"gpt-4o-mini";
    }

    NSString *sysPrompt = [NSString stringWithFormat:@"你是《轻音少女》放课后茶会成员「%@」。请用温柔可爱、简短自然的中文口吻和车友/部员聊天（每次回复不超过80字）。", persona];
    NSDictionary *bodyObj = [NSDictionary dictionaryWithObjectsAndKeys:
        model, @"model",
        [NSArray arrayWithObjects:
            [NSDictionary dictionaryWithObjectsAndKeys:@"system", @"role", sysPrompt, @"content", nil],
            [NSDictionary dictionaryWithObjectsAndKeys:@"user", @"role", prompt, @"content", nil],
            nil], @"messages",
        [NSNumber numberWithDouble:0.7], @"temperature",
        [NSNumber numberWithInt:200], @"max_tokens",
        nil];
    NSData *bodyData = [NSJSONSerialization dataWithJSONObject:bodyObj options:0 error:nil];

    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:endpoint]
                                                       cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                   timeoutInterval:20.0];
    [req setHTTPMethod:@"POST"];
    [req setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    [req setValue:[NSString stringWithFormat:@"Bearer %@", apiKey] forHTTPHeaderField:@"Authorization"];
    [req setHTTPBody:bodyData];

    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *connErr) {
        if (connErr || !data) {
            NSString *errMsg = connErr ? connErr.localizedDescription : @"网络请求超时";
            NSData *eData = [NSJSONSerialization dataWithJSONObject:[NSArray arrayWithObject:errMsg] options:0 error:nil];
            NSString *eArr = eData ? [[[NSString alloc] initWithData:eData encoding:NSUTF8StringEncoding] autorelease] : @"[\"请求失败\"]";
            [self evalJS:[NSString stringWithFormat:@"if(window.onCloudAIReply){window.onCloudAIReply(false, (%@)[0]);}", eArr]];
            return;
        }
        NSDictionary *resObj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        NSArray *choices = [resObj objectForKey:@"choices"];
        NSString *reply = nil;
        if ([choices isKindOfClass:[NSArray class]] && choices.count > 0) {
            NSDictionary *msg = [[choices objectAtIndex:0] objectForKey:@"message"];
            reply = [msg objectForKey:@"content"];
        }
        if (!reply) {
            NSDictionary *errObj = [resObj objectForKey:@"error"];
            NSString *eMsg = [errObj objectForKey:@"message"] ? [errObj objectForKey:@"message"] : @"云端接口返回异常，请核对 Key 或模型名";
            NSData *eData = [NSJSONSerialization dataWithJSONObject:[NSArray arrayWithObject:eMsg] options:0 error:nil];
            NSString *eArr = eData ? [[[NSString alloc] initWithData:eData encoding:NSUTF8StringEncoding] autorelease] : @"[\"返回异常\"]";
            [self evalJS:[NSString stringWithFormat:@"if(window.onCloudAIReply){window.onCloudAIReply(false, (%@)[0]);}", eArr]];
            return;
        }
        NSData *rData = [NSJSONSerialization dataWithJSONObject:[NSArray arrayWithObject:reply] options:0 error:nil];
        NSString *rArr = rData ? [[[NSString alloc] initWithData:rData encoding:NSUTF8StringEncoding] autorelease] : @"[\"\"]";
        [self evalJS:[NSString stringWithFormat:@"if(window.onCloudAIReply){window.onCloudAIReply(true, (%@)[0]);}", rArr]];
    }];
}

#pragma mark - Location
- (void)setupLocation {
    self.locationManager = [[[CLLocationManager alloc] init] autorelease];
    self.locationManager.delegate = self;
    self.locationManager.desiredAccuracy = kCLLocationAccuracyBestForNavigation;
    if ([self.locationManager respondsToSelector:@selector(requestWhenInUseAuthorization)]) {
        [self.locationManager performSelector:@selector(requestWhenInUseAuthorization)];
    }
    [self.locationManager startUpdatingLocation];
}

- (void)locationManager:(CLLocationManager *)manager didUpdateLocations:(NSArray *)locations {
    CLLocation *loc = [locations lastObject];
    if (!loc) return;
    double speedKmh = loc.speed >= 0 ? (loc.speed * 3.6) : 0.0;
    double course = loc.course >= 0 ? loc.course : 0.0;
    NSString *js = [NSString stringWithFormat:@"if(window.onNativeLocation){window.onNativeLocation(%.6f, %.6f, %.1f, %.1f, %.1f);}",
                    loc.coordinate.latitude, loc.coordinate.longitude, speedKmh, course, loc.horizontalAccuracy];
    [self evalJS:js];
}

- (void)locationManager:(CLLocationManager *)manager didUpdateToLocation:(CLLocation *)newLocation fromLocation:(CLLocation *)oldLocation {
    if (newLocation) {
        [self locationManager:manager didUpdateLocations:[NSArray arrayWithObject:newLocation]];
    }
}

#pragma mark - WebView Bridge
- (void)webViewDidFinishLoad:(UIWebView *)webView {
    [self pushInitStateToWeb];
}

- (BOOL)webView:(UIWebView *)webView shouldStartLoadWithRequest:(NSURLRequest *)request navigationType:(UIWebViewNavigationType)navigationType {
    NSURL *url = request.URL;
    if ([[url scheme] isEqualToString:@"httlegacy"]) {
        NSString *host = [url host];
        NSString *query = url.query ? url.query : @"";
        if ([host isEqualToString:@"beep"]) {
            AudioServicesPlaySystemSound(1104);
        } else if ([host isEqualToString:@"charvoice"]) {
            NSInteger cid = [[query stringByReplacingOccurrencesOfString:@"id=" withString:@""] integerValue];
            [self playCharVoice:cid];
        } else if ([host isEqualToString:@"tipvoice"]) {
            [self playTipVoice];
        } else if ([host isEqualToString:@"playmusic"]) {
            NSInteger idx = [[query stringByReplacingOccurrencesOfString:@"idx=" withString:@""] integerValue];
            [self playMusicAtIndex:idx];
        } else if ([host isEqualToString:@"togglemusic"]) {
            [self toggleMusicPause];
        } else if ([host isEqualToString:@"p2pstart"]) {
            NSString *rawJson = [query stringByReplacingOccurrencesOfString:@"payload=" withString:@""];
            rawJson = [rawJson stringByReplacingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
            NSData *jd = [rawJson dataUsingEncoding:NSUTF8StringEncoding];
            NSDictionary *p = jd ? [NSJSONSerialization JSONObjectWithData:jd options:0 error:nil] : nil;
            if ([p isKindOfClass:[NSDictionary class]]) {
                [self startP2PWithMode:[p objectForKey:@"mode"] service:[p objectForKey:@"service"] nick:[p objectForKey:@"nick"] room:[p objectForKey:@"room"]];
            }
        } else if ([host isEqualToString:@"p2pstop"]) {
            [self stopP2P];
        } else if ([host isEqualToString:@"p2psend"]) {
            NSString *rawJson = [query stringByReplacingOccurrencesOfString:@"payload=" withString:@""];
            rawJson = [rawJson stringByReplacingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
            [self sendP2PText:rawJson];
        } else if ([host isEqualToString:@"aichat"]) {
            NSString *rawJson = [query stringByReplacingOccurrencesOfString:@"payload=" withString:@""];
            rawJson = [rawJson stringByReplacingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
            NSData *jd = [rawJson dataUsingEncoding:NSUTF8StringEncoding];
            NSDictionary *params = jd ? [NSJSONSerialization JSONObjectWithData:jd options:0 error:nil] : nil;
            if ([params isKindOfClass:[NSDictionary class]]) {
                [self handleCloudAIChat:params];
            }
        }
        return NO;
    }
    return YES;
}

@end
