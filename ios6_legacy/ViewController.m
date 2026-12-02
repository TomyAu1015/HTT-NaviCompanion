#import "ViewController.h"
#import <AudioToolbox/AudioToolbox.h>

@interface ViewController ()
@property (nonatomic, retain) UIWebView *webView;
@property (nonatomic, retain) CLLocationManager *locationManager;
@property (nonatomic, retain) id speechSynthesizer;
@end

@implementation ViewController

- (void)dealloc {
    _webView.delegate = nil;
    [_webView release];
    _locationManager.delegate = nil;
    [_locationManager release];
    [_speechSynthesizer release];
    [super dealloc];
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor colorWithRed:0.12 green:0.10 blue:0.09 alpha:1.0];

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

    NSString *htmlPath = [[NSBundle mainBundle] pathForResource:@"index" ofType:@"html" inDirectory:@"www"];
    if (htmlPath) {
        NSURL *url = [NSURL fileURLWithPath:htmlPath];
        [self.webView loadRequest:[NSURLRequest requestWithURL:url]];
    }

    [self setupLocation];
}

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
    [self.webView stringByEvaluatingJavaScriptFromString:js];
}

- (void)locationManager:(CLLocationManager *)manager didUpdateToLocation:(CLLocation *)newLocation fromLocation:(CLLocation *)oldLocation {
    if (newLocation) {
        [self locationManager:manager didUpdateLocations:[NSArray arrayWithObject:newLocation]];
    }
}

- (BOOL)webView:(UIWebView *)webView shouldStartLoadWithRequest:(NSURLRequest *)request navigationType:(UIWebViewNavigationType)navigationType {
    NSURL *url = request.URL;
    if ([[url scheme] isEqualToString:@"httlegacy"]) {
        if ([[url host] isEqualToString:@"beep"]) {
            AudioServicesPlaySystemSound(1104);
        } else if ([[url host] isEqualToString:@"speak"]) {
            NSString *query = url.query ? url.query : @"";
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
