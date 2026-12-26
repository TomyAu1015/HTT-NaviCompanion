#import "ViewController.h"
#import <AudioToolbox/AudioToolbox.h>
#import <QuartzCore/QuartzCore.h>
#import <CommonCrypto/CommonDigest.h>
#import <objc/runtime.h>
#import <objc/message.h>
#import <math.h>
#include <dlfcn.h>

@interface ViewController ()
@property (nonatomic, retain) UIWebView *webView;
@property (nonatomic, retain) CLLocationManager *locManager;
@property (nonatomic, retain) AVAudioPlayer *musicPlayer;
@property (nonatomic, retain) AVPlayer *streamPlayer;
@property (nonatomic, assign) BOOL isStreamPlaying;
@property (nonatomic, retain) AVAudioPlayer *voicePlayer;
@property (nonatomic, retain) AVAudioPlayer *sfxPlayer;
@property (nonatomic, retain) NSData *tapWavData;
@property (nonatomic, retain) NSData *chimeWavData;
@property (nonatomic, retain) NSMutableArray *musicList;
@property (nonatomic, copy) NSString *musicDatPath;
@property (nonatomic, assign) unsigned long long musicPayloadOffset;
@property (nonatomic, retain) NSDictionary *voiceManifest;
@property (nonatomic, retain) NSTimer *musicTimer;
@property (nonatomic, assign) NSInteger currentSongIndex;
@property (nonatomic, assign) BOOL forceLandscape;

// iOS 7-9 MultipeerConnectivity (dynamically loaded at runtime; disabled on iOS 6)
@property (nonatomic, assign) BOOL p2pSupported;
@property (nonatomic, retain) id mcPeerID;
@property (nonatomic, retain) id mcSession;
@property (nonatomic, retain) id mcAdvertiser;
@property (nonatomic, retain) id mcBrowser;
@property (nonatomic, copy) NSString *p2pRoomCode;
@property (nonatomic, copy) NSString *p2pServiceType;
@property (nonatomic, retain) UIView *loginOverlay;
@property (nonatomic, retain) UIWebView *loginWebView;
@property (nonatomic, copy) NSString *loginProvider;
@property (nonatomic, retain) NSTimer *qrPollTimer;
@property (nonatomic, copy) NSString *qrActiveKey;
@property (nonatomic, copy) NSString *qrActiveProv;
@property (nonatomic, assign) BOOL inActiveGameRoom;
@property (nonatomic, assign) BOOL webViewHasLoaded;
@property (nonatomic, assign) NSTimeInterval lastForegroundNotifyTs;
@end

@interface HTTWeakTimerTarget : NSObject
@property (nonatomic, assign) id target;
@property (nonatomic, assign) SEL selector;
@end
@implementation HTTWeakTimerTarget
- (void)fire:(NSTimer *)timer {
    if (self.target && [self.target respondsToSelector:self.selector]) {
        [self.target performSelector:self.selector withObject:timer];
    } else {
        [timer invalidate];
    }
}
@end

static NSTimer *HTTWeakScheduledTimer(NSTimeInterval ti, id target, SEL sel, BOOL rep) {
    HTTWeakTimerTarget *p = [[[HTTWeakTimerTarget alloc] init] autorelease];
    p.target = target;
    p.selector = sel;
    return [NSTimer scheduledTimerWithTimeInterval:ti target:p selector:@selector(fire:) userInfo:nil repeats:rep];
}

static NSString *const kHTTPlaceholderDomain = @"<VPS_DOMAIN>";

@implementation ViewController

- (NSString *)configuredVpsDomain {
    NSString *saved = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_vps_domain"];
    NSString *trimmed = saved ? [saved stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] : @"";
    if (trimmed.length > 0 && [trimmed rangeOfString:@"<"].location == NSNotFound && [trimmed rangeOfString:@"VPS_DOMAIN"].location == NSNotFound) {
        return trimmed;
    }
    return nil;
}

- (void)dealloc {
    [NSObject cancelPreviousPerformRequestsWithTarget:self];
    [[NSNotificationCenter defaultCenter] removeObserver:self];
    [self closeLoginOverlay];
    [_loginProvider release];
    [_qrPollTimer invalidate];
    [_qrPollTimer release];
    [_qrActiveKey release];
    [_qrActiveProv release];
    [self stopP2P];
    [_musicTimer invalidate];
    [_musicTimer release];
    [_webView setDelegate:nil];
    [_webView release];
    [_locManager stopUpdatingLocation];
    [_locManager setDelegate:nil];
    [_locManager release];
    [_musicPlayer setDelegate:nil];
    [_musicPlayer release];
    [_streamPlayer pause];
    [_streamPlayer release];
    [_voicePlayer setDelegate:nil];
    [_voicePlayer release];
    [_sfxPlayer setDelegate:nil];
    [_sfxPlayer release];
    [_tapWavData release];
    [_chimeWavData release];
    [_musicList release];
    [_musicDatPath release];
    [_voiceManifest release];
    [_p2pRoomCode release];
    [_p2pServiceType release];
    [super dealloc];
}

#pragma mark - Audio Session & Synthesized Tap SFX (Works Even With Mute Switch On)

- (void)activateAudioSession {
    AVAudioSession *session = [AVAudioSession sharedInstance];
    NSError *err = nil;
    if ([session respondsToSelector:@selector(setCategory:withOptions:error:)]) {
        [session setCategory:AVAudioSessionCategoryPlayback
                 withOptions:AVAudioSessionCategoryOptionMixWithOthers
                       error:&err];
    } else {
        [session setCategory:AVAudioSessionCategoryPlayback error:&err];
    }
    [session setActive:YES error:nil];
}

- (NSData *)buildWavDataWithFreq1:(double)f1 freq2:(double)f2 durationSec:(double)dur {
    int sampleRate = 22050;
    int numSamples = (int)(sampleRate * dur);
    if (numSamples < 256) numSamples = 256;
    int dataSize = numSamples * 2;
    int fileSize = 36 + dataSize;
    NSMutableData *wav = [NSMutableData dataWithCapacity:(44 + dataSize)];

    uint8_t hdr[44];
    memcpy(hdr, "RIFF", 4);
    hdr[4] = (uint8_t)(fileSize & 0xFF);
    hdr[5] = (uint8_t)((fileSize >> 8) & 0xFF);
    hdr[6] = (uint8_t)((fileSize >> 16) & 0xFF);
    hdr[7] = (uint8_t)((fileSize >> 24) & 0xFF);
    memcpy(hdr + 8, "WAVEfmt ", 8);
    hdr[16] = 16; hdr[17] = 0; hdr[18] = 0; hdr[19] = 0;
    hdr[20] = 1;  hdr[21] = 0; // PCM
    hdr[22] = 1;  hdr[23] = 0; // Mono
    hdr[24] = (uint8_t)(sampleRate & 0xFF);
    hdr[25] = (uint8_t)((sampleRate >> 8) & 0xFF);
    hdr[26] = (uint8_t)((sampleRate >> 16) & 0xFF);
    hdr[27] = (uint8_t)((sampleRate >> 24) & 0xFF);
    int byteRate = sampleRate * 2;
    hdr[28] = (uint8_t)(byteRate & 0xFF);
    hdr[29] = (uint8_t)((byteRate >> 8) & 0xFF);
    hdr[30] = (uint8_t)((byteRate >> 16) & 0xFF);
    hdr[31] = (uint8_t)((byteRate >> 24) & 0xFF);
    hdr[32] = 2; hdr[33] = 0;  // BlockAlign
    hdr[34] = 16; hdr[35] = 0; // BitsPerSample
    memcpy(hdr + 36, "data", 4);
    hdr[40] = (uint8_t)(dataSize & 0xFF);
    hdr[41] = (uint8_t)((dataSize >> 8) & 0xFF);
    hdr[42] = (uint8_t)((dataSize >> 16) & 0xFF);
    hdr[43] = (uint8_t)((dataSize >> 24) & 0xFF);
    [wav appendBytes:hdr length:44];

    int half = numSamples / 2;
    for (int i = 0; i < numSamples; i++) {
        double t = (double)i / (double)sampleRate;
        double progress = (double)i / (double)numSamples;
        double freq = (i < half) ? f1 : f2;
        double env = exp(-progress * 5.2);
        if (i < 40) env *= ((double)i / 40.0);
        double sampleVal = sin(6.2831853 * freq * t) * env * 13000.0;
        int16_t s = (int16_t)sampleVal;
        uint8_t b[2];
        b[0] = (uint8_t)(s & 0xFF);
        b[1] = (uint8_t)((s >> 8) & 0xFF);
        [wav appendBytes:b length:2];
    }
    return wav;
}

- (void)playTapSound {
    if (!self.tapWavData) {
        self.tapWavData = [self buildWavDataWithFreq1:880.0 freq2:1174.66 durationSec:0.045];
    }
    if (!self.tapWavData) return;
    if (self.sfxPlayer) {
        [self.sfxPlayer stop];
        self.sfxPlayer = nil;
    }
    NSError *err = nil;
    self.sfxPlayer = [[[AVAudioPlayer alloc] initWithData:self.tapWavData error:&err] autorelease];
    if (self.sfxPlayer && !err) {
        self.sfxPlayer.volume = 0.72;
        [self.sfxPlayer prepareToPlay];
        [self.sfxPlayer play];
    }
}

- (void)playChimeFallback {
    if (!self.chimeWavData) {
        self.chimeWavData = [self buildWavDataWithFreq1:659.25 freq2:987.77 durationSec:0.16];
    }
    if (!self.chimeWavData) return;
    if (self.voicePlayer) {
        [self.voicePlayer stop];
        self.voicePlayer = nil;
    }
    NSError *err = nil;
    self.voicePlayer = [[[AVAudioPlayer alloc] initWithData:self.chimeWavData error:&err] autorelease];
    if (self.voicePlayer && !err) {
        self.voicePlayer.volume = 0.85;
        [self.voicePlayer prepareToPlay];
        [self.voicePlayer play];
    }
}


#pragma mark - Orientation Control (Force Landscape in Card Room Game Table)

- (BOOL)shouldAutorotate {
    return YES;
}

- (NSUInteger)supportedInterfaceOrientations {
    return self.forceLandscape ? UIInterfaceOrientationMaskLandscape : UIInterfaceOrientationMaskPortrait;
}

- (BOOL)shouldAutorotateToInterfaceOrientation:(UIInterfaceOrientation)toInterfaceOrientation {
    if (self.forceLandscape) {
        return UIInterfaceOrientationIsLandscape(toInterfaceOrientation);
    }
    return (toInterfaceOrientation == UIInterfaceOrientationPortrait);
}

- (void)setForcedLandscape:(BOOL)landscape {
    self.forceLandscape = landscape;
    int orient = landscape ? UIInterfaceOrientationLandscapeRight : UIInterfaceOrientationPortrait;
    [[UIDevice currentDevice] setValue:[NSNumber numberWithInt:orient] forKey:@"orientation"];
    if ([UIViewController respondsToSelector:@selector(attemptRotationToDeviceOrientation)]) {
        [UIViewController attemptRotationToDeviceOrientation];
    }
}

#pragma mark - Lifecycle

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor colorWithRed:0.08 green:0.07 blue:0.06 alpha:1.0];
    self.currentSongIndex = -1;
    self.p2pSupported = (NSClassFromString(@"MCSession") != nil &&
                         NSClassFromString(@"MCNearbyServiceAdvertiser") != nil &&
                         NSClassFromString(@"MCNearbyServiceBrowser") != nil);

    [self activateAudioSession];
    self.tapWavData = [self buildWavDataWithFreq1:880.0 freq2:1174.66 durationSec:0.045];
    self.chimeWavData = [self buildWavDataWithFreq1:659.25 freq2:987.77 durationSec:0.16];

    CGRect bounds = self.view.bounds;
    CGFloat topInset = 0.0;
    if ([[[UIDevice currentDevice] systemVersion] floatValue] >= 7.0) {
        topInset = 20.0;
    }
    self.webView = [[[UIWebView alloc] initWithFrame:CGRectMake(0, topInset, bounds.size.width, bounds.size.height - topInset)] autorelease];
    self.webView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.webView.delegate = self;
    self.webView.backgroundColor = self.view.backgroundColor;
    self.webView.opaque = NO;
    self.webView.scrollView.bounces = NO;
    self.webView.scalesPageToFit = NO;
    [self.view addSubview:self.webView];

    [self reloadMusicLibrary];
    [self loadVoiceManifest];
    [self setupLocation];

    NSString *indexPath = [[NSBundle mainBundle] pathForResource:@"index" ofType:@"html" inDirectory:@"www"];
    if (indexPath) {
        NSURL *url = [NSURL fileURLWithPath:indexPath];
        [self.webView loadRequest:[NSURLRequest requestWithURL:url]];
    }

    self.musicTimer = HTTWeakScheduledTimer(0.5, self, @selector(tickMusicProgress), YES);
}

- (void)evalJS:(NSString *)js {
    if (!js) return;
    if ([NSThread isMainThread]) {
        [self.webView stringByEvaluatingJavaScriptFromString:js];
    } else {
        dispatch_async(dispatch_get_main_queue(), ^{
            [self.webView stringByEvaluatingJavaScriptFromString:js];
        });
    }
}

- (BOOL)isInActiveGameRoom {
    if (self.inActiveGameRoom) return YES;
    if (self.webViewHasLoaded && self.webView && [NSThread isMainThread]) {
        NSString *res = [self.webView stringByEvaluatingJavaScriptFromString:
                         @"(function(){try{return (window.__httHasActiveGameRoom && window.__httHasActiveGameRoom()) ? '1' : '0';}catch(e){return '0';}})();"];
        if ([res isEqualToString:@"1"]) return YES;
    }
    return NO;
}

- (void)notifyWebViewAppForeground {
    if (!self.webViewHasLoaded || !self.webView) return;
    NSTimeInterval now = [[NSDate date] timeIntervalSince1970];
    if (now - self.lastForegroundNotifyTs < 0.6) return;
    self.lastForegroundNotifyTs = now;
    [self evalJS:@"if(window.onAppForeground){window.onAppForeground();}"];
}

- (NSString *)escapeJSString:(NSString *)str {
    if (!str) return @"";
    NSString *s = [str stringByReplacingOccurrencesOfString:@"\\" withString:@"\\\\"];
    s = [s stringByReplacingOccurrencesOfString:@"'" withString:@"\\'"];
    s = [s stringByReplacingOccurrencesOfString:@"\"" withString:@"\\\""];
    s = [s stringByReplacingOccurrencesOfString:@"\n" withString:@"\\n"];
    s = [s stringByReplacingOccurrencesOfString:@"\r" withString:@""];
    s = [s stringByReplacingOccurrencesOfString:@"\t" withString:@"\\t"];
    s = [s stringByReplacingOccurrencesOfString:@"\u2028" withString:@"\\u2028"];
    s = [s stringByReplacingOccurrencesOfString:@"\u2029" withString:@"\\u2029"];
    return s;
}

#pragma mark - iOS 7-9 P2P MultipeerConnectivity (Auto-Disabled on iOS 6)

- (void)stopP2P {
    if (self.mcAdvertiser) {
        if ([self.mcAdvertiser respondsToSelector:@selector(setDelegate:)]) {
            [self.mcAdvertiser performSelector:@selector(setDelegate:) withObject:nil];
        }
        if ([self.mcAdvertiser respondsToSelector:@selector(stopAdvertisingPeer)]) {
            [self.mcAdvertiser performSelector:@selector(stopAdvertisingPeer)];
        }
        self.mcAdvertiser = nil;
    }
    if (self.mcBrowser) {
        if ([self.mcBrowser respondsToSelector:@selector(setDelegate:)]) {
            [self.mcBrowser performSelector:@selector(setDelegate:) withObject:nil];
        }
        if ([self.mcBrowser respondsToSelector:@selector(stopBrowsingForPeers)]) {
            [self.mcBrowser performSelector:@selector(stopBrowsingForPeers)];
        }
        self.mcBrowser = nil;
    }
    if (self.mcSession) {
        if ([self.mcSession respondsToSelector:@selector(setDelegate:)]) {
            [self.mcSession performSelector:@selector(setDelegate:) withObject:nil];
        }
        if ([self.mcSession respondsToSelector:@selector(disconnect)]) {
            [self.mcSession performSelector:@selector(disconnect)];
        }
        self.mcSession = nil;
    }
    self.mcPeerID = nil;
}

- (void)startP2PWithMode:(NSString *)mode service:(NSString *)serviceType nick:(NSString *)nick room:(NSString *)roomCode {
    if (!self.p2pSupported) {
        [self evalJS:@"if(window.onP2PEvent){window.onP2PEvent('error','当前为 iOS 6 系统，原生不支持 P2P，请使用在线服务器联机或 AI 对局');}"];
        return;
    }
    [self stopP2P];
    self.p2pRoomCode = roomCode ? roomCode : @"";
    self.p2pServiceType = serviceType ? serviceType : @"htt-ddz-v1";

    Class clsPeer = NSClassFromString(@"MCPeerID");
    Class clsSession = NSClassFromString(@"MCSession");
    Class clsAdv = NSClassFromString(@"MCNearbyServiceAdvertiser");
    Class clsBrowser = NSClassFromString(@"MCNearbyServiceBrowser");

    NSString *safeName = (nick && nick.length > 0) ? nick : @"HTT-Legacy";
    if (safeName.length > 24) safeName = [safeName substringToIndex:24];
    self.mcPeerID = [[[clsPeer alloc] performSelector:@selector(initWithDisplayName:) withObject:safeName] autorelease];
    self.mcSession = [[[clsSession alloc] performSelector:@selector(initWithPeer:) withObject:self.mcPeerID] autorelease];
    [self.mcSession performSelector:@selector(setDelegate:) withObject:self];

    if ([mode isEqualToString:@"host"]) {
        NSDictionary *info = [NSDictionary dictionaryWithObjectsAndKeys:
                              self.p2pRoomCode, @"room",
                              safeName, @"host",
                              nil];
        id adv = [clsAdv alloc];
        SEL selInit = @selector(initWithPeer:discoveryInfo:serviceType:);
        id (*msgSendInit)(id, SEL, id, id, id) = (id (*)(id, SEL, id, id, id))objc_msgSend;
        self.mcAdvertiser = [msgSendInit(adv, selInit, self.mcPeerID, info, self.p2pServiceType) autorelease];
        [self.mcAdvertiser performSelector:@selector(setDelegate:) withObject:self];
        [self.mcAdvertiser performSelector:@selector(startAdvertisingPeer)];
        [self evalJS:[NSString stringWithFormat:@"if(window.onP2PEvent){window.onP2PEvent('hosting','%@');}", [self escapeJSString:self.p2pRoomCode]]];
    } else {
        id br = [clsBrowser alloc];
        SEL selInit = @selector(initWithPeer:serviceType:);
        id (*msgSendInit)(id, SEL, id, id) = (id (*)(id, SEL, id, id))objc_msgSend;
        self.mcBrowser = [msgSendInit(br, selInit, self.mcPeerID, self.p2pServiceType) autorelease];
        [self.mcBrowser performSelector:@selector(setDelegate:) withObject:self];
        [self.mcBrowser performSelector:@selector(startBrowsingForPeers)];
        [self evalJS:[NSString stringWithFormat:@"if(window.onP2PEvent){window.onP2PEvent('browsing','%@');}", [self escapeJSString:self.p2pRoomCode]]];
    }
}

- (void)sendP2PText:(NSString *)jsonText {
    if (!self.mcSession || !jsonText) return;
    NSArray *peers = [self.mcSession performSelector:@selector(connectedPeers)];
    if (!peers || peers.count == 0) return;
    NSData *data = [jsonText dataUsingEncoding:NSUTF8StringEncoding];
    NSError *err = nil;
    SEL selSend = @selector(sendData:toPeers:withMode:error:);
    BOOL (*msgSendData)(id, SEL, id, id, NSInteger, NSError **) = (BOOL (*)(id, SEL, id, id, NSInteger, NSError **))objc_msgSend;
    msgSendData(self.mcSession, selSend, data, peers, 0, &err);
}

- (void)advertiser:(id)advertiser didReceiveInvitationFromPeer:(id)peerID withContext:(NSData *)context invitationHandler:(void (^)(BOOL, id))invitationHandler {
    if (invitationHandler && self.mcSession) {
        invitationHandler(YES, self.mcSession);
    }
}

- (void)browser:(id)browser foundPeer:(id)peerID withDiscoveryInfo:(NSDictionary *)info {
    NSString *foundRoom = [info objectForKey:@"room"];
    if (self.p2pRoomCode.length == 0 || !foundRoom || [foundRoom isEqualToString:self.p2pRoomCode]) {
        SEL selInvite = @selector(invitePeer:toSession:withContext:timeout:);
        void (*msgSendInv)(id, SEL, id, id, id, NSTimeInterval) = (void (*)(id, SEL, id, id, id, NSTimeInterval))objc_msgSend;
        msgSendInv(browser, selInvite, peerID, self.mcSession, nil, 15.0);
    }
}

- (void)browser:(id)browser lostPeer:(id)peerID {}

- (void)session:(id)session peer:(id)peerID didChangeState:(NSInteger)state {
    NSString *pname = [peerID respondsToSelector:@selector(displayName)] ? [peerID performSelector:@selector(displayName)] : @"Peer";
    NSString *stStr = (state == 2) ? @"connected" : ((state == 0) ? @"disconnected" : @"connecting");
    NSString *js = [NSString stringWithFormat:@"if(window.onP2PEvent){window.onP2PEvent('%@','%@');}", stStr, [self escapeJSString:pname]];
    [self evalJS:js];
}

- (void)session:(id)session didReceiveData:(NSData *)data fromPeer:(id)peerID {
    if (!data) return;
    NSString *txt = [[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] autorelease];
    if (!txt) return;
    NSString *js = [NSString stringWithFormat:@"if(window.onP2PMessage){window.onP2PMessage('%@');}", [self escapeJSString:txt]];
    [self evalJS:js];
}

- (void)session:(id)session didReceiveStream:(NSInputStream *)stream withName:(NSString *)streamName fromPeer:(id)peerID {}
- (void)session:(id)session didStartReceivingResourceWithName:(NSString *)resourceName fromPeer:(id)peerID withProgress:(NSProgress *)progress {}
- (void)session:(id)session didFinishReceivingResourceWithName:(NSString *)resourceName fromPeer:(id)peerID atURL:(NSURL *)localURL withError:(NSError *)error {}

#pragma mark - Unified Music Library (Bundled music_assets.dat + Imported Documents/Music + iPod Library)

- (NSString *)importedMusicDir {
    NSArray *paths = NSSearchPathForDirectoriesInDomains(NSDocumentDirectory, NSUserDomainMask, YES);
    NSString *docs = (paths && paths.count > 0) ? [paths objectAtIndex:0] : NSTemporaryDirectory();
    NSString *musicDir = [docs stringByAppendingPathComponent:@"Music"];
    [[NSFileManager defaultManager] createDirectoryAtPath:musicDir withIntermediateDirectories:YES attributes:nil error:nil];
    return musicDir;
}

- (void)reloadMusicLibrary {
    NSMutableArray *combined = [NSMutableArray array];

    // 1. Scan Documents/Music/ and Documents/ root for user-imported audio files
    NSFileManager *fm = [NSFileManager defaultManager];
    NSArray *paths = NSSearchPathForDirectoriesInDomains(NSDocumentDirectory, NSUserDomainMask, YES);
    NSString *docs = (paths && paths.count > 0) ? [paths objectAtIndex:0] : nil;
    NSString *musicDir = [self importedMusicDir];
    NSSet *audioExts = [NSSet setWithObjects:@"mp3", @"m4a", @"wav", @"aac", @"caf", @"aiff", @"aif", nil];

    NSArray *scanDirs = docs ? [NSArray arrayWithObjects:musicDir, docs, nil] : [NSArray arrayWithObject:musicDir];
    for (NSString *dir in scanDirs) {
        NSArray *files = [fm contentsOfDirectoryAtPath:dir error:nil];
        if (!files) continue;
        NSArray *sorted = [files sortedArrayUsingSelector:@selector(localizedCaseInsensitiveCompare:)];
        for (NSString *fn in sorted) {
            NSString *ext = [[fn pathExtension] lowercaseString];
            if ([audioExts containsObject:ext]) {
                NSString *fullPath = [dir stringByAppendingPathComponent:fn];
                NSDictionary *item = [NSDictionary dictionaryWithObjectsAndKeys:
                                      fn, @"filename",
                                      @"file", @"source",
                                      fullPath, @"path",
                                      nil];
                [combined addObject:item];
            }
        }
    }

    // 2. Scan bundled music_assets.dat
    NSString *path = [[NSBundle mainBundle] pathForResource:@"music_assets" ofType:@"dat"];
    if (path) {
        NSFileHandle *fh = [NSFileHandle fileHandleForReadingAtPath:path];
        if (fh) {
            NSData *hdrData = [fh readDataOfLength:16384];
            [fh closeFile];
            NSString *prefix = @"KON_ENC_MUSIC_V1\n";
            NSData *prefixData = [prefix dataUsingEncoding:NSUTF8StringEncoding];
            if (hdrData && hdrData.length > prefixData.length &&
                [[hdrData subdataWithRange:NSMakeRange(0, prefixData.length)] isEqualToData:prefixData]) {
                NSData *markerData = [@"\nHEADER_END\n" dataUsingEncoding:NSUTF8StringEncoding];
                NSRange markerRange = [hdrData rangeOfData:markerData options:0 range:NSMakeRange(prefixData.length, hdrData.length - prefixData.length)];
                if (markerRange.location != NSNotFound) {
                    NSData *jsonData = [hdrData subdataWithRange:NSMakeRange(prefixData.length, markerRange.location - prefixData.length)];
                    id parsed = [NSJSONSerialization JSONObjectWithData:jsonData options:0 error:nil];
                    if ([parsed isKindOfClass:[NSArray class]]) {
                        self.musicPayloadOffset = markerRange.location + markerRange.length;
                        self.musicDatPath = path;
                        for (NSDictionary *entry in (NSArray *)parsed) {
                            NSMutableDictionary *m = [NSMutableDictionary dictionaryWithDictionary:entry];
                            [m setObject:@"bundle" forKey:@"source"];
                            [combined addObject:m];
                        }
                    }
                }
            }
        }
    }

    self.musicList = combined;
}

- (NSString *)buildMusicListJSON {
    NSMutableArray *arr = [NSMutableArray array];
    for (NSDictionary *item in self.musicList) {
        NSString *fn = [item objectForKey:@"filename"];
        NSString *src = [item objectForKey:@"source"];
        if (fn) {
            [arr addObject:[NSDictionary dictionaryWithObjectsAndKeys:
                            fn, @"name",
                            (src ? src : @"bundle"), @"source",
                            nil]];
        }
    }
    NSData *jData = [NSJSONSerialization dataWithJSONObject:arr options:0 error:nil];
    return jData ? [[[NSString alloc] initWithData:jData encoding:NSUTF8StringEncoding] autorelease] : @"[]";
}

- (void)pushInitStateToWeb {
    NSString *jStr = [self buildMusicListJSON];
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    NSString *apiKey = [ud stringForKey:@"htt_ai_key"] ? [ud stringForKey:@"htt_ai_key"] : @"";
    NSString *provider = [ud stringForKey:@"htt_ai_provider"] ? [ud stringForKey:@"htt_ai_provider"] : @"siliconflow";
    NSString *model = [ud stringForKey:@"htt_ai_model"] ? [ud stringForKey:@"htt_ai_model"] : @"deepseek-ai/DeepSeek-V3";
    NSString *qqUid = [ud stringForKey:@"htt_qq_uid"] ? [ud stringForKey:@"htt_qq_uid"] : @"";
    NSString *qqToken = [ud stringForKey:@"htt_qq_token"] ? [ud stringForKey:@"htt_qq_token"] : @"";
    NSInteger qqCoins = [ud integerForKey:@"htt_qq_coins"];
    NSInteger qqAnte = [ud integerForKey:@"htt_qq_ante"];
    if (qqAnte != 1 && qqAnte != 3 && qqAnte != 5) qqAnte = 1;
    NSString *crWsUrl = [ud stringForKey:@"htt_cr_ws_url"] ? [ud stringForKey:@"htt_cr_ws_url"] : @"";
    if (crWsUrl.length == 0) {
        NSString *dom = [self configuredVpsDomain];
        if (dom.length > 0) crWsUrl = [NSString stringWithFormat:@"wss://%@/ddz", dom];
    }
    NSString *voiceLang = [self currentVoiceLang];
    NSString *sysVer = [[UIDevice currentDevice] systemVersion];

    NSDictionary *cfg = [NSDictionary dictionaryWithObjectsAndKeys:
                         apiKey, @"key",
                         provider, @"provider",
                         model, @"model",
                         [NSNumber numberWithBool:self.p2pSupported], @"p2pSupported",
                         (sysVer ? sysVer : @"6.0"), @"iosVersion",
                         qqUid, @"qqUid",
                         qqToken, @"qqToken",
                         [NSNumber numberWithInteger:qqCoins], @"qqCoins",
                         [NSNumber numberWithInteger:qqAnte], @"qqAnte",
                         crWsUrl, @"crWsUrl",
                         voiceLang, @"voiceLang",
                         nil];
    NSData *cData = [NSJSONSerialization dataWithJSONObject:cfg options:0 error:nil];
    NSString *cStr = cData ? [[[NSString alloc] initWithData:cData encoding:NSUTF8StringEncoding] autorelease] : @"{}";

    NSString *js = [NSString stringWithFormat:@"if(window.onNativeInit){window.onNativeInit(%@, %@);}", jStr, cStr];
    [self evalJS:js];
    [self pushPersistedQQStateToWeb];
}

- (void)pushPersistedQQStateToWeb {
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    NSString *qqUid = [ud stringForKey:@"htt_qq_uid"] ? [ud stringForKey:@"htt_qq_uid"] : @"";
    NSString *qqToken = [ud stringForKey:@"htt_qq_token"] ? [ud stringForKey:@"htt_qq_token"] : @"";
    NSInteger qqCoins = [ud integerForKey:@"htt_qq_coins"];
    NSInteger qqAnte = [ud integerForKey:@"htt_qq_ante"];
    if (qqAnte != 1 && qqAnte != 3 && qqAnte != 5) qqAnte = 1;
    NSString *crWsUrl = [ud stringForKey:@"htt_cr_ws_url"] ? [ud stringForKey:@"htt_cr_ws_url"] : @"";
    if (crWsUrl.length == 0) {
        NSString *dom = [self configuredVpsDomain];
        if (dom.length > 0) crWsUrl = [NSString stringWithFormat:@"wss://%@/ddz", dom];
    }
    NSString *js = [NSString stringWithFormat:
                    @"if(window.onNativeQQRestore){window.onNativeQQRestore('%@','%@',%ld,%ld,'%@');}",
                    [self escapeJSString:qqUid],
                    [self escapeJSString:qqToken],
                    (long)qqCoins,
                    (long)qqAnte,
                    [self escapeJSString:crWsUrl]];
    [self evalJS:js];
}

- (void)savePersistedQQBind:(NSDictionary *)params {
    if (!params) return;
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    NSString *uid = [params objectForKey:@"uid"];
    NSString *tok = [params objectForKey:@"token"];
    id coinsObj = [params objectForKey:@"coins"];
    id anteObj = [params objectForKey:@"ante"];
    NSString *wsUrl = [params objectForKey:@"wsUrl"];
    if ([uid isKindOfClass:[NSString class]] && uid.length > 0 &&
        [tok isKindOfClass:[NSString class]] && tok.length > 0) {
        [ud setObject:uid forKey:@"htt_qq_uid"];
        [ud setObject:tok forKey:@"htt_qq_token"];
    }
    if (coinsObj && [coinsObj respondsToSelector:@selector(integerValue)]) {
        [ud setInteger:[coinsObj integerValue] forKey:@"htt_qq_coins"];
    }
    if (anteObj && [anteObj respondsToSelector:@selector(integerValue)]) {
        NSInteger a = [anteObj integerValue];
        if (a >= 1) [ud setInteger:a forKey:@"htt_qq_ante"];
    }
    if ([wsUrl isKindOfClass:[NSString class]]) {
        NSString *trimmed = [wsUrl stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
        if (trimmed.length > 0 && [trimmed rangeOfString:@"<"].location == NSNotFound && [trimmed rangeOfString:@"VPS_DOMAIN"].location == NSNotFound) {
            [ud setObject:trimmed forKey:@"htt_cr_ws_url"];
            NSURL *u = [NSURL URLWithString:trimmed];
            if (u.host.length > 0) {
                NSString *hostPort = u.port ? [NSString stringWithFormat:@"%@:%@", u.host, u.port] : u.host;
                [ud setObject:hostPort forKey:@"htt_vps_domain"];
            }
        }
    }
    [ud synchronize];
}

- (void)playMusicAtIndex:(NSInteger)idx {
    if (!self.musicList || idx < 0 || idx >= (NSInteger)self.musicList.count) {
        [self evalJS:@"if(window.onMusicState){window.onMusicState(-1, false, 0, 0, '曲库为空，请导入歌曲');}"];
        return;
    }
    [self activateAudioSession];
    NSDictionary *item = [self.musicList objectAtIndex:idx];
    NSString *source = [item objectForKey:@"source"];
    NSString *fname = [item objectForKey:@"filename"];
    NSString *playPath = nil;

    if ([source isEqualToString:@"file"]) {
        playPath = [item objectForKey:@"path"];
    } else if (self.musicDatPath) {
        unsigned long long off = [[item objectForKey:@"offset"] unsignedLongLongValue];
        NSUInteger len = [[item objectForKey:@"length"] unsignedIntegerValue];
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
        playPath = [NSTemporaryDirectory() stringByAppendingPathComponent:[NSString stringWithFormat:@"kon_play.%@", ext]];
        [decData writeToFile:playPath atomically:YES];
    }

    if (!playPath || ![[NSFileManager defaultManager] fileExistsAtPath:playPath]) {
        [self evalJS:@"if(window.onMusicState){window.onMusicState(-1, false, 0, 0, '音频文件读取失败');}"];
        return;
    }

    if (self.streamPlayer) { [self.streamPlayer pause]; self.streamPlayer = nil; self.isStreamPlaying = NO; }
    if (self.musicPlayer) {
        self.musicPlayer.delegate = nil;
        [self.musicPlayer stop];
        self.musicPlayer = nil;
    }
    NSError *err = nil;
    self.musicPlayer = [[[AVAudioPlayer alloc] initWithContentsOfURL:[NSURL fileURLWithPath:playPath] error:&err] autorelease];
    if (self.musicPlayer && !err) {
        self.currentSongIndex = idx;
        self.musicPlayer.delegate = self;
        [self.musicPlayer prepareToPlay];
        [self.musicPlayer play];
        NSString *js = [NSString stringWithFormat:@"if(window.onMusicState){window.onMusicState(%ld, true, 0, %.1f, '%@');}",
                        (long)idx, self.musicPlayer.duration, [self escapeJSString:fname]];
        [self evalJS:js];
    } else {
        [self evalJS:@"if(window.onMusicState){window.onMusicState(-1, false, 0, 0, '该音频格式暂不支持播放');}"];
    }
}

- (void)toggleMusicPause {
    if (self.streamPlayer) {
        double cur = self.streamPlayer.currentItem ? [self cmTimeToSeconds:self.streamPlayer.currentTime] : 0.0;
        double dur = self.streamPlayer.currentItem ? [self cmTimeToSeconds:self.streamPlayer.currentItem.duration] : 0.0;
        if (cur < 0.0) cur = 0.0;
        if (dur <= 0.0) dur = 210.0;
        if (self.isStreamPlaying) {
            [self.streamPlayer pause];
            self.isStreamPlaying = NO;
            [self evalJS:[NSString stringWithFormat:@"if(window.onMusicState){window.onMusicState(-2, false, %.1f, %.1f, null);}", cur, dur]];
        } else {
            [self activateAudioSession];
            [self.streamPlayer play];
            self.isStreamPlaying = YES;
            [self evalJS:[NSString stringWithFormat:@"if(window.onMusicState){window.onMusicState(-2, true, %.1f, %.1f, null);}", cur, dur]];
        }
        return;
    }
    if (!self.musicPlayer) return;
    if (self.musicPlayer.isPlaying) {
        [self.musicPlayer pause];
        [self evalJS:[NSString stringWithFormat:@"if(window.onMusicState){window.onMusicState(%ld, false, %.1f, %.1f, null);}",
                      (long)self.currentSongIndex, self.musicPlayer.currentTime, self.musicPlayer.duration]];
    } else {
        [self activateAudioSession];
        [self.musicPlayer play];
        [self evalJS:[NSString stringWithFormat:@"if(window.onMusicState){window.onMusicState(%ld, true, %.1f, %.1f, null);}",
                      (long)self.currentSongIndex, self.musicPlayer.currentTime, self.musicPlayer.duration]];
    }
}

- (double)cmTimeToSeconds:(CMTime)t {
    if ((t.flags & kCMTimeFlags_Valid) && !(t.flags & kCMTimeFlags_Indefinite) && t.timescale > 0) {
        int32_t hi = (int32_t)(t.value >> 32);
        int32_t mid = (int32_t)((t.value >> 31) & 1);
        int32_t lo = (int32_t)(t.value & 0x7FFFFFFF);
        double val = (double)hi * 4294967296.0 + (double)mid * 2147483648.0 + (double)lo;
        return val / (double)t.timescale;
    }
    return 0.0;
}

- (void)seekMusicToRatio:(double)ratio {
    if (ratio < 0.0) ratio = 0.0;
    if (ratio > 0.99) ratio = 0.99;
    if (self.streamPlayer && self.streamPlayer.currentItem) {
        double dur = [self cmTimeToSeconds:self.streamPlayer.currentItem.duration];
        if (dur > 0.5) {
            int32_t sec32 = (int32_t)(dur * ratio);
            CMTime target = { (CMTimeValue)sec32, 1, kCMTimeFlags_Valid, 0 };
            [self.streamPlayer seekToTime:target];
        }
        return;
    }
    if (!self.musicPlayer || self.musicPlayer.duration <= 0) return;
    self.musicPlayer.currentTime = self.musicPlayer.duration * ratio;
}

- (void)tickMusicProgress {
    if (self.streamPlayer && self.isStreamPlaying && self.streamPlayer.currentItem) {
        double cur = [self cmTimeToSeconds:self.streamPlayer.currentTime];
        double dur = [self cmTimeToSeconds:self.streamPlayer.currentItem.duration];
        if (cur < 0.0) cur = 0.0;
        if (dur <= 0.0) dur = 210.0;
        NSString *js = [NSString stringWithFormat:@"if(window.onMusicTick){window.onMusicTick(%.1f, %.1f);}", cur, dur];
        [self evalJS:js];
        return;
    }
    if (self.musicPlayer && self.musicPlayer.isPlaying) {
        NSString *js = [NSString stringWithFormat:@"if(window.onMusicTick){window.onMusicTick(%.1f, %.1f);}",
                        self.musicPlayer.currentTime, self.musicPlayer.duration];
        [self evalJS:js];
    }
}

- (void)restoreMusicVolumeAfterVoice {
    if (self.musicPlayer) self.musicPlayer.volume = 1.0f;
    if (self.streamPlayer && [self.streamPlayer respondsToSelector:@selector(setVolume:)]) {
        self.streamPlayer.volume = 1.0f;
    }
}

- (void)audioPlayerDidFinishPlaying:(AVAudioPlayer *)player successfully:(BOOL)flag {
    if (player == self.musicPlayer) {
        [self evalJS:@"if(window.onMusicEnded){window.onMusicEnded();}"];
    } else if (player == self.voicePlayer) {
        [self restoreMusicVolumeAfterVoice];
        [self.voicePlayer setDelegate:nil];
        self.voicePlayer = nil;
    } else if (player == self.sfxPlayer) {
        [self.sfxPlayer setDelegate:nil];
        self.sfxPlayer = nil;
    }
}

- (void)importMusicFromURL:(NSString *)urlStr name:(NSString *)customName {
    NSString *trimmed = [urlStr stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    NSURL *url = [NSURL URLWithString:trimmed];
    if (!url || (![trimmed hasPrefix:@"http://"] && ![trimmed hasPrefix:@"https://"])) {
        [self evalJS:@"if(window.onMusicImportResult){window.onMusicImportResult(false,'请输入有效的 http:// 或 https:// 音频链接');}"];
        return;
    }
    NSURLRequest *req = [NSURLRequest requestWithURL:url cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:30.0];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        NSInteger statusCode = [resp isKindOfClass:[NSHTTPURLResponse class]] ? [(NSHTTPURLResponse *)resp statusCode] : 200;
        if (err || statusCode < 200 || statusCode >= 300 || !data || data.length < 1024) {
            [self evalJS:@"if(window.onMusicImportResult){window.onMusicImportResult(false,'下载失败或链接失效，请检查链接或网络');}"];
            return;
        }
        NSUInteger headLen = MIN((NSUInteger)256, data.length);
        NSString *headStr = [[[NSString alloc] initWithBytes:data.bytes length:headLen encoding:NSASCIIStringEncoding] autorelease];
        NSString *headLower = headStr ? [headStr lowercaseString] : @"";
        if ([headLower rangeOfString:@"<html"].location != NSNotFound || [headLower rangeOfString:@"<!doctype"].location != NSNotFound) {
            [self evalJS:@"if(window.onMusicImportResult){window.onMusicImportResult(false,'目标地址返回的是网页而不是音频文件哦♪');}"];
            return;
        }
        NSString *rawName = (customName && customName.length > 0) ? customName : [url lastPathComponent];
        NSRange qRange = rawName ? [rawName rangeOfString:@"?"] : NSMakeRange(NSNotFound, 0);
        if (qRange.location != NSNotFound) rawName = [rawName substringToIndex:qRange.location];
        NSString *fname = rawName ? [[rawName lastPathComponent] stringByReplacingOccurrencesOfString:@".." withString:@"_"] : @"";
        fname = [fname stringByReplacingOccurrencesOfString:@"/" withString:@"_"];
        fname = [fname stringByReplacingOccurrencesOfString:@"\\" withString:@"_"];
        if (!fname || fname.length == 0 || [fname isEqualToString:@"_"]) fname = @"imported_song.mp3";
        NSString *ext = [[fname pathExtension] lowercaseString];
        if (!ext || ext.length == 0) fname = [fname stringByAppendingString:@".mp3"];
        NSString *dest = [[self importedMusicDir] stringByAppendingPathComponent:fname];
        dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
            BOOL ok = [data writeToFile:dest atomically:YES];
            dispatch_async(dispatch_get_main_queue(), ^{
                if (ok) {
                    [self reloadMusicLibrary];
                    NSString *jStr = [self buildMusicListJSON];
                    [self evalJS:[NSString stringWithFormat:@"if(window.onMusicListUpdated){window.onMusicListUpdated(%@);}", jStr]];
                    [self evalJS:[NSString stringWithFormat:@"if(window.onMusicImportResult){window.onMusicImportResult(true,'已导入：%@');}", [self escapeJSString:fname]]];
                } else {
                    [self evalJS:@"if(window.onMusicImportResult){window.onMusicImportResult(false,'写入本地曲库失败');}"];
                }
            });
        });
    }];
}

- (void)deleteImportedMusicAtIndex:(NSInteger)idx {
    if (!self.musicList || idx < 0 || idx >= (NSInteger)self.musicList.count) return;
    NSDictionary *item = [self.musicList objectAtIndex:idx];
    if (![[item objectForKey:@"source"] isEqualToString:@"file"]) return;
    NSString *path = [item objectForKey:@"path"];
    if (path) {
        [[NSFileManager defaultManager] removeItemAtPath:path error:nil];
    }
    [self reloadMusicLibrary];
    NSString *jStr = [self buildMusicListJSON];
    [self evalJS:[NSString stringWithFormat:@"if(window.onMusicListUpdated){window.onMusicListUpdated(%@);}", jStr]];
}

- (void)openIpodMusicPicker {
    dlopen("/System/Library/Frameworks/MediaPlayer.framework/MediaPlayer", RTLD_LAZY);
    Class clsPicker = NSClassFromString(@"MPMediaPickerController");
    if (!clsPicker) {
        [self evalJS:@"if(window.onMusicImportResult){window.onMusicImportResult(false,'当前系统不支持直接打开音乐库，请使用链接导入或 iTunes/Filza 放入 Documents/Music');}"];
        return;
    }
    id picker = [clsPicker alloc];
    SEL selInit = @selector(initWithMediaTypes:);
    id (*msgInit)(id, SEL, NSUInteger) = (id (*)(id, SEL, NSUInteger))objc_msgSend;
    picker = [msgInit(picker, selInit, 1) autorelease]; // 1 == MPMediaTypeMusic
    if (!picker) return;
    if ([picker respondsToSelector:@selector(setDelegate:)]) {
        [picker performSelector:@selector(setDelegate:) withObject:self];
    }
    if ([picker respondsToSelector:@selector(setAllowsPickingMultipleItems:)]) {
        void (*msgBool)(id, SEL, BOOL) = (void (*)(id, SEL, BOOL))objc_msgSend;
        msgBool(picker, @selector(setAllowsPickingMultipleItems:), YES);
    }
    if ([picker respondsToSelector:@selector(setPrompt:)]) {
        [picker performSelector:@selector(setPrompt:) withObject:@"选择要导入放课后点唱机的歌曲"];
    }
    [self presentViewController:(UIViewController *)picker animated:YES completion:nil];
}

- (void)mediaPickerDidCancel:(id)mediaPicker {
    [self dismissViewControllerAnimated:YES completion:nil];
}

- (void)mediaPicker:(id)mediaPicker didPickMediaItems:(id)mediaItemCollection {
    [self dismissViewControllerAnimated:YES completion:nil];
    NSArray *items = [mediaItemCollection respondsToSelector:@selector(items)] ? [mediaItemCollection performSelector:@selector(items)] : nil;
    if (!items || items.count == 0) return;

    [self evalJS:@"if(window.onMusicImportResult){window.onMusicImportResult(true,'正在从系统音乐库导出歌曲，请稍候...');}"];
    NSString *musicDir = [self importedMusicDir];
    for (id mItem in items) {
        if (![mItem respondsToSelector:@selector(valueForProperty:)]) continue;
        NSURL *assetURL = [mItem performSelector:@selector(valueForProperty:) withObject:@"assetURL"];
        NSString *title = [mItem performSelector:@selector(valueForProperty:) withObject:@"title"];
        if (!assetURL) continue;
        if (!title || title.length == 0) title = @"iPod_Track";
        title = [[title stringByReplacingOccurrencesOfString:@"/" withString:@"_"] stringByReplacingOccurrencesOfString:@":" withString:@"_"];
        NSString *destPath = [musicDir stringByAppendingPathComponent:[NSString stringWithFormat:@"%@.m4a", title]];
        [[NSFileManager defaultManager] removeItemAtPath:destPath error:nil];

        AVURLAsset *songAsset = [AVURLAsset URLAssetWithURL:assetURL options:nil];
        AVAssetExportSession *exporter = [[[AVAssetExportSession alloc] initWithAsset:songAsset presetName:AVAssetExportPresetAppleM4A] autorelease];
        if (!exporter) continue;
        exporter.outputURL = [NSURL fileURLWithPath:destPath];
        exporter.outputFileType = AVFileTypeAppleM4A;
        [exporter exportAsynchronouslyWithCompletionHandler:^{
            dispatch_async(dispatch_get_main_queue(), ^{
                [self reloadMusicLibrary];
                NSString *jStr = [self buildMusicListJSON];
                [self evalJS:[NSString stringWithFormat:@"if(window.onMusicListUpdated){window.onMusicListUpdated(%@);}", jStr]];
                [self evalJS:[NSString stringWithFormat:@"if(window.onMusicImportResult){window.onMusicImportResult(true,'已从系统音乐库导入：%@.m4a');}", [self escapeJSString:title]]];
            });
        }];
    }
}


#pragma mark - iOS 6-9 VPS Online Music (YouTube Music / Netease + QQ Whitelist Auth)

- (NSString *)urlEncodeString:(NSString *)str {
    if (!str) return @"";
    NSString *enc = (NSString *)CFURLCreateStringByAddingPercentEscapes(NULL, (CFStringRef)str, NULL, (CFStringRef)@"!*'();:@&=+$,/?%#[] ", kCFStringEncodingUTF8);
    return [enc autorelease];
}

- (void)checkLegacyMusicAuth {
    NSString *dom = [self configuredVpsDomain];
    if (!dom) {
        [self evalJS:@"if(window.onLegacyMusicAuth){window.onLegacyMusicAuth(false,'开源默认构建未配置远程中转域名（网易云/酷狗可直接免密直连哦♪）');}"];
        return;
    }
    NSString *tok = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_qq_token"];
    if (!tok || tok.length == 0) {
        [self evalJS:@"if(window.onLegacyMusicAuth){window.onLegacyMusicAuth(false,'未绑定 QQ，请先绑定 QQ 账号');}"];
        return;
    }
    NSString *urlStr = [NSString stringWithFormat:@"https://%@/music/status?token=%@", dom, [self urlEncodeString:tok]];
    NSURLRequest *req = [NSURLRequest requestWithURL:[NSURL URLWithString:urlStr] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:12.0];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        if (err || !data) {
            [self evalJS:@"if(window.onLegacyMusicAuth){window.onLegacyMusicAuth(false,'无法连接 VPS 音乐中转服务');}"];
            return;
        }
        NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        BOOL auth = ([obj isKindOfClass:[NSDictionary class]] && [[obj objectForKey:@"authorized"] boolValue]);
        NSString *exp = ([obj isKindOfClass:[NSDictionary class]] && [obj objectForKey:@"expire_text"]) ? [obj objectForKey:@"expire_text"] : @"未授权";
        [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyMusicAuth){window.onLegacyMusicAuth(%@,'%@');}", auth ? @"true" : @"false", [self escapeJSString:exp]]];
    }];
}

- (void)fetchOnlinePlaylist:(NSString *)provider query:(NSString *)q {
    if ([provider isEqualToString:@"netease"]) {
        [self fetchDirectNetease:q];
        return;
    }
    if ([provider isEqualToString:@"kugou"]) {
        [self fetchDirectKugou:q];
        return;
    }
    // YouTube Music uses optional VPS relay + QQ whitelist
    NSString *dom = [self configuredVpsDomain];
    if (!dom) {
        [self evalJS:@"if(window.onOnlinePlaylistResult){window.onOnlinePlaylistResult('yt',false,'未配置 YT 中转域名（网易云/酷狗可直接在下方免代理同步哦♪）',[]);}"];
        return;
    }
    NSString *tok = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_qq_token"];
    if (!tok || tok.length == 0) {
        [self evalJS:@"if(window.onOnlinePlaylistResult){window.onOnlinePlaylistResult('yt',false,'YT Music 需先绑定 QQ 并开通怀旧版音乐白名单（网易云/酷狗可直接免白名单直连）',[]);}"];
        return;
    }
    NSString *urlStr = [NSString stringWithFormat:@"https://%@/music/yt_playlist?token=%@&q=%@",
                        dom, [self urlEncodeString:tok], [self urlEncodeString:q]];
    NSURLRequest *req = [NSURLRequest requestWithURL:[NSURL URLWithString:urlStr] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:28.0];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        if (err || !data) {
            [self evalJS:@"if(window.onOnlinePlaylistResult){window.onOnlinePlaylistResult('yt',false,'拉取失败，请检查网络或稍后重试',[]);}"];
            return;
        }
        NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        BOOL ok = ([obj isKindOfClass:[NSDictionary class]] && [[obj objectForKey:@"ok"] boolValue]);
        if (ok && [[obj objectForKey:@"tracks"] isKindOfClass:[NSArray class]]) {
            NSData *td = [NSJSONSerialization dataWithJSONObject:[obj objectForKey:@"tracks"] options:0 error:nil];
            NSString *tStr = td ? [[[NSString alloc] initWithData:td encoding:NSUTF8StringEncoding] autorelease] : @"[]";
            [self evalJS:[NSString stringWithFormat:@"if(window.onOnlinePlaylistResult){window.onOnlinePlaylistResult('yt',true,'拉取成功',%@);}", tStr]];
        } else {
            NSString *emsg = ([obj isKindOfClass:[NSDictionary class]] && [obj objectForKey:@"error"]) ? [obj objectForKey:@"error"] : @"未授权或歌单解析失败";
            [self evalJS:[NSString stringWithFormat:@"if(window.onOnlinePlaylistResult){window.onOnlinePlaylistResult('yt',false,'%@',[]);}", [self escapeJSString:emsg]]];
        }
    }];
}

- (void)fetchDirectNetease:(NSString *)raw {
    NSString *q = raw ? [raw stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] : @"";
    if (q.length == 0) return;

    // Detect playlist URL or pure numeric ID (>= 5 digits)
    NSString *pid = nil;
    NSRange plRange = [q rangeOfString:@"playlist"];
    NSRegularExpression *re = [NSRegularExpression regularExpressionWithPattern:@"\\d{5,15}" options:0 error:nil];
    NSTextCheckingResult *m = [re firstMatchInString:q options:0 range:NSMakeRange(0, q.length)];
    if (m && (plRange.location != NSNotFound || m.range.length == q.length)) {
        pid = [q substringWithRange:m.range];
    }

    NSString *urlStr = pid
        ? [NSString stringWithFormat:@"http://music.163.com/api/playlist/detail?id=%@", pid]
        : [NSString stringWithFormat:@"http://music.163.com/api/search/get/web?s=%@&type=1&limit=40", [self urlEncodeString:q]];

    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:urlStr] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:15.0];
    [req setValue:@"Mozilla/5.0" forHTTPHeaderField:@"User-Agent"];
    [req setValue:@"http://music.163.com/" forHTTPHeaderField:@"Referer"];
    NSString *neCookie = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_ne_cookie"];
    if (neCookie && neCookie.length > 0) [req setValue:neCookie forHTTPHeaderField:@"Cookie"];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        if (err || !data) {
            [self evalJS:@"if(window.onOnlinePlaylistResult){window.onOnlinePlaylistResult('netease',false,'网易云直连失败，请检查网络',[]);}"];
            return;
        }
        NSDictionary *root = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        NSArray *rawTracks = nil;
        if ([root isKindOfClass:[NSDictionary class]]) {
            NSDictionary *res = [root objectForKey:@"result"];
            NSDictionary *pl = [root objectForKey:@"playlist"];
            if ([res isKindOfClass:[NSDictionary class]]) {
                rawTracks = [res objectForKey:@"tracks"];
                if (!rawTracks) rawTracks = [res objectForKey:@"songs"];
            }
            if (!rawTracks && [pl isKindOfClass:[NSDictionary class]]) {
                rawTracks = [pl objectForKey:@"tracks"];
            }
        }
        NSMutableArray *tracks = [NSMutableArray array];
        if ([rawTracks isKindOfClass:[NSArray class]]) {
            NSUInteger cnt = 0;
            for (NSDictionary *item in rawTracks) {
                if (![item isKindOfClass:[NSDictionary class]]) continue;
                id sidObj = [item objectForKey:@"id"];
                if (!sidObj) continue;
                NSString *sid = [NSString stringWithFormat:@"%@", sidObj];
                NSString *title = [item objectForKey:@"name"] ? [item objectForKey:@"name"] : @"Unknown";
                NSArray *ars = [item objectForKey:@"artists"];
                if (!ars) ars = [item objectForKey:@"ar"];
                NSMutableArray *arNames = [NSMutableArray array];
                if ([ars isKindOfClass:[NSArray class]]) {
                    for (NSDictionary *a in ars) {
                        if ([a isKindOfClass:[NSDictionary class]] && [a objectForKey:@"name"]) {
                            [arNames addObject:[a objectForKey:@"name"]];
                        }
                    }
                }
                NSString *artist = arNames.count > 0 ? [arNames componentsJoinedByString:@"/"] : @"网易云音乐";
                NSString *streamUrl = [NSString stringWithFormat:@"http://music.163.com/song/media/outer/url?id=%@.mp3", sid];
                [tracks addObject:[NSDictionary dictionaryWithObjectsAndKeys:
                                   title, @"title",
                                   artist, @"artist",
                                   sid, @"ne_id",
                                   streamUrl, @"stream_url",
                                   nil]];
                cnt++;
                if (cnt >= 50) break;
            }
        }
        NSData *td = [NSJSONSerialization dataWithJSONObject:tracks options:0 error:nil];
        NSString *tStr = td ? [[[NSString alloc] initWithData:td encoding:NSUTF8StringEncoding] autorelease] : @"[]";
        [self evalJS:[NSString stringWithFormat:@"if(window.onOnlinePlaylistResult){window.onOnlinePlaylistResult('netease',true,'拉取成功',%@);}", tStr]];
    }];
}

- (void)playNeteaseId:(NSString *)sid title:(NSString *)title {
    if (!sid || sid.length == 0) return;
    NSString *neCookie = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_ne_cookie"];
    if (neCookie && neCookie.length > 0) {
        NSString *uStr = [NSString stringWithFormat:@"http://interface.music.163.com/api/song/enhance/player/url?ids=[%@]&br=320000", sid];
        NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:uStr] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:10.0];
        [req setValue:@"NeteaseMusicDesktop/3.0.18" forHTTPHeaderField:@"User-Agent"];
        [req setValue:@"http://music.163.com/" forHTTPHeaderField:@"Referer"];
        [req setValue:[NSString stringWithFormat:@"%@; os=pc; appver=2.9.7", neCookie] forHTTPHeaderField:@"Cookie"];
        [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
            NSString *resolved = nil;
            if (data) {
                NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
                NSArray *arr = [obj isKindOfClass:[NSDictionary class]] ? [obj objectForKey:@"data"] : nil;
                NSDictionary *first = ([arr isKindOfClass:[NSArray class]] && arr.count > 0) ? [arr objectAtIndex:0] : nil;
                NSString *u = [first isKindOfClass:[NSDictionary class]] ? [first objectForKey:@"url"] : nil;
                if ([u isKindOfClass:[NSString class]] && u.length > 0) {
                    if ([u hasPrefix:@"https://"]) u = [@"http://" stringByAppendingString:[u substringFromIndex:8]];
                    resolved = u;
                }
            }
            if (resolved && resolved.length > 0) {
                [self playStreamURL:resolved title:title];
            } else {
                [self playStreamURL:[NSString stringWithFormat:@"http://music.163.com/song/media/outer/url?id=%@.mp3", sid] title:title];
            }
        }];
    } else {
        [self playStreamURL:[NSString stringWithFormat:@"http://music.163.com/song/media/outer/url?id=%@.mp3", sid] title:title];
    }
}

- (void)fetchDirectKugou:(NSString *)raw {
    NSString *q = raw ? [raw stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] : @"";
    if (q.length == 0) return;
    NSString *urlStr = [NSString stringWithFormat:@"http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=%@&page=1&pagesize=40&showtype=1", [self urlEncodeString:q]];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:urlStr] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:15.0];
    [req setValue:@"Mozilla/5.0 (iPhone; CPU iPhone OS 9_3_5 like Mac OS X)" forHTTPHeaderField:@"User-Agent"];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        if (err || !data) {
            [self evalJS:@"if(window.onOnlinePlaylistResult){window.onOnlinePlaylistResult('kugou',false,'酷狗直连搜索失败，请检查网络',[]);}"];
            return;
        }
        NSDictionary *root = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        NSDictionary *dataObj = [root isKindOfClass:[NSDictionary class]] ? [root objectForKey:@"data"] : nil;
        NSArray *info = [dataObj isKindOfClass:[NSDictionary class]] ? [dataObj objectForKey:@"info"] : nil;
        NSMutableArray *tracks = [NSMutableArray array];
        if ([info isKindOfClass:[NSArray class]]) {
            NSUInteger cnt = 0;
            for (NSDictionary *item in info) {
                if (![item isKindOfClass:[NSDictionary class]]) continue;
                NSString *hash = [item objectForKey:@"hash"];
                if (!hash || hash.length == 0) hash = [item objectForKey:@"320hash"];
                if (!hash || hash.length == 0) continue;
                NSString *title = [item objectForKey:@"songname"] ? [item objectForKey:@"songname"] : @"Unknown";
                NSString *artist = [item objectForKey:@"singername"] ? [item objectForKey:@"singername"] : @"酷狗音乐";
                NSString *albumId = [item objectForKey:@"album_id"] ? [NSString stringWithFormat:@"%@", [item objectForKey:@"album_id"]] : @"";
                [tracks addObject:[NSDictionary dictionaryWithObjectsAndKeys:
                                   title, @"title",
                                   artist, @"artist",
                                   hash, @"kg_hash",
                                   albumId, @"kg_album_id",
                                   nil]];
                cnt++;
                if (cnt >= 50) break;
            }
        }
        NSData *td = [NSJSONSerialization dataWithJSONObject:tracks options:0 error:nil];
        NSString *tStr = td ? [[[NSString alloc] initWithData:td encoding:NSUTF8StringEncoding] autorelease] : @"[]";
        [self evalJS:[NSString stringWithFormat:@"if(window.onOnlinePlaylistResult){window.onOnlinePlaylistResult('kugou',true,'拉取成功',%@);}", tStr]];
    }];
}

- (NSString *)extractCookieParam:(NSString *)cookie name:(NSString *)key {
    if (!cookie || !key) return @"";
    NSArray *parts = [cookie componentsSeparatedByString:@";"];
    for (NSString *p in parts) {
        NSString *tr = [p stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
        NSString *prefix = [key stringByAppendingString:@"="];
        if ([tr hasPrefix:prefix]) {
            return [tr substringFromIndex:prefix.length];
        }
    }
    return @"";
}

- (void)playKugouHash:(NSString *)hash albumId:(NSString *)albumId title:(NSString *)title {
    if (!hash || hash.length == 0) return;
    NSString *kgCookie = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_kg_cookie"];
    NSString *kgTok = [self extractCookieParam:kgCookie name:@"t"];
    if (kgTok.length == 0) kgTok = [self extractCookieParam:kgCookie name:@"token"];
    NSString *kgUid = [self extractCookieParam:kgCookie name:@"KugooID"];
    if (kgUid.length == 0) kgUid = [self extractCookieParam:kgCookie name:@"userid"];
    NSString *dfid = [self kugouDeviceDfid];
    NSString *mid = [self kugouDeviceMid];
    if (kgTok.length > 0 && kgUid.length > 0) {
        NSString *vipUrl = [NSString stringWithFormat:@"http://wwwapi.kugou.com/yy/index.php?r=play/getdata&hash=%@&dfid=%@&mid=%@&platid=4&album_id=%@&token=%@&userid=%@",
                            [self urlEncodeString:hash], [self urlEncodeString:dfid], [self urlEncodeString:mid],
                            [self urlEncodeString:(albumId ? albumId : @"")],
                            [self urlEncodeString:kgTok], [self urlEncodeString:kgUid]];
        NSMutableURLRequest *vReq = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:vipUrl] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:10.0];
        [vReq setValue:@"Mozilla/5.0" forHTTPHeaderField:@"User-Agent"];
        [vReq setValue:kgCookie forHTTPHeaderField:@"Cookie"];
        [NSURLConnection sendAsynchronousRequest:vReq queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *r, NSData *d, NSError *e) {
            NSString *vu = nil;
            if (d) {
                NSDictionary *vo = [NSJSONSerialization JSONObjectWithData:d options:0 error:nil];
                NSDictionary *vd = [vo isKindOfClass:[NSDictionary class]] ? [vo objectForKey:@"data"] : nil;
                if ([vd isKindOfClass:[NSDictionary class]]) {
                    NSString *pu = [vd objectForKey:@"play_url"];
                    if ([pu isKindOfClass:[NSString class]] && pu.length > 0) vu = pu;
                }
            }
            if (vu && vu.length > 0) {
                [self playStreamURL:vu title:title];
            } else {
                NSString *tkKey = [self md5Hex:[NSString stringWithFormat:@"%@kgcloudv2", [hash lowercaseString]]];
                // 优先尝试酷狗概念版 (appid=3116, pid=411)，失败回退标准版/网页版
                NSString *tkUrl = [NSString stringWithFormat:@"http://trackercdn.kugou.com/i/v2/?cmd=26&pid=411&hash=%@&key=%@&appid=3116&vip=1&userid=%@&token=%@&behavior=play",
                                   [self urlEncodeString:hash], tkKey, [self urlEncodeString:kgUid], [self urlEncodeString:kgTok]];
                NSMutableURLRequest *tReq = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:tkUrl] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:8.0];
                [tReq setValue:@"Android15-1070-11440-130-0-DiscoveryCache-wifi" forHTTPHeaderField:@"User-Agent"];
                [NSURLConnection sendAsynchronousRequest:tReq queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *tr, NSData *td, NSError *te) {
                    NSString *tu = nil;
                    if (td) {
                        NSDictionary *to = [NSJSONSerialization JSONObjectWithData:td options:0 error:nil];
                        if ([to isKindOfClass:[NSDictionary class]]) {
                            NSArray *urls = [to objectForKey:@"url"];
                            if ([urls isKindOfClass:[NSArray class]] && urls.count > 0) tu = [urls objectAtIndex:0];
                            else if ([[to objectForKey:@"url"] isKindOfClass:[NSString class]]) tu = [to objectForKey:@"url"];
                        }
                    }
                    if (tu && tu.length > 0) {
                        [self playStreamURL:tu title:title];
                    } else {
                        [self playKugouAnonymousFallback:hash albumId:albumId title:title];
                    }
                }];
            }
        }];
        return;
    }
    [self playKugouAnonymousFallback:hash albumId:albumId title:title];
}

- (void)playKugouAnonymousFallback:(NSString *)hash albumId:(NSString *)albumId title:(NSString *)title {
    NSString *urlStr = [NSString stringWithFormat:@"http://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=%@", [self urlEncodeString:hash]];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:urlStr] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:12.0];
    [req setValue:@"Mozilla/5.0 (iPhone; CPU iPhone OS 9_3_5 like Mac OS X)" forHTTPHeaderField:@"User-Agent"];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        NSString *playUrl = nil;
        if (data) {
            NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            if ([obj isKindOfClass:[NSDictionary class]]) {
                NSString *u = [obj objectForKey:@"url"];
                if ([u isKindOfClass:[NSString class]] && u.length > 0) playUrl = u;
                else if ([[obj objectForKey:@"backup_url"] isKindOfClass:[NSArray class]]) {
                    for (id b in [obj objectForKey:@"backup_url"]) {
                        if ([b isKindOfClass:[NSString class]] && [(NSString *)b length] > 0) { playUrl = b; break; }
                    }
                }
            }
        }
        if (playUrl && playUrl.length > 0) {
            [self playStreamURL:playUrl title:title];
            return;
        }
        NSString *fb = [NSString stringWithFormat:@"http://wwwapi.kugou.com/yy/index.php?r=play/getdata&hash=%@&dfid=-&mid=12345678901234567890123456789012&platid=4&album_id=%@",
                        [self urlEncodeString:hash], [self urlEncodeString:(albumId ? albumId : @"")]];
        NSMutableURLRequest *req2 = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:fb] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:12.0];
        [req2 setValue:@"Mozilla/5.0" forHTTPHeaderField:@"User-Agent"];
        NSString *kgCookie = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_kg_cookie"];
        if (kgCookie && kgCookie.length > 0) [req2 setValue:kgCookie forHTTPHeaderField:@"Cookie"];
        else [req2 setValue:@"kg_mid=12345678901234567890123456789012" forHTTPHeaderField:@"Cookie"];
        [NSURLConnection sendAsynchronousRequest:req2 queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *r2, NSData *d2, NSError *e2) {
            NSString *u2 = nil;
            if (d2) {
                NSDictionary *o2 = [NSJSONSerialization JSONObjectWithData:d2 options:0 error:nil];
                NSDictionary *do2 = [o2 isKindOfClass:[NSDictionary class]] ? [o2 objectForKey:@"data"] : nil;
                if ([do2 isKindOfClass:[NSDictionary class]]) {
                    NSString *pu = [do2 objectForKey:@"play_url"];
                    if ([pu isKindOfClass:[NSString class]] && pu.length > 0) u2 = pu;
                }
            }
            if (u2 && u2.length > 0) {
                [self playStreamURL:u2 title:title];
            } else {
                [self evalJS:@"if(window.onMusicState){window.onMusicState(-1, false, 0, 0, '酷狗该曲目暂无免费音源');}"];
            }
        }];
    }];
}

- (void)playStreamURL:(NSString *)urlStr title:(NSString *)title {
    if (!urlStr || urlStr.length == 0) return;
    [self activateAudioSession];
    if (self.musicPlayer) {
        self.musicPlayer.delegate = nil;
        [self.musicPlayer stop];
        self.musicPlayer = nil;
    }
    if (self.streamPlayer) {
        [self.streamPlayer pause];
        self.streamPlayer = nil;
    }
    NSURL *u = [NSURL URLWithString:urlStr];
    if (!u) return;
    [[NSNotificationCenter defaultCenter] removeObserver:self name:AVPlayerItemDidPlayToEndTimeNotification object:nil];
    self.streamPlayer = [AVPlayer playerWithURL:u];
    if (self.streamPlayer.currentItem) {
        [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(onStreamDidFinish:) name:AVPlayerItemDidPlayToEndTimeNotification object:self.streamPlayer.currentItem];
    }
    [self.streamPlayer play];
    self.isStreamPlaying = YES;
    NSString *safeTitle = title ? title : @"在线流媒体";
    [self evalJS:[NSString stringWithFormat:@"if(window.onMusicState){window.onMusicState(-2, true, 0, 0, '%@');}", [self escapeJSString:safeTitle]]];
}

- (void)onStreamDidFinish:(NSNotification *)note {
    dispatch_async(dispatch_get_main_queue(), ^{
        self.isStreamPlaying = NO;
        [self evalJS:@"if(window.onMusicEnded){window.onMusicEnded();}"];
    });
}

#pragma mark - Voices

- (void)loadVoiceManifest {
    NSMutableDictionary *merged = [NSMutableDictionary dictionary];
    NSString *mPath = [[NSBundle mainBundle] pathForResource:@"manifest" ofType:@"json" inDirectory:@"voices"];
    if (!mPath) {
        mPath = [[[NSBundle mainBundle] resourcePath] stringByAppendingPathComponent:@"voices/manifest.json"];
    }
    if (mPath && [[NSFileManager defaultManager] fileExistsAtPath:mPath]) {
        NSData *d = [NSData dataWithContentsOfFile:mPath];
        if (d) {
            id obj = [NSJSONSerialization JSONObjectWithData:d options:0 error:nil];
            if ([obj isKindOfClass:[NSDictionary class]]) {
                [merged addEntriesFromDictionary:(NSDictionary *)obj];
            }
        }
    }
    // Also scan voices/ directory directly so v2_<lang>_<char>_*.mp3 clips are ALWAYS routed even if manifest.json lacked them
    NSString *voicesDir = [[[NSBundle mainBundle] resourcePath] stringByAppendingPathComponent:@"voices"];
    NSArray *diskFiles = [[NSFileManager defaultManager] contentsOfDirectoryAtPath:voicesDir error:nil];
    if (diskFiles && diskFiles.count > 0) {
        NSArray *sorted = [diskFiles sortedArrayUsingSelector:@selector(compare:)];
        NSDictionary *charMap = [NSDictionary dictionaryWithObjectsAndKeys:
                                 @"1", @"yui", @"2", @"mio", @"3", @"ritsu", @"4", @"mugi", @"5", @"azusa", nil];
        NSMutableDictionary *eventsMap = [NSMutableDictionary dictionary];
        if ([[merged objectForKey:@"events"] isKindOfClass:[NSDictionary class]]) {
            [eventsMap addEntriesFromDictionary:[merged objectForKey:@"events"]];
        }
        NSMutableDictionary *diskCharPrimary = [NSMutableDictionary dictionary];
        NSMutableDictionary *diskCharSecondary = [NSMutableDictionary dictionary];
        NSMutableDictionary *diskTips = [NSMutableDictionary dictionary];
        for (NSString *fn in sorted) {
            if (![fn hasPrefix:@"v2_"] || ![fn hasSuffix:@".mp3"]) continue;
            NSString *rest = [fn substringFromIndex:3]; // <lang>_<char>_<stem>.mp3
            NSRange u1 = [rest rangeOfString:@"_"];
            if (u1.location == NSNotFound) continue;
            NSString *lg = [rest substringToIndex:u1.location];
            if (![lg isEqualToString:@"zh"] && ![lg isEqualToString:@"yue"]) continue;
            NSString *rest2 = [rest substringFromIndex:(u1.location + 1)];
            NSRange u2 = [rest2 rangeOfString:@"_"];
            if (u2.location == NSNotFound) continue;
            NSString *cname = [rest2 substringToIndex:u2.location];
            NSString *cidStr = [charMap objectForKey:cname];
            if (!cidStr) continue;
            NSString *clipFile = [rest2 substringFromIndex:(u2.location + 1)];
            NSString *stem = [clipFile stringByDeletingPathExtension];
            NSString *evKey = [NSString stringWithFormat:@"%@_%@_%@", lg, cidStr, stem];
            if (![eventsMap objectForKey:evKey]) {
                [eventsMap setObject:fn forKey:evKey];
            }
            NSString *ck = [NSString stringWithFormat:@"%@_char_%@", lg, cidStr];
            if ([clipFile hasPrefix:@"mascot_tap"]) {
                NSMutableArray *arr = [diskCharPrimary objectForKey:ck];
                if (!arr) { arr = [NSMutableArray array]; [diskCharPrimary setObject:arr forKey:ck]; }
                [arr addObject:fn];
            } else if ([clipFile hasPrefix:@"encourage"] || [clipFile hasPrefix:@"greet_"] || [clipFile hasPrefix:@"birthday_wish"] || [clipFile hasPrefix:@"good_weather"]) {
                NSMutableArray *arr = [diskCharSecondary objectForKey:ck];
                if (!arr) { arr = [NSMutableArray array]; [diskCharSecondary setObject:arr forKey:ck]; }
                [arr addObject:fn];
            }
            if ([clipFile hasPrefix:@"start_trip"] || [clipFile hasPrefix:@"go_straight"] || [clipFile hasPrefix:@"turn_"] ||
                [clipFile hasPrefix:@"speed_warn"] || [clipFile hasPrefix:@"arrived_"] || [clipFile hasPrefix:@"greet_"] ||
                [clipFile hasPrefix:@"weather_"]) {
                NSString *tk = [NSString stringWithFormat:@"%@_tips", lg];
                NSMutableArray *tArr = [diskTips objectForKey:tk];
                if (!tArr) { tArr = [NSMutableArray array]; [diskTips setObject:tArr forKey:tk]; }
                [tArr addObject:fn];
            }
        }
        if (eventsMap.count > 0) [merged setObject:eventsMap forKey:@"events"];
        NSArray *langs = [NSArray arrayWithObjects:@"zh", @"yue", nil];
        for (NSString *lg in langs) {
            for (int c = 1; c <= 5; c++) {
                NSString *ck = [NSString stringWithFormat:@"%@_char_%d", lg, c];
                NSArray *cur = [merged objectForKey:ck];
                if (![cur isKindOfClass:[NSArray class]] || cur.count == 0) {
                    NSMutableArray *comb = [NSMutableArray array];
                    NSArray *p = [diskCharPrimary objectForKey:ck];
                    NSArray *s = [diskCharSecondary objectForKey:ck];
                    if (p) [comb addObjectsFromArray:p];
                    if (s) [comb addObjectsFromArray:s];
                    if (comb.count > 0) [merged setObject:comb forKey:ck];
                }
            }
            NSString *tk = [NSString stringWithFormat:@"%@_tips", lg];
            NSArray *curT = [merged objectForKey:tk];
            if (![curT isKindOfClass:[NSArray class]] || curT.count == 0) {
                NSArray *dt = [diskTips objectForKey:tk];
                if (dt && dt.count > 0) [merged setObject:dt forKey:tk];
            }
        }
    }
    self.voiceManifest = merged;
}

- (NSString *)currentVoiceLang {
    NSString *lang = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_voice_lang"];
    if ([lang isEqualToString:@"yue"] || [lang isEqualToString:@"ja"] || [lang isEqualToString:@"zh"]) {
        return lang;
    }
    return @"zh";
}

- (void)setActiveVoiceLang:(NSString *)lg {
    if ([lg isEqualToString:@"zh"] || [lg isEqualToString:@"yue"] || [lg isEqualToString:@"ja"]) {
        [[NSUserDefaults standardUserDefaults] setObject:lg forKey:@"htt_voice_lang"];
        [[NSUserDefaults standardUserDefaults] synchronize];
    }
}

- (NSString *)queryParam:(NSString *)key fromQuery:(NSString *)query {
    if (!query || query.length == 0 || !key || key.length == 0) return nil;
    NSString *prefix = [key stringByAppendingString:@"="];
    NSArray *parts = [query componentsSeparatedByString:@"&"];
    for (NSString *p in parts) {
        if ([p hasPrefix:prefix]) {
            NSString *val = [p substringFromIndex:prefix.length];
            NSString *dec = [val stringByReplacingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
            return dec ? dec : val;
        }
    }
    return nil;
}

- (void)playEventVoice:(NSString *)eventKey charId:(NSInteger)charId langOverride:(NSString *)langOverride {
    NSInteger safeId = (charId >= 1 && charId <= 5) ? charId : 1;
    if (langOverride && langOverride.length > 0) [self setActiveVoiceLang:langOverride];
    NSString *lang = [self currentVoiceLang];
    if (![lang isEqualToString:@"ja"] && eventKey.length > 0) {
        NSDictionary *events = [self.voiceManifest objectForKey:@"events"];
        if ([events isKindOfClass:[NSDictionary class]]) {
            NSString *lookup = [NSString stringWithFormat:@"%@_%ld_%@", lang, (long)safeId, eventKey];
            NSString *fname = [events objectForKey:lookup];
            if ([fname isKindOfClass:[NSString class]] && fname.length > 0) {
                [self playBundledVoiceFile:fname];
                return;
            }
        }
    }
    [self playCharVoice:safeId langOverride:lang];
}

- (void)playCharVoice:(NSInteger)charId {
    [self playCharVoice:charId langOverride:nil];
}

- (void)playCharVoice:(NSInteger)charId langOverride:(NSString *)langOverride {
    NSInteger safeId = (charId >= 1 && charId <= 5) ? charId : 1;
    if (langOverride && langOverride.length > 0) [self setActiveVoiceLang:langOverride];
    NSString *lang = [self currentVoiceLang];
    NSString *langKey = [NSString stringWithFormat:@"%@_char_%ld", lang, (long)safeId];
    NSArray *files = [self.voiceManifest objectForKey:langKey];
    if ((![files isKindOfClass:[NSArray class]] || files.count == 0) && ![lang isEqualToString:@"ja"]) {
        // Fallback lookup in events dict for mascot_tap / greet / encourage clips in the selected language
        NSDictionary *events = [self.voiceManifest objectForKey:@"events"];
        if ([events isKindOfClass:[NSDictionary class]]) {
            NSMutableArray *evFallback = [NSMutableArray array];
            NSArray *cands = [NSArray arrayWithObjects:
                              @"mascot_tap_1", @"mascot_tap_2", @"mascot_tap_3",
                              @"encourage_1", @"encourage_2", @"greet_afternoon_tea",
                              @"greet_morning", @"greet_evening", @"birthday_wish", nil];
            for (NSString *stem in cands) {
                NSString *fn = [events objectForKey:[NSString stringWithFormat:@"%@_%ld_%@", lang, (long)safeId, stem]];
                if ([fn isKindOfClass:[NSString class]] && fn.length > 0) [evFallback addObject:fn];
            }
            if (evFallback.count > 0) files = evFallback;
        }
    }
    if (![files isKindOfClass:[NSArray class]] || files.count == 0) {
        files = [self.voiceManifest objectForKey:[NSString stringWithFormat:@"char_%ld", (long)safeId]];
    }
    if (files && files.count > 0) {
        static NSUInteger sCharIdx = 0;
        NSUInteger idx = sCharIdx++;
        while (idx >= files.count) idx -= files.count;
        sCharIdx = idx + 1;
        [self playBundledVoiceFile:[files objectAtIndex:idx]];
    } else {
        [self playChimeFallback];
    }
}

- (void)playTipVoice {
    [self playTipVoiceWithLangOverride:nil];
}

- (void)playTipVoiceWithLangOverride:(NSString *)langOverride {
    if (langOverride && langOverride.length > 0) [self setActiveVoiceLang:langOverride];
    NSString *lang = [self currentVoiceLang];
    NSArray *files = [self.voiceManifest objectForKey:[NSString stringWithFormat:@"%@_tips", lang]];
    if (![files isKindOfClass:[NSArray class]] || files.count == 0) {
        files = [self.voiceManifest objectForKey:@"tips"];
    }
    if (files && files.count > 0) {
        static NSUInteger sTipIdx = 0;
        NSUInteger idx = sTipIdx++;
        while (idx >= files.count) idx -= files.count;
        sTipIdx = idx + 1;
        [self playBundledVoiceFile:[files objectAtIndex:idx]];
    } else {
        [self playChimeFallback];
    }
}

- (void)playBundledVoiceFile:(NSString *)fname {
    [self activateAudioSession];
    NSString *baseName = [fname stringByDeletingPathExtension];
    NSString *ext = [fname pathExtension];
    NSString *path = [[NSBundle mainBundle] pathForResource:baseName ofType:ext inDirectory:@"voices"];
    if (!path) {
        path = [[[NSBundle mainBundle] resourcePath] stringByAppendingPathComponent:[NSString stringWithFormat:@"voices/%@", fname]];
    }
    if (!path || ![[NSFileManager defaultManager] fileExistsAtPath:path]) {
        [self playChimeFallback];
        return;
    }
    if (self.voicePlayer) {
        [self.voicePlayer setDelegate:nil];
        [self.voicePlayer stop];
        self.voicePlayer = nil;
    }
    NSError *err = nil;
    self.voicePlayer = [[[AVAudioPlayer alloc] initWithContentsOfURL:[NSURL fileURLWithPath:path] error:&err] autorelease];
    if (self.voicePlayer && !err) {
        if (self.musicPlayer && self.musicPlayer.isPlaying) {
            self.musicPlayer.volume = 0.22f;
        }
        if (self.streamPlayer && [self.streamPlayer respondsToSelector:@selector(setVolume:)]) {
            self.streamPlayer.volume = 0.22f;
        }
        self.voicePlayer.delegate = self;
        self.voicePlayer.volume = 1.0;
        [self.voicePlayer prepareToPlay];
        [self.voicePlayer play];
    } else {
        [self restoreMusicVolumeAfterVoice];
        [self playChimeFallback];
    }
}

#pragma mark - QQ Coin Binding (Configurable VPS Domain <VPS_DOMAIN>)

- (void)qqRequestBindCode:(NSString *)qq {
    NSString *dom = [self configuredVpsDomain];
    if (!dom) {
        [self evalJS:@"if(window.onQQBindEvent){window.onQQBindEvent('code',false,'开源默认构建未配置远程绑定服务器，可直接使用本地/P2P 功能♪',0,'');}"];
        return;
    }
    NSString *clean = [qq stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    if (clean.length < 5) {
        [self evalJS:@"if(window.onQQBindEvent){window.onQQBindEvent('code',false,'请输入正确的 QQ 号',0,'');}"];
        return;
    }
    NSURL *url = [NSURL URLWithString:[NSString stringWithFormat:@"https://%@/club/bind_code", dom]];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:15.0];
    [req setHTTPMethod:@"POST"];
    [req setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    NSData *body = [NSJSONSerialization dataWithJSONObject:[NSDictionary dictionaryWithObject:clean forKey:@"qq"] options:0 error:nil];
    [req setHTTPBody:body];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        if (err || !data) {
            [self evalJS:@"if(window.onQQBindEvent){window.onQQBindEvent('code',false,'网络请求失败，请稍后重试',0,'');}"];
            return;
        }
        NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        BOOL ok = ([obj isKindOfClass:[NSDictionary class]] && [[obj objectForKey:@"ok"] boolValue]);
        NSString *msg = ok ? @"验证码已通过群机器人私聊发送，请查收并填写" :
            ([obj objectForKey:@"error"] ? [obj objectForKey:@"error"] : @"发送失败，请先在群内发言或开启临时会话");
        [self evalJS:[NSString stringWithFormat:@"if(window.onQQBindEvent){window.onQQBindEvent('code',%@,'%@',0,'');}",
                      ok ? @"true" : @"false", [self escapeJSString:msg]]];
    }];
}

- (void)qqVerifyBindCode:(NSString *)qq code:(NSString *)code {
    NSString *dom = [self configuredVpsDomain];
    if (!dom) {
        [self evalJS:@"if(window.onQQBindEvent){window.onQQBindEvent('verify',false,'未配置绑定服务器域名♪',0,'');}"];
        return;
    }
    NSString *cleanQq = [qq stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    NSString *cleanCode = [code stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    if (cleanQq.length < 5 || cleanCode.length < 4) {
        [self evalJS:@"if(window.onQQBindEvent){window.onQQBindEvent('verify',false,'请输入 QQ 号和验证码',0,'');}"];
        return;
    }
    NSURL *url = [NSURL URLWithString:[NSString stringWithFormat:@"https://%@/club/bind_verify", dom]];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:15.0];
    [req setHTTPMethod:@"POST"];
    [req setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    NSDictionary *payload = [NSDictionary dictionaryWithObjectsAndKeys:cleanQq, @"qq", cleanCode, @"code", nil];
    [req setHTTPBody:[NSJSONSerialization dataWithJSONObject:payload options:0 error:nil]];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        if (err || !data) {
            [self evalJS:@"if(window.onQQBindEvent){window.onQQBindEvent('verify',false,'网络请求失败，请稍后重试',0,'');}"];
            return;
        }
        NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        BOOL ok = ([obj isKindOfClass:[NSDictionary class]] && [[obj objectForKey:@"ok"] boolValue] && [[obj objectForKey:@"token"] isKindOfClass:[NSString class]]);
        if (ok) {
            NSString *tok = [obj objectForKey:@"token"];
            NSInteger coins = [[obj objectForKey:@"coins"] integerValue];
            NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
            [ud setObject:cleanQq forKey:@"htt_qq_uid"];
            [ud setObject:tok forKey:@"htt_qq_token"];
            [ud setInteger:coins forKey:@"htt_qq_coins"];
            [ud synchronize];
            NSString *msg = [NSString stringWithFormat:@"绑定成功！当前 QQ 群金币：%ld", (long)coins];
            [self evalJS:[NSString stringWithFormat:@"if(window.onQQBindEvent){window.onQQBindEvent('verify',true,'%@',%ld,'%@','%@');}",
                          [self escapeJSString:msg], (long)coins, [self escapeJSString:cleanQq], [self escapeJSString:tok]]];
        } else {
            NSString *msg = ([obj isKindOfClass:[NSDictionary class]] && [obj objectForKey:@"error"]) ? [obj objectForKey:@"error"] : @"验证码错误或已过期";
            [self evalJS:[NSString stringWithFormat:@"if(window.onQQBindEvent){window.onQQBindEvent('verify',false,'%@',0,'');}", [self escapeJSString:msg]]];
        }
    }];
}

- (void)qqRefreshCoins {
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    NSString *tok = [ud stringForKey:@"htt_qq_token"];
    NSString *uid = [ud stringForKey:@"htt_qq_uid"] ? [ud stringForKey:@"htt_qq_uid"] : @"";
    NSInteger cachedCoins = [ud integerForKey:@"htt_qq_coins"];
    if (!tok || tok.length == 0 || uid.length == 0) {
        [self evalJS:@"if(window.onQQBindEvent){window.onQQBindEvent('refresh',false,'尚未绑定 QQ 账号',0,'','');}"];
        return;
    }
    NSString *dom = [self configuredVpsDomain];
    if (!dom) {
        [self evalJS:[NSString stringWithFormat:@"if(window.onQQBindEvent){window.onQQBindEvent('refresh',false,'未配置服务器域名，已保留本地缓存金币',%ld,'%@','%@');}",
                      (long)cachedCoins, [self escapeJSString:uid], [self escapeJSString:tok]]];
        return;
    }
    NSString *encTok = (NSString *)CFURLCreateStringByAddingPercentEscapes(NULL, (CFStringRef)tok, NULL, (CFStringRef)@"!*'();:@&=+$,/?%#[]", kCFStringEncodingUTF8);
    [encTok autorelease];
    double ts = [[NSDate date] timeIntervalSince1970] * 1000.0;
    NSString *urlStr = [NSString stringWithFormat:@"https://%@/club/coins?token=%@&_t=%.0f", dom, encTok, ts];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:urlStr]
                                                       cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                   timeoutInterval:10.0];
    [req setValue:@"no-cache" forHTTPHeaderField:@"Cache-Control"];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        if (err || !data) {
            [self evalJS:[NSString stringWithFormat:@"if(window.onQQBindEvent){window.onQQBindEvent('refresh',false,'网络波动，已保留已绑定 QQ 与缓存金币',%ld,'%@','%@');}",
                          (long)cachedCoins, [self escapeJSString:uid], [self escapeJSString:tok]]];
            return;
        }
        NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        if ([obj isKindOfClass:[NSDictionary class]] && [[obj objectForKey:@"ok"] boolValue]) {
            NSInteger coins = [[obj objectForKey:@"coins"] integerValue];
            [ud setInteger:coins forKey:@"htt_qq_coins"];
            [ud synchronize];
            NSString *msg = [NSString stringWithFormat:@"已同步最新 QQ 群金币：%ld", (long)coins];
            [self evalJS:[NSString stringWithFormat:@"if(window.onQQBindEvent){window.onQQBindEvent('refresh',true,'%@',%ld,'%@','%@');}",
                          [self escapeJSString:msg], (long)coins, [self escapeJSString:uid], [self escapeJSString:tok]]];
        } else {
            NSString *rawErr = ([obj isKindOfClass:[NSDictionary class]] && [obj objectForKey:@"error"]) ? [obj objectForKey:@"error"] : @"刷新失败";
            NSString *msg = [NSString stringWithFormat:@"%@（已保留当前绑定状态与缓存金币）", rawErr];
            [self evalJS:[NSString stringWithFormat:@"if(window.onQQBindEvent){window.onQQBindEvent('refresh',false,'%@',%ld,'%@','%@');}",
                          [self escapeJSString:msg], (long)cachedCoins, [self escapeJSString:uid], [self escapeJSString:tok]]];
        }
    }];
}

- (void)qqUnbind {
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    [ud removeObjectForKey:@"htt_qq_uid"];
    [ud removeObjectForKey:@"htt_qq_token"];
    [ud setInteger:0 forKey:@"htt_qq_coins"];
    [ud synchronize];
    [self evalJS:@"if(window.onQQBindEvent){window.onQQBindEvent('unbind',true,'已解除 QQ 群金币绑定',0,'','');}"];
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

    NSString *sysPrompt = [NSString stringWithFormat:@"你是《轻音少女》放课后茶会成员「%@」。请用温柔可爱、简短自然的口吻和部员聊天（每次回复不超过80字）。", persona];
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
                                                   timeoutInterval:25.0];
    [req setHTTPMethod:@"POST"];
    [req setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    [req setValue:[NSString stringWithFormat:@"Bearer %@", apiKey] forHTTPHeaderField:@"Authorization"];
    [req setHTTPBody:bodyData];

    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        if (err || !data) {
            [self evalJS:@"if(window.onCloudAIReply){window.onCloudAIReply(false, '云端请求失败，请检查网络或 API Key');}"];
            return;
        }
        NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        NSArray *choices = [obj isKindOfClass:[NSDictionary class]] ? [obj objectForKey:@"choices"] : nil;
        if ([choices isKindOfClass:[NSArray class]] && choices.count > 0) {
            NSDictionary *msg = [[choices objectAtIndex:0] objectForKey:@"message"];
            NSString *content = [msg objectForKey:@"content"];
            if (content) {
                [self evalJS:[NSString stringWithFormat:@"if(window.onCloudAIReply){window.onCloudAIReply(true, '%@');}", [self escapeJSString:content]]];
                return;
            }
        }
        [self evalJS:@"if(window.onCloudAIReply){window.onCloudAIReply(false, 'API 返回格式异常，请核对模型名称与额度');}"];
    }];
}

#pragma mark - Location (GPS Speedometer)

- (void)setupLocation {
    self.locManager = [[[CLLocationManager alloc] init] autorelease];
    self.locManager.delegate = self;
    self.locManager.desiredAccuracy = kCLLocationAccuracyBestForNavigation;
    if ([self.locManager respondsToSelector:@selector(requestWhenInUseAuthorization)]) {
        [self.locManager performSelector:@selector(requestWhenInUseAuthorization)];
    }
    [self.locManager startUpdatingLocation];
}

static double s_lastWeatherLat = 22.3193;
static double s_lastWeatherLon = 114.1694;
static double s_lastFetchedWeatherLat = 0.0;
static double s_lastFetchedWeatherLon = 0.0;

- (void)fetchWeatherForLat:(double)lat lon:(double)lon force:(BOOL)force {
    if (!force && fabs(lat - s_lastFetchedWeatherLat) < 0.02 && fabs(lon - s_lastFetchedWeatherLon) < 0.02) {
        return;
    }
    s_lastFetchedWeatherLat = lat;
    s_lastFetchedWeatherLon = lon;
    NSString *uStr = [NSString stringWithFormat:@"https://api.open-meteo.com/v1/forecast?latitude=%.4f&longitude=%.4f&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=auto&forecast_days=1", lat, lon];
    NSURLRequest *req = [NSURLRequest requestWithURL:[NSURL URLWithString:uStr] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:8.0];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        NSInteger code = [resp isKindOfClass:[NSHTTPURLResponse class]] ? [(NSHTTPURLResponse *)resp statusCode] : 200;
        if (!data || err || code < 200 || code >= 300) {
            NSString *httpStr = [uStr stringByReplacingOccurrencesOfString:@"https://" withString:@"http://"];
            NSURLRequest *hReq = [NSURLRequest requestWithURL:[NSURL URLWithString:httpStr] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:8.0];
            [NSURLConnection sendAsynchronousRequest:hReq queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *r2, NSData *d2, NSError *e2) {
                NSInteger c2 = [r2 isKindOfClass:[NSHTTPURLResponse class]] ? [(NSHTTPURLResponse *)r2 statusCode] : 200;
                if (d2 && !e2 && c2 >= 200 && c2 < 300) {
                    id parsed2 = [NSJSONSerialization JSONObjectWithData:d2 options:0 error:nil];
                    if ([parsed2 isKindOfClass:[NSDictionary class]]) {
                        NSString *raw = [[[NSString alloc] initWithData:d2 encoding:NSUTF8StringEncoding] autorelease];
                        if (raw) [self evalJS:[NSString stringWithFormat:@"if(window.onNativeWeather){window.onNativeWeather(%@);}", raw]];
                    }
                }
            }];
            return;
        }
        id parsed = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        if ([parsed isKindOfClass:[NSDictionary class]]) {
            NSString *raw = [[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] autorelease];
            if (raw) {
                [self evalJS:[NSString stringWithFormat:@"if(window.onNativeWeather){window.onNativeWeather(%@);}", raw]];
            }
        }
    }];
}

- (void)handleLegacyLocationUpdate:(CLLocation *)loc {
    if (!loc || loc.horizontalAccuracy < 0 || loc.horizontalAccuracy > 120.0) return;
    s_lastWeatherLat = loc.coordinate.latitude;
    s_lastWeatherLon = loc.coordinate.longitude;
    double speedKmh = (loc.speed >= 0.8) ? (loc.speed * 3.6) : 0.0;
    double course = (loc.course >= 0) ? loc.course : 0.0;
    NSString *js = [NSString stringWithFormat:@"if(window.onNativeGPS){window.onNativeGPS(%.1f, %.1f);}", speedKmh, course];
    [self evalJS:js];
    [self fetchWeatherForLat:s_lastWeatherLat lon:s_lastWeatherLon force:NO];
}

- (void)locationManager:(CLLocationManager *)manager didUpdateLocations:(NSArray *)locations {
    [self handleLegacyLocationUpdate:[locations lastObject]];
}

- (void)locationManager:(CLLocationManager *)manager didUpdateToLocation:(CLLocation *)newLocation fromLocation:(CLLocation *)oldLocation {
    [self handleLegacyLocationUpdate:newLocation];
}


#pragma mark - NetEase & Kugou In-App Login (iOS 6-9 UIWebView)

- (void)openLoginOverlay:(NSString *)provider {
    [self closeLoginOverlay];
    self.loginProvider = provider;
    CGRect bounds = self.view.bounds;
    _loginOverlay = [[UIView alloc] initWithFrame:bounds];
    _loginOverlay.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    _loginOverlay.backgroundColor = [UIColor colorWithRed:0.08 green:0.08 blue:0.10 alpha:1.0];

    CGFloat topOff = ([[[UIDevice currentDevice] systemVersion] floatValue] >= 7.0f) ? 20.0f : 0.0f;
    UIView *bar = [[UIView alloc] initWithFrame:CGRectMake(0, topOff, bounds.size.width, 42)];
    bar.autoresizingMask = UIViewAutoresizingFlexibleWidth;
    bar.backgroundColor = [UIColor colorWithRed:0.14 green:0.12 blue:0.11 alpha:1.0];

    UIButton *cancelBtn = [UIButton buttonWithType:UIButtonTypeCustom];
    cancelBtn.frame = CGRectMake(8, 6, 56, 30);
    [cancelBtn setTitle:@"取消" forState:UIControlStateNormal];
    cancelBtn.titleLabel.font = [UIFont boldSystemFontOfSize:13];
    [cancelBtn setTitleColor:[UIColor lightGrayColor] forState:UIControlStateNormal];
    [cancelBtn addTarget:self action:@selector(closeLoginOverlay) forControlEvents:UIControlEventTouchUpInside];
    [bar addSubview:cancelBtn];

    UILabel *lbl = [[UILabel alloc] initWithFrame:CGRectMake(68, 6, bounds.size.width - 172, 30)];
    lbl.autoresizingMask = UIViewAutoresizingFlexibleWidth;
    lbl.backgroundColor = [UIColor clearColor];
    lbl.textColor = [UIColor colorWithRed:0.98 green:0.82 blue:0.30 alpha:1.0];
    lbl.font = [UIFont boldSystemFontOfSize:13];
    lbl.textAlignment = NSTextAlignmentCenter;
    lbl.text = [provider isEqualToString:@"kugou"] ? @"登录酷狗音乐" : @"登录网易云音乐";
    [bar addSubview:lbl];
    [lbl release];

    UIButton *doneBtn = [UIButton buttonWithType:UIButtonTypeCustom];
    doneBtn.frame = CGRectMake(bounds.size.width - 102, 6, 94, 30);
    doneBtn.autoresizingMask = UIViewAutoresizingFlexibleLeftMargin;
    doneBtn.backgroundColor = [UIColor colorWithRed:0.98 green:0.80 blue:0.28 alpha:1.0];
    doneBtn.layer.cornerRadius = 6;
    [doneBtn setTitle:@"完成并同步" forState:UIControlStateNormal];
    [doneBtn setTitleColor:[UIColor blackColor] forState:UIControlStateNormal];
    doneBtn.titleLabel.font = [UIFont boldSystemFontOfSize:12];
    [doneBtn addTarget:self action:@selector(finishLoginAndSync) forControlEvents:UIControlEventTouchUpInside];
    [bar addSubview:doneBtn];

    [_loginOverlay addSubview:bar];
    [bar release];

    _loginWebView = [[UIWebView alloc] initWithFrame:CGRectMake(0, 62, bounds.size.width, bounds.size.height - 62)];
    _loginWebView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    _loginWebView.scalesPageToFit = YES;
    _loginWebView.delegate = self;
    _loginWebView.tag = 8899;
    NSString *loginUrl = [provider isEqualToString:@"kugou"] ? @"https://m.kugou.com/" : @"https://music.163.com/m/login";
    [_loginWebView loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:loginUrl]]];
    [_loginOverlay addSubview:_loginWebView];

    [self.view addSubview:_loginOverlay];
}

- (void)closeLoginOverlay {
    if (_loginWebView) {
        _loginWebView.delegate = nil;
        [_loginWebView stopLoading];
        [_loginWebView release];
        _loginWebView = nil;
    }
    if (_loginOverlay) {
        [_loginOverlay removeFromSuperview];
        [_loginOverlay release];
        _loginOverlay = nil;
    }
    self.loginProvider = nil;
}

- (void)finishLoginAndSync {
    NSString *prov = _loginProvider ? [[_loginProvider copy] autorelease] : @"netease";
    NSHTTPCookieStorage *storage = [NSHTTPCookieStorage sharedHTTPCookieStorage];
    NSMutableArray *pairs = [NSMutableArray array];
    for (NSHTTPCookie *c in [storage cookies]) {
        NSString *dom = c.domain ? c.domain : @"";
        if ([prov isEqualToString:@"kugou"]) {
            if ([dom rangeOfString:@"kugou"].location != NSNotFound) {
                [pairs addObject:[NSString stringWithFormat:@"%@=%@", c.name, c.value]];
            }
        } else {
            if ([dom rangeOfString:@"163.com"].location != NSNotFound || [dom rangeOfString:@"netease"].location != NSNotFound) {
                [pairs addObject:[NSString stringWithFormat:@"%@=%@", c.name, c.value]];
            }
        }
    }
    NSString *cookieStr = [pairs componentsJoinedByString:@"; "];
    [self closeLoginOverlay];
    if (cookieStr.length == 0) {
        [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('%@',false,'未检测到登录Cookie，请先完成登录后再点完成',[]);}", prov]];
        return;
    }
    if ([prov isEqualToString:@"kugou"]) {
        [[NSUserDefaults standardUserDefaults] setObject:cookieStr forKey:@"htt_kg_cookie"];
        [[NSUserDefaults standardUserDefaults] synchronize];
        [self evalJS:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('kugou',true,'酷狗已登录',[]);}"];
    } else {
        [[NSUserDefaults standardUserDefaults] setObject:cookieStr forKey:@"htt_ne_cookie"];
        [[NSUserDefaults standardUserDefaults] synchronize];
        [self fetchNeteaseAccountAndPlaylists:cookieStr];
    }
}

- (void)fetchNeteaseAccountAndPlaylists:(NSString *)cookie {
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:@"http://music.163.com/api/nuser/account/get"] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:10.0];
    [req setValue:@"Mozilla/5.0" forHTTPHeaderField:@"User-Agent"];
    [req setValue:@"http://music.163.com/" forHTTPHeaderField:@"Referer"];
    [req setValue:cookie forHTTPHeaderField:@"Cookie"];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        NSString *nick = @"网易云用户";
        NSString *uid = @"";
        if (data) {
            NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            NSDictionary *prof = [obj isKindOfClass:[NSDictionary class]] ? [obj objectForKey:@"profile"] : nil;
            if ([prof isKindOfClass:[NSDictionary class]]) {
                if ([prof objectForKey:@"nickname"]) nick = [NSString stringWithFormat:@"%@", [prof objectForKey:@"nickname"]];
                if ([prof objectForKey:@"userId"]) uid = [NSString stringWithFormat:@"%@", [prof objectForKey:@"userId"]];
            }
        }
        if (uid.length == 0) {
            NSString *savedUid = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_ne_uid"];
            if (savedUid && savedUid.length > 0) uid = savedUid;
            NSString *savedNick = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_ne_nick"];
            if (savedNick.length > 0 && [nick isEqualToString:@"网易云用户"]) nick = savedNick;
        }
        [[NSUserDefaults standardUserDefaults] setObject:nick forKey:@"htt_ne_nick"];
        if (uid.length > 0) {
            [[NSUserDefaults standardUserDefaults] setObject:uid forKey:@"htt_ne_uid"];
        }
        [[NSUserDefaults standardUserDefaults] synchronize];
        if (uid.length == 0) {
            [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('netease',true,'%@',[]);}", [self escapeJSString:nick]]];
            return;
        }
        void (^parseAndEmitNE)(NSData *, void (^)(void)) = ^(NSData *d2, void (^onEmpty)(void)) {
            NSMutableArray *pls = [NSMutableArray array];
            if (d2) {
                NSDictionary *o2 = [NSJSONSerialization JSONObjectWithData:d2 options:0 error:nil];
                NSArray *arr = [o2 isKindOfClass:[NSDictionary class]] ? [o2 objectForKey:@"playlist"] : nil;
                if ([arr isKindOfClass:[NSArray class]]) {
                    for (NSDictionary *item in arr) {
                        id pid = [item objectForKey:@"id"];
                        NSString *pname = [item objectForKey:@"name"];
                        if (pid && pname) {
                            [pls addObject:@{@"id": [NSString stringWithFormat:@"%@", pid], @"name": pname}];
                        }
                    }
                }
            }
            if (pls.count == 0 && onEmpty) { onEmpty(); return; }
            NSData *pd = [NSJSONSerialization dataWithJSONObject:pls options:0 error:nil];
            NSString *pStr = pd ? [[[NSString alloc] initWithData:pd encoding:NSUTF8StringEncoding] autorelease] : @"[]";
            [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('netease',true,'%@',%@);}", [self escapeJSString:nick], pStr]];
        };
        NSString *plUrl1 = [NSString stringWithFormat:@"http://music.163.com/api/user/playlist?uid=%@&offset=0&limit=30", uid];
        NSMutableURLRequest *pReq = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:plUrl1] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:10.0];
        [pReq setValue:@"Mozilla/5.0" forHTTPHeaderField:@"User-Agent"];
        [pReq setValue:@"http://music.163.com/" forHTTPHeaderField:@"Referer"];
        [pReq setValue:cookie forHTTPHeaderField:@"Cookie"];
        [NSURLConnection sendAsynchronousRequest:pReq queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *r2, NSData *d2, NSError *e2) {
            parseAndEmitNE(d2, ^{
                NSString *plUrl2 = [NSString stringWithFormat:@"http://interface.music.163.com/api/user/playlist?uid=%@&offset=0&limit=30", uid];
                NSMutableURLRequest *pReq2 = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:plUrl2] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:10.0];
                [pReq2 setValue:@"Mozilla/5.0" forHTTPHeaderField:@"User-Agent"];
                [pReq2 setValue:@"http://music.163.com/" forHTTPHeaderField:@"Referer"];
                [pReq2 setValue:cookie forHTTPHeaderField:@"Cookie"];
                [NSURLConnection sendAsynchronousRequest:pReq2 queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *r3, NSData *d3, NSError *e3) {
                    parseAndEmitNE(d3, ^{
                        NSString *plUrl3 = [NSString stringWithFormat:@"https://music.163.com/api/user/playlist?uid=%@&limit=30", uid];
                        NSMutableURLRequest *pReq3 = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:plUrl3] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:10.0];
                        [pReq3 setValue:@"Mozilla/5.0" forHTTPHeaderField:@"User-Agent"];
                        [pReq3 setValue:@"https://music.163.com/" forHTTPHeaderField:@"Referer"];
                        [pReq3 setValue:cookie forHTTPHeaderField:@"Cookie"];
                        [NSURLConnection sendAsynchronousRequest:pReq3 queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *r4, NSData *d4, NSError *e4) {
                            parseAndEmitNE(d4, nil);
                        }];
                    });
                }];
            });
        }];
    }];
}


- (void)sendNeteaseSMS:(NSString *)phone {
    NSString *clean = phone ? [phone stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] : @"";
    if (clean.length < 6) {
        [self evalJS:@"if(window.onLegacySMSResult){window.onLegacySMSResult(false,'请输入正确的手机号');}"];
        return;
    }
    NSString *u = [NSString stringWithFormat:@"http://music.163.com/api/sms/sent?cellphone=%@&ctcode=86", [self urlEncodeString:clean]];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:u] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:10.0];
    [req setValue:@"Mozilla/5.0" forHTTPHeaderField:@"User-Agent"];
    [req setValue:@"http://music.163.com/" forHTTPHeaderField:@"Referer"];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        if (!data || err) {
            [self evalJS:@"if(window.onLegacySMSResult){window.onLegacySMSResult(false,'验证码发送失败，请检查网络');}"];
            return;
        }
        NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        NSInteger code = [obj isKindOfClass:[NSDictionary class]] ? [[obj objectForKey:@"code"] integerValue] : -1;
        if (code == 200) {
            [self evalJS:@"if(window.onLegacySMSResult){window.onLegacySMSResult(true,'验证码已发送，请查收短信');}"];
        } else {
            NSString *msg = ([obj isKindOfClass:[NSDictionary class]] && [obj objectForKey:@"message"]) ? [obj objectForKey:@"message"] : @"发送失败，请稍后重试";
            [self evalJS:[NSString stringWithFormat:@"if(window.onLegacySMSResult){window.onLegacySMSResult(false,'%@');}", [self escapeJSString:msg]]];
        }
    }];
}

- (void)loginNeteasePhone:(NSString *)phone code:(NSString *)smsCode {
    NSString *p = phone ? [phone stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] : @"";
    NSString *c = smsCode ? [smsCode stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] : @"";
    if (p.length < 6 || c.length < 4) {
        [self evalJS:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('netease',false,'请输入手机号和验证码',[]);}"];
        return;
    }
    NSString *u = [NSString stringWithFormat:@"http://music.163.com/api/login/cellphone?phone=%@&captcha=%@&countrycode=86", [self urlEncodeString:p], [self urlEncodeString:c]];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:u] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:12.0];
    [req setValue:@"Mozilla/5.0" forHTTPHeaderField:@"User-Agent"];
    [req setValue:@"http://music.163.com/" forHTTPHeaderField:@"Referer"];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        if (!data || err) {
            [self evalJS:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('netease',false,'登录请求失败，请检查网络',[]);}"];
            return;
        }
        NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        NSInteger code = [obj isKindOfClass:[NSDictionary class]] ? [[obj objectForKey:@"code"] integerValue] : -1;
        if (code == 200) {
            NSMutableArray *pairs = [NSMutableArray array];
            if ([resp isKindOfClass:[NSHTTPURLResponse class]]) {
                NSHTTPURLResponse *hr = (NSHTTPURLResponse *)resp;
                NSArray *cks = [NSHTTPCookie cookiesWithResponseHeaderFields:[hr allHeaderFields] forURL:resp.URL];
                for (NSHTTPCookie *ck in cks) {
                    [pairs addObject:[NSString stringWithFormat:@"%@=%@", ck.name, ck.value]];
                }
            }
            NSString *cookieStr = [pairs componentsJoinedByString:@"; "];
            if (cookieStr.length == 0) {
                NSString *tk = [obj objectForKey:@"cookie"];
                if ([tk isKindOfClass:[NSString class]]) cookieStr = tk;
            }
            if (cookieStr.length > 0) {
                [[NSUserDefaults standardUserDefaults] setObject:cookieStr forKey:@"htt_ne_cookie"];
                [[NSUserDefaults standardUserDefaults] synchronize];
                [self fetchNeteaseAccountAndPlaylists:cookieStr];
            } else {
                [self evalJS:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('netease',true,'网易云已登录',[]);}"];
            }
        } else {
            NSString *msg = ([obj isKindOfClass:[NSDictionary class]] && [obj objectForKey:@"message"]) ? [obj objectForKey:@"message"] : @"验证码错误或登录受限";
            [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('netease',false,'%@',[]);}", [self escapeJSString:msg]]];
        }
    }];
}


#pragma mark - Native QR Code Login (NetEase & Kugou)

- (void)stopQRPolling {
    if (self.qrPollTimer) {
        [self.qrPollTimer invalidate];
        self.qrPollTimer = nil;
    }
    self.qrActiveKey = nil;
    self.qrActiveProv = nil;
}

- (void)startQRLoginForProvider:(NSString *)prov {
    [self stopQRPolling];
    self.qrActiveProv = prov ? prov : @"netease";
    if ([self.qrActiveProv isEqualToString:@"kugou"]) {
        [self startKugouQRLogin];
    } else {
        [self startNeteaseQRLogin];
    }
}

- (NSString *)base64FromData:(NSData *)data {
    if (!data || data.length == 0) return @"";
    if ([data respondsToSelector:@selector(base64EncodedStringWithOptions:)]) {
        return [data base64EncodedStringWithOptions:0];
    }
    static const char tbl[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const uint8_t *bytes = (const uint8_t *)[data bytes];
    NSUInteger len = [data length];
    NSMutableString *out = [NSMutableString stringWithCapacity:((len + 2) / 3) * 4];
    for (NSUInteger i = 0; i < len; i += 3) {
        uint32_t b0 = bytes[i];
        uint32_t b1 = (i + 1 < len) ? bytes[i + 1] : 0;
        uint32_t b2 = (i + 2 < len) ? bytes[i + 2] : 0;
        uint32_t triple = (b0 << 16) | (b1 << 8) | b2;
        [out appendFormat:@"%c%c%c%c",
            tbl[(triple >> 18) & 0x3F],
            tbl[(triple >> 12) & 0x3F],
            (i + 1 < len) ? tbl[(triple >> 6) & 0x3F] : '=',
            (i + 2 < len) ? tbl[triple & 0x3F] : '='];
    }
    return out;
}

- (NSString *)md5Hex:(NSString *)input {
    if (!input) return @"";
    const char *cStr = [input UTF8String];
    if (!cStr) return @"";
    unsigned char digest[CC_MD5_DIGEST_LENGTH];
    CC_MD5(cStr, (CC_LONG)strlen(cStr), digest);
    NSMutableString *ms = [NSMutableString stringWithCapacity:CC_MD5_DIGEST_LENGTH * 2];
    for (int i = 0; i < CC_MD5_DIGEST_LENGTH; i++) {
        [ms appendFormat:@"%02x", digest[i]];
    }
    return ms;
}

static NSMutableArray *s_diagLogs = nil;
- (NSString *)sanitizeDiagText:(NSString *)raw {
    if (!raw || raw.length == 0) return @"";
    NSMutableString *out = [NSMutableString stringWithString:raw];
    NSArray *rules = @[
        @[@"(MUSIC_U|__csrf|SAPISID|token|KugooID)=([^;\\s&]+)", @"$1=***"],
        @[@"sk-[A-Za-z0-9_-]{8,}", @"sk-***"],
        @[@"(Bearer\\s+)[A-Za-z0-9._-]+", @"$1***"]
    ];
    for (NSArray *r in rules) {
        NSRegularExpression *rx = [NSRegularExpression regularExpressionWithPattern:[r objectAtIndex:0]
                                                                           options:NSRegularExpressionCaseInsensitive
                                                                             error:nil];
        if (rx) {
            [rx replaceMatchesInString:out options:0 range:NSMakeRange(0, out.length) withTemplate:[r objectAtIndex:1]];
        }
    }
    return out;
}

- (void)logDiag:(NSString *)tag msg:(NSString *)msg {
    if (!s_diagLogs) s_diagLogs = [[NSMutableArray alloc] init];
    NSString *safeMsg = [self sanitizeDiagText:(msg ?: @"")];
    NSString *line = [NSString stringWithFormat:@"[%ld] [%@] %@", (long)time(NULL), tag ?: @"APP", safeMsg];
    [s_diagLogs addObject:line];
    if (s_diagLogs.count > 80) [s_diagLogs removeObjectAtIndex:0];
}

- (void)performLanSyncHost:(NSString *)host pin:(NSString *)pin {
    NSString *cleanHost = [host stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    if (cleanHost.length == 0) return;
    if ([cleanHost rangeOfString:@":"].location == NSNotFound) {
        cleanHost = [cleanHost stringByAppendingString:@":18923"];
    }
    NSString *uStr = [NSString stringWithFormat:@"http://%@/sync?pin=%@", cleanHost, [self urlEncodeString:(pin ?: @"")]];
    [self logDiag:@"LANSync" msg:[NSString stringWithFormat:@"Requesting %@", cleanHost]];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:uStr] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:8.0];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        if (!data || err) {
            [self logDiag:@"LANSync" msg:@"Connection failed"];
            [self evalJS:@"if(window.onLegacyMusicStatus){window.onLegacyMusicStatus('⚠️ 局域网连接失败，请确认同一Wi-Fi与IP/PIN');}"];
            return;
        }
        NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        if (![obj isKindOfClass:[NSDictionary class]] || ![[obj objectForKey:@"ok"] boolValue]) {
            NSString *e = [obj isKindOfClass:[NSDictionary class]] ? ([obj objectForKey:@"error"] ?: @"PIN错误") : @"响应无效";
            [self logDiag:@"LANSync" msg:e];
            [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyMusicStatus){window.onLegacyMusicStatus('⚠️ 同步失败：%@');}", [self escapeJSString:e]]];
            return;
        }
        NSString *neC = [obj objectForKey:@"ne_cookie"] ?: @"";
        NSString *neNick = [obj objectForKey:@"ne_nick"] ?: @"";
        NSString *neUid = [obj objectForKey:@"ne_uid"] ?: @"";
        NSArray *nePls = [[obj objectForKey:@"ne_playlists"] isKindOfClass:[NSArray class]] ? [obj objectForKey:@"ne_playlists"] : @[];
        NSString *kgC = [obj objectForKey:@"kg_cookie"] ?: @"";
        NSArray *kgPls = [[obj objectForKey:@"kg_playlists"] isKindOfClass:[NSArray class]] ? [obj objectForKey:@"kg_playlists"] : @[];
        if (neC.length > 0) {
            [[NSUserDefaults standardUserDefaults] setObject:neC forKey:@"htt_ne_cookie"];
            if (neNick.length > 0) [[NSUserDefaults standardUserDefaults] setObject:neNick forKey:@"htt_ne_nick"];
            if (neUid.length > 0) [[NSUserDefaults standardUserDefaults] setObject:neUid forKey:@"htt_ne_uid"];
            NSData *pd = [NSJSONSerialization dataWithJSONObject:nePls options:0 error:nil];
            NSString *pStr = pd ? [[[NSString alloc] initWithData:pd encoding:NSUTF8StringEncoding] autorelease] : @"[]";
            [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('netease',true,'%@',%@);}", [self escapeJSString:(neNick.length > 0 ? neNick : @"网易云用户")], pStr]];
        }
        if (kgC.length > 0) {
            [[NSUserDefaults standardUserDefaults] setObject:kgC forKey:@"htt_kg_cookie"];
            [[NSUserDefaults standardUserDefaults] setObject:@"酷狗用户" forKey:@"htt_kg_nick"];
            NSData *kd = [NSJSONSerialization dataWithJSONObject:kgPls options:0 error:nil];
            NSString *kStr = kd ? [[[NSString alloc] initWithData:kd encoding:NSUTF8StringEncoding] autorelease] : @"[]";
            [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('kugou',true,'酷狗用户',%@);}", kStr]];
        }
        [[NSUserDefaults standardUserDefaults] synchronize];
        [self logDiag:@"LANSync" msg:@"Sync success"];
        [self evalJS:@"if(window.onLegacyMusicStatus){window.onLegacyMusicStatus('✅ 已从主力机局域网同步歌单与账号！');}"];
    }];
}

- (NSString *)kugouDeviceDfid {
    NSString *df = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_kg_dfid"];
    if (df && df.length == 24) return df;
    NSString *seed = [NSString stringWithFormat:@"htt_dfid_%ld_%u", (long)time(NULL), arc4random()];
    df = [[[self md5Hex:seed] uppercaseString] substringToIndex:24];
    [[NSUserDefaults standardUserDefaults] setObject:df forKey:@"htt_kg_dfid"];
    [[NSUserDefaults standardUserDefaults] synchronize];
    return df;
}

- (NSString *)kugouDeviceMid {
    NSString *mid = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_kg_mid"];
    if (mid && mid.length >= 16) return mid;
    NSString *seed = [NSString stringWithFormat:@"htt_mid_%ld_%u", (long)time(NULL), arc4random()];
    mid = [self md5Hex:seed];
    [[NSUserDefaults standardUserDefaults] setObject:mid forKey:@"htt_kg_mid"];
    [[NSUserDefaults standardUserDefaults] synchronize];
    return mid;
}

- (NSString *)signedKugouURL:(NSString *)basePath params:(NSDictionary *)params {
    NSArray *keys = [[params allKeys] sortedArrayUsingSelector:@selector(compare:)];
    NSMutableString *raw = [NSMutableString stringWithString:@"NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt"];
    NSMutableArray *qParts = [NSMutableArray array];
    for (NSString *k in keys) {
        NSString *v = [NSString stringWithFormat:@"%@", [params objectForKey:k]];
        [raw appendFormat:@"%@=%@", k, v];
        [qParts addObject:[NSString stringWithFormat:@"%@=%@", k, [self urlEncodeString:v]]];
    }
    [raw appendString:@"NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt"];
    NSString *sig = [self md5Hex:raw];
    [qParts addObject:[NSString stringWithFormat:@"signature=%@", sig]];
    return [NSString stringWithFormat:@"%@?%@", basePath, [qParts componentsJoinedByString:@"&"]];
}

- (NSString *)signedKugouAndroidURL:(NSString *)basePath params:(NSDictionary *)params bodyStr:(NSString *)bodyStr {
    NSArray *keys = [[params allKeys] sortedArrayUsingSelector:@selector(compare:)];
    NSMutableString *raw = [NSMutableString stringWithString:@"OIlwieks28dk2k092lksi2UIkp"];
    NSMutableArray *qParts = [NSMutableArray array];
    for (NSString *k in keys) {
        NSString *v = [NSString stringWithFormat:@"%@", [params objectForKey:k]];
        [raw appendFormat:@"%@=%@", k, v];
        [qParts addObject:[NSString stringWithFormat:@"%@=%@", k, [self urlEncodeString:v]]];
    }
    if (bodyStr && bodyStr.length > 0) {
        [raw appendString:bodyStr];
    }
    [raw appendString:@"OIlwieks28dk2k092lksi2UIkp"];
    NSString *sig = [self md5Hex:raw];
    [qParts addObject:[NSString stringWithFormat:@"signature=%@", sig]];
    return [NSString stringWithFormat:@"%@?%@", basePath, [qParts componentsJoinedByString:@"&"]];
}

- (void)renderQRImageForText:(NSString *)qrText prov:(NSString *)prov statusMsg:(NSString *)msg {
    NSString *imgUrl = [NSString stringWithFormat:@"http://api.qrserver.com/v1/create-qr-code/?size=180x180&data=%@", [self urlEncodeString:qrText]];
    NSURLRequest *req = [NSURLRequest requestWithURL:[NSURL URLWithString:imgUrl] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:10.0];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        if (!data || err || data.length < 100) {
            NSString *fbUrl = [NSString stringWithFormat:@"http://quickchart.io/qr?size=180&text=%@", [self urlEncodeString:qrText]];
            NSURLRequest *req2 = [NSURLRequest requestWithURL:[NSURL URLWithString:fbUrl] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:10.0];
            [NSURLConnection sendAsynchronousRequest:req2 queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *r2, NSData *d2, NSError *e2) {
                if (!d2 || e2 || d2.length < 100) {
                    [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyQRCode){window.onLegacyQRCode('%@',false,'','二维码图片生成失败，请点击刷新重试');}", prov]];
                    return;
                }
                NSString *b64 = [self base64FromData:d2];
                NSString *dataUri = [NSString stringWithFormat:@"data:image/png;base64,%@", b64];
                [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyQRCode){window.onLegacyQRCode('%@',true,'%@','%@');}", prov, dataUri, [self escapeJSString:msg]]];
            }];
            return;
        }
        NSString *b64 = [self base64FromData:data];
        NSString *dataUri = [NSString stringWithFormat:@"data:image/png;base64,%@", b64];
        [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyQRCode){window.onLegacyQRCode('%@',true,'%@','%@');}", prov, dataUri, [self escapeJSString:msg]]];
    }];
}

- (void)startNeteaseQRLogin {
    NSURL *u = [NSURL URLWithString:@"http://interface.music.163.com/api/login/qrcode/unikey?type=3"];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:u cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:10.0];
    [req setValue:@"NeteaseMusicDesktop/3.0.18" forHTTPHeaderField:@"User-Agent"];
    [req setValue:@"http://music.163.com/" forHTTPHeaderField:@"Referer"];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        NSDictionary *obj = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
        NSString *unikey = [obj isKindOfClass:[NSDictionary class]] ? [obj objectForKey:@"unikey"] : nil;
        if (!unikey || unikey.length == 0) {
            [self evalJS:@"if(window.onLegacyQRCode){window.onLegacyQRCode('netease',false,'','获取网易云二维码失败，请检查网络');}"];
            return;
        }
        self.qrActiveKey = unikey;
        NSString *qrContent = [NSString stringWithFormat:@"https://music.163.com/login?codekey=%@", unikey];
        [self renderQRImageForText:qrContent prov:@"netease" statusMsg:@"请使用另一台手机的【网易云音乐 App】扫码确认"];
        self.qrPollTimer = HTTWeakScheduledTimer(2.2, self, @selector(pollQRStatus), YES);
    }];
}

- (void)startKugouQRLogin {
    NSString *ts = [NSString stringWithFormat:@"%ld000", (long)time(NULL)];
    NSString *dfid = [self kugouDeviceDfid];
    NSString *mid = [self kugouDeviceMid];
    NSDictionary *params = @{
        @"appid": @"1001",
        @"clienttime": ts,
        @"clientver": @"8131",
        @"dfid": dfid,
        @"mid": mid,
        @"plat": @"4",
        @"srcappid": @"2919",
        @"type": @"1",
        @"uuid": mid
    };
    NSString *httpUrl = [self signedKugouURL:@"http://login-user.kugou.com/v2/qrcode" params:params];
    NSString *httpsUrl = [self signedKugouURL:@"https://login-user.kugou.com/v2/qrcode" params:params];
    void (^handleResp)(NSData *) = ^(NSData *data) {
        NSDictionary *obj = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
        NSDictionary *d = [obj isKindOfClass:[NSDictionary class]] ? [obj objectForKey:@"data"] : nil;
        NSString *qkey = [d isKindOfClass:[NSDictionary class]] ? [d objectForKey:@"qrcode"] : nil;
        NSString *qimg = [d isKindOfClass:[NSDictionary class]] ? [d objectForKey:@"qrcode_img"] : nil;
        if (!qkey || qkey.length == 0) {
            [self evalJS:@"if(window.onLegacyQRCode){window.onLegacyQRCode('kugou',false,'','获取酷狗二维码失败，请点击刷新重试');}"];
            return;
        }
        self.qrActiveKey = qkey;
        if ([qimg isKindOfClass:[NSString class]] && qimg.length > 30) {
            NSString *src = [qimg hasPrefix:@"data:"] ? qimg : [NSString stringWithFormat:@"data:image/png;base64,%@", qimg];
            [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyQRCode){window.onLegacyQRCode('kugou',true,'%@','请使用手机【酷狗音乐 App】扫一扫确认');}", src]];
        } else {
            NSString *qrUrl = [NSString stringWithFormat:@"https://h5.kugou.com/apps/loginQRCode/html/index.html?qrcode=%@", qkey];
            [self renderQRImageForText:qrUrl prov:@"kugou" statusMsg:@"请使用手机【酷狗音乐 App】扫一扫确认"];
        }
        self.qrPollTimer = HTTWeakScheduledTimer(2.2, self, @selector(pollQRStatus), YES);
    };
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:httpUrl] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:8.0];
    [req setValue:@"Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X)" forHTTPHeaderField:@"User-Agent"];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        NSDictionary *obj = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
        if ([obj isKindOfClass:[NSDictionary class]] && [[obj objectForKey:@"data"] isKindOfClass:[NSDictionary class]]) {
            handleResp(data);
        } else {
            NSMutableURLRequest *req2 = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:httpsUrl] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:8.0];
            [req2 setValue:@"Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X)" forHTTPHeaderField:@"User-Agent"];
            [NSURLConnection sendAsynchronousRequest:req2 queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *r2, NSData *d2, NSError *e2) {
                handleResp(d2);
            }];
        }
    }];
}

- (void)pollQRStatus {
    if (!self.qrActiveKey || !self.qrActiveProv) return;
    NSString *key = [[self.qrActiveKey copy] autorelease];
    NSString *prov = [[self.qrActiveProv copy] autorelease];
    if ([prov isEqualToString:@"kugou"]) {
        NSString *ts = [NSString stringWithFormat:@"%ld000", (long)time(NULL)];
        NSString *dfid = [self kugouDeviceDfid];
        NSString *mid = [self kugouDeviceMid];
        NSDictionary *params = @{
            @"appid": @"1001",
            @"clienttime": ts,
            @"clientver": @"8131",
            @"dfid": dfid,
            @"mid": mid,
            @"plat": @"4",
            @"qrcode": key,
            @"srcappid": @"2919",
            @"type": @"1",
            @"uuid": mid
        };
        NSString *uStr = [self signedKugouURL:@"http://login-user.kugou.com/v2/get_userinfo_qrcode" params:params];
        NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:uStr] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:8.0];
        [req setValue:@"Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X)" forHTTPHeaderField:@"User-Agent"];
        [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
            if (!self.qrPollTimer || !data) return;
            NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            NSDictionary *d = [obj isKindOfClass:[NSDictionary class]] ? [obj objectForKey:@"data"] : nil;
            NSInteger st = [d isKindOfClass:[NSDictionary class]] ? [[d objectForKey:@"status"] integerValue] : -1;
            if (st == 0) {
                [self stopQRPolling];
                [self evalJS:@"if(window.onLegacyQRStatus){window.onLegacyQRStatus('kugou','expired','二维码已过期，请点击刷新');}"];
            } else if (st == 2) {
                [self evalJS:@"if(window.onLegacyQRStatus){window.onLegacyQRStatus('kugou','scanned','已扫码！请在手机酷狗 App 上点击确认登录');}"];
            } else if (st == 4) {
                [self stopQRPolling];
                NSString *tok = [d objectForKey:@"token"] ?: @"";
                NSString *uid = [d objectForKey:@"userid"] ? [NSString stringWithFormat:@"%@", [d objectForKey:@"userid"]] : @"";
                NSString *nick = [d objectForKey:@"nickname"] ?: @"酷狗用户";
                NSString *ck = [NSString stringWithFormat:@"t=%@; KugooID=%@; kg_mid=%@; dfid=%@", tok, uid, [self kugouDeviceMid], [self kugouDeviceDfid]];
                [[NSUserDefaults standardUserDefaults] setObject:ck forKey:@"htt_kg_cookie"];
                [[NSUserDefaults standardUserDefaults] setObject:nick forKey:@"htt_kg_nick"];
                [[NSUserDefaults standardUserDefaults] synchronize];
                [self fetchKugouAccountPlaylists:ck];
            }
        }];
    } else {
        NSString *uStr = [NSString stringWithFormat:@"http://interface.music.163.com/api/login/qrcode/client/login?key=%@&type=3", [self urlEncodeString:key]];
        NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:uStr] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:8.0];
        [req setValue:@"NeteaseMusicDesktop/3.0.18" forHTTPHeaderField:@"User-Agent"];
        [req setValue:@"http://music.163.com/" forHTTPHeaderField:@"Referer"];
        [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
            if (!self.qrPollTimer || !data) return;
            NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            NSInteger code = [obj isKindOfClass:[NSDictionary class]] ? [[obj objectForKey:@"code"] integerValue] : -1;
            if (code == 800) {
                [self stopQRPolling];
                [self evalJS:@"if(window.onLegacyQRStatus){window.onLegacyQRStatus('netease','expired','二维码已过期，请点击刷新');}"];
            } else if (code == 802) {
                NSString *nick = [obj objectForKey:@"nickname"] ?: @"";
                NSString *msg = nick.length > 0 ? [NSString stringWithFormat:@"已扫码(%@)！请在手机网易云上确认", nick] : @"已扫码！请在手机网易云上点击确认";
                [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyQRStatus){window.onLegacyQRStatus('netease','scanned','%@');}", [self escapeJSString:msg]]];
            } else if (code == 803) {
                [self stopQRPolling];
                NSMutableArray *pairs = [NSMutableArray array];
                if ([resp isKindOfClass:[NSHTTPURLResponse class]]) {
                    NSHTTPURLResponse *hr = (NSHTTPURLResponse *)resp;
                    NSArray *cks = [NSHTTPCookie cookiesWithResponseHeaderFields:[hr allHeaderFields] forURL:resp.URL];
                    for (NSHTTPCookie *ck in cks) {
                        [pairs addObject:[NSString stringWithFormat:@"%@=%@", ck.name, ck.value]];
                    }
                }
                NSString *cookieStr = [pairs componentsJoinedByString:@"; "];
                if (cookieStr.length == 0 && [[obj objectForKey:@"cookie"] isKindOfClass:[NSString class]]) {
                    cookieStr = [obj objectForKey:@"cookie"];
                }
                if (cookieStr.length > 0) {
                    [[NSUserDefaults standardUserDefaults] setObject:cookieStr forKey:@"htt_ne_cookie"];
                    [[NSUserDefaults standardUserDefaults] synchronize];
                    [self fetchNeteaseAccountAndPlaylists:cookieStr];
                } else {
                    [self evalJS:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('netease',true,'网易云已登录',[]);}"];
                }
            }
        }];
    }
}


- (void)fetchKugouAccountPlaylists:(NSString *)cookie {
    NSString *tok = [self extractCookieParam:cookie name:@"t"];
    if (tok.length == 0) tok = [self extractCookieParam:cookie name:@"token"];
    NSString *uid = [self extractCookieParam:cookie name:@"KugooID"];
    if (uid.length == 0) uid = [self extractCookieParam:cookie name:@"userid"];
    NSString *nick = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_kg_nick"] ?: @"酷狗用户";
    if (tok.length == 0 || uid.length == 0) {
        [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('kugou',true,'%@',[]);}", [self escapeJSString:nick]]];
        return;
    }
    NSString *dfid = [self extractCookieParam:cookie name:@"dfid"];
    if (dfid.length == 0) dfid = [self kugouDeviceDfid];
    NSString *mid = [self extractCookieParam:cookie name:@"kg_mid"];
    if (mid.length == 0) mid = [self kugouDeviceMid];
    NSString *tsSec = [NSString stringWithFormat:@"%ld", (long)time(NULL)];
    NSString *bodyStr = [NSString stringWithFormat:@"{\"userid\":\"%@\",\"token\":\"%@\",\"type\":2,\"total_ver\":0}", uid, tok];
    NSString *ckHeader = [NSString stringWithFormat:@"token=%@; userid=%@; KUGOU_API_MID=%@; dfid=%@", tok, uid, mid, dfid];

    NSArray *attempts = @[
        @{@"url": @"http://gateway.kugou.com/v7/get_all_list", @"appid": @"1005", @"cver": @"12569", @"router": @"cloudlist.service.kugou.com", @"android": @YES},
        @{@"url": @"http://cloudlist.service.kugou.com/v7/get_all_list", @"appid": @"1005", @"cver": @"12569", @"router": @"", @"android": @YES},
        @{@"url": @"http://cloudlist.service.kugou.com/v7/get_all_list", @"appid": @"1014", @"cver": @"8131", @"router": @"", @"android": @YES},
        @{@"url": @"https://gateway.kugou.com/v7/get_all_list", @"appid": @"1005", @"cver": @"12569", @"router": @"cloudlist.service.kugou.com", @"android": @YES}
    ];
    [self fetchKugouPlaylistsAttempt:0 attempts:attempts token:tok uid:uid dfid:dfid mid:mid tsSec:tsSec bodyStr:bodyStr ckHeader:ckHeader nick:nick];
}

- (void)fetchKugouPlaylistsAttempt:(NSUInteger)idx attempts:(NSArray *)attempts token:(NSString *)tok uid:(NSString *)uid dfid:(NSString *)dfid mid:(NSString *)mid tsSec:(NSString *)tsSec bodyStr:(NSString *)bodyStr ckHeader:(NSString *)ckHeader nick:(NSString *)nick {
    if (idx >= attempts.count) {
        [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('kugou',true,'%@',[]);}", [self escapeJSString:nick]]];
        return;
    }
    NSDictionary *att = [attempts objectAtIndex:idx];
    NSDictionary *params = @{
        @"appid": [att objectForKey:@"appid"],
        @"clienttime": tsSec,
        @"clientver": [att objectForKey:@"cver"],
        @"dfid": dfid,
        @"mid": mid,
        @"token": tok,
        @"userid": uid,
        @"uuid": @"-"
    };
    NSString *uStr = [self signedKugouAndroidURL:[att objectForKey:@"url"] params:params bodyStr:bodyStr];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:uStr] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:10.0];
    req.HTTPMethod = @"POST";
    [req setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    [req setValue:@"Android15-1070-11083-46-0-DiscoveryCache-wifi" forHTTPHeaderField:@"User-Agent"];
    [req setValue:@"1" forHTTPHeaderField:@"kg-rc"];
    [req setValue:@"5d816a0" forHTTPHeaderField:@"kg-thash"];
    [req setValue:dfid forHTTPHeaderField:@"dfid"];
    [req setValue:tsSec forHTTPHeaderField:@"clienttime"];
    [req setValue:mid forHTTPHeaderField:@"mid"];
    [req setValue:ckHeader forHTTPHeaderField:@"Cookie"];
    NSString *rt = [att objectForKey:@"router"];
    if (rt.length > 0) [req setValue:rt forHTTPHeaderField:@"x-router"];
    req.HTTPBody = [bodyStr dataUsingEncoding:NSUTF8StringEncoding];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        NSMutableArray *pls = [NSMutableArray array];
        if (data) {
            NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            NSDictionary *d = [obj isKindOfClass:[NSDictionary class]] ? [obj objectForKey:@"data"] : nil;
            NSArray *info = [d isKindOfClass:[NSDictionary class]] ? [d objectForKey:@"info"] : nil;
            if ([info isKindOfClass:[NSArray class]]) {
                for (NSDictionary *item in info) {
                    NSString *name = [item objectForKey:@"name"] ?: [item objectForKey:@"list_name"];
                    id gid = [item objectForKey:@"global_collection_id"] ?: [item objectForKey:@"listid"];
                    if (name && gid) {
                        [pls addObject:@{@"id": [NSString stringWithFormat:@"%@", gid], @"name": name}];
                    }
                }
            }
        }
        if (pls.count == 0 && data) {
            NSDictionary *oLog = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            id ec = [oLog isKindOfClass:[NSDictionary class]] ? ([oLog objectForKey:@"error_code"] ?: [oLog objectForKey:@"errcode"]) : nil;
            if (ec && [ec integerValue] != 0) {
                [self logDiag:@"Kugou" msg:[NSString stringWithFormat:@"get_all_list errcode=%@", ec]];
                if (idx + 1 >= attempts.count) {
                    [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyMusicStatus){window.onLegacyMusicStatus('⚠️ 酷狗歌单风控(%@)，请重新扫码或用主力机局域网同步');}", ec]];
                }
            }
        }
        if (pls.count > 0) {
            NSData *pd = [NSJSONSerialization dataWithJSONObject:pls options:0 error:nil];
            NSString *pStr = pd ? [[[NSString alloc] initWithData:pd encoding:NSUTF8StringEncoding] autorelease] : @"[]";
            [self evalJS:[NSString stringWithFormat:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('kugou',true,'%@',%@);}", [self escapeJSString:nick], pStr]];
        } else {
            [self fetchKugouPlaylistsAttempt:(idx + 1) attempts:attempts token:tok uid:uid dfid:dfid mid:mid tsSec:tsSec bodyStr:bodyStr ckHeader:ckHeader nick:nick];
        }
    }];
}

- (void)fetchKugouPlaylistSongs:(NSString *)listId {
    NSString *kgCookie = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_kg_cookie"] ?: @"";
    NSString *tok = [self extractCookieParam:kgCookie name:@"t"];
    if (tok.length == 0) tok = [self extractCookieParam:kgCookie name:@"token"];
    NSString *uid = [self extractCookieParam:kgCookie name:@"KugooID"];
    if (uid.length == 0) uid = [self extractCookieParam:kgCookie name:@"userid"];
    NSString *dfid = [self extractCookieParam:kgCookie name:@"dfid"];
    if (dfid.length == 0) dfid = [self kugouDeviceDfid];
    NSString *mid = [self extractCookieParam:kgCookie name:@"kg_mid"];
    if (mid.length == 0) mid = [self kugouDeviceMid];
    NSString *tsSec = [NSString stringWithFormat:@"%ld", (long)time(NULL)];
    NSString *ckHeader = [NSString stringWithFormat:@"token=%@; userid=%@; KUGOU_API_MID=%@; dfid=%@", tok, uid, mid, dfid];

    NSDictionary *pAnd = @{
        @"appid": @"1005", @"clienttime": tsSec, @"clientver": @"12569", @"dfid": dfid,
        @"global_collection_id": listId ?: @"", @"mid": mid, @"page": @"1", @"pagesize": @"50",
        @"token": tok, @"userid": uid, @"uuid": @"-"
    };
    NSString *u1 = [self signedKugouAndroidURL:@"http://gateway.kugou.com/pubsongs/v2/get_other_list_file_nofilt" params:pAnd bodyStr:@""];
    NSDictionary *pWeb = @{
        @"appid": @"1014", @"clienttime": [NSString stringWithFormat:@"%@000", tsSec], @"clientver": @"8131", @"dfid": dfid,
        @"global_collection_id": listId ?: @"", @"mid": mid, @"page": @"1", @"pagesize": @"50",
        @"plat": @"4", @"srcappid": @"2919", @"token": tok, @"userid": uid, @"uuid": mid
    };
    NSString *u2 = [self signedKugouURL:@"http://pubsongs.kugou.com/v2/get_other_list_file_nofilt" params:pWeb];

    void (^parseTracks)(NSData *, void (^)(void)) = ^(NSData *data, void (^onEmpty)(void)) {
        NSMutableArray *tracks = [NSMutableArray array];
        if (data) {
            NSDictionary *obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            NSDictionary *d = [obj isKindOfClass:[NSDictionary class]] ? [obj objectForKey:@"data"] : nil;
            NSArray *info = [d isKindOfClass:[NSDictionary class]] ? [d objectForKey:@"info"] : nil;
            if ([info isKindOfClass:[NSArray class]]) {
                for (NSDictionary *item in info) {
                    NSString *h = [item objectForKey:@"hash"];
                    NSString *nm = [item objectForKey:@"name"] ?: @"酷狗音乐";
                    NSString *singer = [item objectForKey:@"singername"] ?: @"酷狗";
                    NSString *aid = [item objectForKey:@"album_id"] ? [NSString stringWithFormat:@"%@", [item objectForKey:@"album_id"]] : @"";
                    if (h && h.length > 0) {
                        [tracks addObject:@{@"title": nm, @"artist": singer, @"kg_hash": h, @"kg_album_id": aid}];
                    }
                }
            }
        }
        if (tracks.count == 0 && onEmpty) { onEmpty(); return; }
        NSData *td = [NSJSONSerialization dataWithJSONObject:tracks options:0 error:nil];
        NSString *tStr = td ? [[[NSString alloc] initWithData:td encoding:NSUTF8StringEncoding] autorelease] : @"[]";
        [self evalJS:[NSString stringWithFormat:@"if(window.onOnlinePlaylistResult){window.onOnlinePlaylistResult('kugou',true,'拉取成功',%@);}", tStr]];
    };

    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:u1] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:12.0];
    [req setValue:@"Android15-1070-11083-46-0-DiscoveryCache-wifi" forHTTPHeaderField:@"User-Agent"];
    [req setValue:@"pubsongs.kugou.com" forHTTPHeaderField:@"x-router"];
    [req setValue:ckHeader forHTTPHeaderField:@"Cookie"];
    [NSURLConnection sendAsynchronousRequest:req queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *resp, NSData *data, NSError *err) {
        parseTracks(data, ^{
            NSMutableURLRequest *req2 = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:u2] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:12.0];
            [req2 setValue:@"Mozilla/5.0" forHTTPHeaderField:@"User-Agent"];
            [req2 setValue:ckHeader forHTTPHeaderField:@"Cookie"];
            [NSURLConnection sendAsynchronousRequest:req2 queue:[NSOperationQueue mainQueue] completionHandler:^(NSURLResponse *r2, NSData *d2, NSError *e2) {
                parseTracks(d2, nil);
            }];
        });
    }];
}

#pragma mark - UIWebViewDelegate Bridge

- (void)webViewDidFinishLoad:(UIWebView *)webView {
    if (webView.tag == 8899) {
        NSString *u = webView.request.URL.absoluteString ?: @"";
        if ([u rangeOfString:@"kugou.com"].location != NSNotFound) {
            [webView stringByEvaluatingJavaScriptFromString:@"(function(){var els=document.querySelectorAll('a,button,span,div');for(var i=0;i<els.length;i++){var t=(els[i].innerText||'').trim();if(t==='登录'||t==='立即登录'){els[i].click();break;}}})();"];
        }
        return;
    }
    self.webViewHasLoaded = YES;
    [self pushInitStateToWeb];
    [self performSelector:@selector(pushPersistedQQStateToWeb) withObject:nil afterDelay:0.35];
    [self fetchWeatherForLat:s_lastWeatherLat lon:s_lastWeatherLon force:YES];
    NSString *neC = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_ne_cookie"];
    if (neC && neC.length > 0) [self fetchNeteaseAccountAndPlaylists:neC];
    NSString *kgC = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_kg_cookie"];
    if (kgC && kgC.length > 0) [self fetchKugouAccountPlaylists:kgC];
}

- (NSDictionary *)parseJSONPayloadFromQuery:(NSString *)query {
    if (!query || query.length == 0) return nil;
    NSString *rawVal = query;
    if ([rawVal hasPrefix:@"payload="]) {
        rawVal = [rawVal substringFromIndex:8];
    } else {
        NSRange r = [rawVal rangeOfString:@"&payload="];
        if (r.location != NSNotFound) {
            rawVal = [rawVal substringFromIndex:(r.location + r.length)];
        }
    }
    NSRange amp = [rawVal rangeOfString:@"&"];
    if (amp.location != NSNotFound) {
        rawVal = [rawVal substringToIndex:amp.location];
    }
    NSString *decoded = [rawVal stringByReplacingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
    if (!decoded || decoded.length == 0) return nil;
    NSData *jd = [decoded dataUsingEncoding:NSUTF8StringEncoding];
    id obj = jd ? [NSJSONSerialization JSONObjectWithData:jd options:0 error:nil] : nil;
    return [obj isKindOfClass:[NSDictionary class]] ? (NSDictionary *)obj : nil;
}

- (BOOL)webView:(UIWebView *)webView shouldStartLoadWithRequest:(NSURLRequest *)request navigationType:(UIWebViewNavigationType)navigationType {
    NSURL *url = request.URL;
    if ([[url scheme] isEqualToString:@"httlegacy"]) {
        NSString *host = [url host];
        NSString *query = url.query ? url.query : @"";
        if ([host isEqualToString:@"orientation"]) {
            BOOL land = ([query rangeOfString:@"landscape"].location != NSNotFound);
            [self setForcedLandscape:land];
        } else if ([host isEqualToString:@"fetchweather"]) {
            [self fetchWeatherForLat:s_lastWeatherLat lon:s_lastWeatherLon force:YES];
        } else if ([host isEqualToString:@"beep"]) {
            [self playTapSound];
        } else if ([host isEqualToString:@"charvoice"]) {
            NSString *idStr = [self queryParam:@"id" fromQuery:query];
            NSString *lg = [self queryParam:@"lang" fromQuery:query];
            NSInteger cid = idStr ? [idStr integerValue] : [[query stringByReplacingOccurrencesOfString:@"id=" withString:@""] integerValue];
            [self playCharVoice:cid langOverride:lg];
        } else if ([host isEqualToString:@"tipvoice"]) {
            NSString *lg = [self queryParam:@"lang" fromQuery:query];
            [self playTipVoiceWithLangOverride:lg];
        } else if ([host isEqualToString:@"setvoicelang"]) {
            NSString *lg = [self queryParam:@"lang" fromQuery:query];
            if (!lg) lg = [[query stringByReplacingOccurrencesOfString:@"lang=" withString:@""] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
            [self setActiveVoiceLang:lg];
        } else if ([host isEqualToString:@"eventvoice"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) {
                NSInteger cid = [[p objectForKey:@"char"] integerValue];
                NSString *ek = [p objectForKey:@"key"];
                NSString *lg = [p objectForKey:@"lang"];
                [self playEventVoice:(ek ?: @"") charId:(cid >= 1 && cid <= 5 ? cid : 1) langOverride:lg];
            }
        } else if ([host isEqualToString:@"savecrserver"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            NSString *wsUrl = p ? [[p objectForKey:@"url"] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] : @"";
            if (wsUrl.length > 0 && [wsUrl rangeOfString:@"<"].location == NSNotFound && [wsUrl rangeOfString:@"VPS_DOMAIN"].location == NSNotFound) {
                [[NSUserDefaults standardUserDefaults] setObject:wsUrl forKey:@"htt_cr_ws_url"];
                NSURL *u = [NSURL URLWithString:wsUrl];
                if (u.host.length > 0) {
                    NSString *hostPort = u.port ? [NSString stringWithFormat:@"%@:%@", u.host, u.port] : u.host;
                    [[NSUserDefaults standardUserDefaults] setObject:hostPort forKey:@"htt_vps_domain"];
                }
                [[NSUserDefaults standardUserDefaults] synchronize];
            }
        } else if ([host isEqualToString:@"playmusic"]) {
            NSInteger idx = [[query stringByReplacingOccurrencesOfString:@"idx=" withString:@""] integerValue];
            [self playMusicAtIndex:idx];
        } else if ([host isEqualToString:@"togglemusic"]) {
            [self toggleMusicPause];
        } else if ([host isEqualToString:@"seekmusic"]) {
            double r = [[query stringByReplacingOccurrencesOfString:@"r=" withString:@""] doubleValue];
            [self seekMusicToRatio:r];
        } else if ([host isEqualToString:@"refreshmusic"]) {
            [self reloadMusicLibrary];
            NSString *jStr = [self buildMusicListJSON];
            [self evalJS:[NSString stringWithFormat:@"if(window.onMusicListUpdated){window.onMusicListUpdated(%@);}", jStr]];
        } else if ([host isEqualToString:@"importmusicurl"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) [self importMusicFromURL:[p objectForKey:@"url"] name:[p objectForKey:@"name"]];
        } else if ([host isEqualToString:@"pickipodmusic"]) {
            [self openIpodMusicPicker];
        } else if ([host isEqualToString:@"musicauthcheck"]) {
            [self checkLegacyMusicAuth];
        } else if ([host isEqualToString:@"ytplaylist"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) [self fetchOnlinePlaylist:@"yt" query:[p objectForKey:@"q"]];
        } else if ([host isEqualToString:@"neplaylist"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) [self fetchOnlinePlaylist:@"netease" query:[p objectForKey:@"q"]];
        } else if ([host isEqualToString:@"kgplaylist"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) [self fetchOnlinePlaylist:@"kugou" query:[p objectForKey:@"q"]];
        } else if ([host isEqualToString:@"nesendsms"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            [self sendNeteaseSMS:(p ? [p objectForKey:@"phone"] : @"")];
        } else if ([host isEqualToString:@"neloginphone"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            [self loginNeteasePhone:(p ? [p objectForKey:@"phone"] : @"") code:(p ? [p objectForKey:@"code"] : @"")];
        } else if ([host isEqualToString:@"startqrlogin"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            [self startQRLoginForProvider:(p ? [p objectForKey:@"prov"] : @"netease")];
        } else if ([host isEqualToString:@"stopqrlogin"]) {
            [self stopQRPolling];
        } else if ([host isEqualToString:@"loginmusic"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            NSString *prov = p ? [p objectForKey:@"prov"] : @"netease";
            [self openLoginOverlay:prov];
        } else if ([host isEqualToString:@"logoutmusic"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            NSString *prov = p ? [p objectForKey:@"prov"] : @"netease";
            NSHTTPCookieStorage *st = [NSHTTPCookieStorage sharedHTTPCookieStorage];
            if ([prov isEqualToString:@"kugou"]) {
                [[NSUserDefaults standardUserDefaults] removeObjectForKey:@"htt_kg_cookie"];
                [[NSUserDefaults standardUserDefaults] removeObjectForKey:@"htt_kg_nick"];
                for (NSHTTPCookie *c in [st cookies]) {
                    if ([c.domain rangeOfString:@"kugou"].location != NSNotFound) [st deleteCookie:c];
                }
                [self evalJS:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('kugou',false,'已退出酷狗',[]);}"];
            } else {
                [[NSUserDefaults standardUserDefaults] removeObjectForKey:@"htt_ne_cookie"];
                [[NSUserDefaults standardUserDefaults] removeObjectForKey:@"htt_ne_nick"];
                [[NSUserDefaults standardUserDefaults] removeObjectForKey:@"htt_ne_uid"];
                for (NSHTTPCookie *c in [st cookies]) {
                    if ([c.domain rangeOfString:@"163.com"].location != NSNotFound || [c.domain rangeOfString:@"netease"].location != NSNotFound) [st deleteCookie:c];
                }
                [self evalJS:@"if(window.onLegacyLoginSynced){window.onLegacyLoginSynced('netease',false,'已退出网易云',[]);}"];
            }
            [[NSUserDefaults standardUserDefaults] synchronize];
        } else if ([host isEqualToString:@"playne"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) [self playNeteaseId:[p objectForKey:@"id"] title:[p objectForKey:@"title"]];
        } else if ([host isEqualToString:@"lansync"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) [self performLanSyncHost:([p objectForKey:@"host"] ?: @"") pin:([p objectForKey:@"pin"] ?: @"")];
        } else if ([host isEqualToString:@"exportbackup"]) {
            NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
            NSMutableDictionary *prefs = [NSMutableDictionary dictionary];
            for (NSString *k in @[@"htt_ne_nick", @"htt_ne_uid", @"htt_kg_nick"]) {
                id v = [ud objectForKey:k];
                if (v) [prefs setObject:v forKey:k];
            }
            NSDictionary *bak = @{@"schemaVersion": @2, @"prefs": prefs};
            NSData *bd = [NSJSONSerialization dataWithJSONObject:bak options:0 error:nil];
            NSString *bStr = bd ? [[[NSString alloc] initWithData:bd encoding:NSUTF8StringEncoding] autorelease] : @"{}";
            [[UIPasteboard generalPasteboard] setString:bStr];
            [self evalJS:@"if(window.onLegacyMusicStatus){window.onLegacyMusicStatus('✅ 已复制 .httbackup 配置备份到剪贴板');}"];
        } else if ([host isEqualToString:@"exportdiag"]) {
            NSString *joined = s_diagLogs ? [s_diagLogs componentsJoinedByString:@"\n"] : @"暂无异常日志";
            [[UIPasteboard generalPasteboard] setString:[NSString stringWithFormat:@"=== HTT iOS6-9 诊断日志 ===\n%@", joined]];
            [self evalJS:@"if(window.onLegacyMusicStatus){window.onLegacyMusicStatus('✅ 已复制脱敏诊断日志到剪贴板');}"];
        } else if ([host isEqualToString:@"refreshmyplaylists"]) {
            NSString *neC = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_ne_cookie"];
            if (neC && neC.length > 0) [self fetchNeteaseAccountAndPlaylists:neC];
            NSString *kgC = [[NSUserDefaults standardUserDefaults] stringForKey:@"htt_kg_cookie"];
            if (kgC && kgC.length > 0) [self fetchKugouAccountPlaylists:kgC];
        } else if ([host isEqualToString:@"kglistsongs"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) [self fetchKugouPlaylistSongs:[p objectForKey:@"id"]];
        } else if ([host isEqualToString:@"playkugou"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) [self playKugouHash:[p objectForKey:@"hash"] albumId:[p objectForKey:@"album_id"] title:[p objectForKey:@"title"]];
        } else if ([host isEqualToString:@"playstream"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) [self playStreamURL:[p objectForKey:@"url"] title:[p objectForKey:@"title"]];
        } else if ([host isEqualToString:@"deletemusic"]) {
            NSInteger idx = [[query stringByReplacingOccurrencesOfString:@"idx=" withString:@""] integerValue];
            [self deleteImportedMusicAtIndex:idx];
        } else if ([host isEqualToString:@"qqbindcode"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) [self qqRequestBindCode:[p objectForKey:@"qq"]];
        } else if ([host isEqualToString:@"qqbindverify"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) [self qqVerifyBindCode:[p objectForKey:@"qq"] code:[p objectForKey:@"code"]];
        } else if ([host isEqualToString:@"qqcoinsrefresh"]) {
            [self qqRefreshCoins];
        } else if ([host isEqualToString:@"qqunbind"]) {
            [self qqUnbind];
        } else if ([host isEqualToString:@"qqsavebind"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) [self savePersistedQQBind:p];
        } else if ([host isEqualToString:@"qqloadstate"]) {
            [self pushPersistedQQStateToWeb];
        } else if ([host isEqualToString:@"gameroomstate"]) {
            self.inActiveGameRoom = ([query rangeOfString:@"active=1"].location != NSNotFound);
        } else if ([host isEqualToString:@"qqsaveante"]) {
            NSInteger ante = [[query stringByReplacingOccurrencesOfString:@"ante=" withString:@""] integerValue];
            if (ante >= 1) {
                [[NSUserDefaults standardUserDefaults] setInteger:ante forKey:@"htt_qq_ante"];
                [[NSUserDefaults standardUserDefaults] synchronize];
            }
        } else if ([host isEqualToString:@"p2pstart"]) {
            NSDictionary *p = [self parseJSONPayloadFromQuery:query];
            if (p) {
                [self startP2PWithMode:[p objectForKey:@"mode"] service:[p objectForKey:@"service"] nick:[p objectForKey:@"nick"] room:[p objectForKey:@"room"]];
            }
        } else if ([host isEqualToString:@"p2pstop"]) {
            [self stopP2P];
        } else if ([host isEqualToString:@"p2psend"]) {
            NSString *rawVal = [query hasPrefix:@"payload="] ? [query substringFromIndex:8] : query;
            NSString *rawJson = [rawVal stringByReplacingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
            if (rawJson) [self sendP2PText:rawJson];
        } else if ([host isEqualToString:@"aichat"]) {
            NSDictionary *params = [self parseJSONPayloadFromQuery:query];
            if (params) [self handleCloudAIChat:params];
        }
        return NO;
    }
    return YES;
}

- (void)didReceiveMemoryWarning {
    [super didReceiveMemoryWarning];
    [[NSURLCache sharedURLCache] removeAllCachedResponses];
    self.tapWavData = nil;
    self.chimeWavData = nil;
    if (self.voicePlayer && !self.voicePlayer.isPlaying) {
        [self.voicePlayer setDelegate:nil];
        self.voicePlayer = nil;
    }
    if (self.sfxPlayer && !self.sfxPlayer.isPlaying) {
        [self.sfxPlayer setDelegate:nil];
        self.sfxPlayer = nil;
    }
    [self logDiag:@"Memory" msg:@"Purged NSURLCache & cached WAV buffers on memory warning"];
}

@end
