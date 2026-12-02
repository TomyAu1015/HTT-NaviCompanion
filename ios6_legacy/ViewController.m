#import "ViewController.h"
#import <AudioToolbox/AudioToolbox.h>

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
@end

@implementation ViewController

- (void)dealloc {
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

    // Configure audio session for background/lock-screen music playback (iOS 6+)
    AVAudioSession *session = [AVAudioSession sharedInstance];
    [session setCategory:AVAudioSessionCategoryPlayback error:nil];
    [session setActive:YES error:nil];

    CGFloat topPad = 0.0;
    if ([[[UIDevice currentDevice] systemVersion] floatValue] >= 7.0) {
        topPad = 20.0;
    }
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
    NSDictionary *cfg = [NSDictionary dictionaryWithObjectsAndKeys:apiKey, @"key", provider, @"provider", model, @"model", nil];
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

#pragma mark - Voices (Bundled Mascot & Tip MP3s)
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
        NSString *fname = [files objectAtIndex:idx];
        [self playBundledVoiceFile:fname];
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
        NSString *fname = [files objectAtIndex:idx];
        [self playBundledVoiceFile:fname];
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

#pragma mark - Cloud Tea-Party AI (NSURLConnection HTTPS Bridge)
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
        } else if ([host isEqualToString:@"aichat"]) {
            NSString *rawJson = [query stringByReplacingOccurrencesOfString:@"payload=" withString:@""];
            rawJson = [rawJson stringByReplacingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
            NSData *jd = [rawJson dataUsingEncoding:NSUTF8StringEncoding];
            NSDictionary *params = jd ? [NSJSONSerialization JSONObjectWithData:jd options:0 error:nil] : nil;
            if ([params isKindOfClass:[NSDictionary class]]) {
                [self handleCloudAIChat:params];
            }
        } else if ([host isEqualToString:@"speak"]) {
            NSString *text = [query stringByReplacingOccurrencesOfString:@"text=" withString:@""];
            text = [text stringByReplacingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
            [self speakText:text];
        }
        return NO;
    }
    return YES;
}

- (void)speakText:(NSString *)text {
    if (!text || text.length == 0) return;
    Class synthCls = NSClassFromString(@"AVSpeechSynthesizer");
    Class uttCls = NSClassFromString(@"AVSpeechUtterance");
    Class voiceCls = NSClassFromString(@"AVSpeechSynthesisVoice");
    if (synthCls && uttCls && voiceCls) {
        if (!self.speechSynthesizer) {
            self.speechSynthesizer = [[[synthCls alloc] init] autorelease];
        }
        id utt = [uttCls performSelector:@selector(speechUtteranceWithString:) withObject:text];
        id voice = [voiceCls performSelector:@selector(voiceWithLanguage:) withObject:@"zh-CN"];
        if (voice && [utt respondsToSelector:@selector(setVoice:)]) {
            [utt performSelector:@selector(setVoice:) withObject:voice];
        }
        [self.speechSynthesizer performSelector:@selector(speakUtterance:) withObject:utt];
    } else {
        AudioServicesPlaySystemSound(1104);
    }
}

@end
