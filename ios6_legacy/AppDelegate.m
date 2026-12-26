#import "AppDelegate.h"
#import "ViewController.h"

@implementation AppDelegate

- (void)dealloc {
    [self endActiveBackgroundTask];
    [_mainViewController release];
    [_window release];
    [super dealloc];
}

- (void)endActiveBackgroundTask {
    if (self.bgTaskId != UIBackgroundTaskInvalid) {
        UIBackgroundTaskIdentifier tid = self.bgTaskId;
        self.bgTaskId = UIBackgroundTaskInvalid;
        [[UIApplication sharedApplication] endBackgroundTask:tid];
    }
}

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions {
    self.bgTaskId = UIBackgroundTaskInvalid;
    self.window = [[[UIWindow alloc] initWithFrame:[[UIScreen mainScreen] bounds]] autorelease];
    ViewController *vc = [[[ViewController alloc] init] autorelease];
    self.mainViewController = vc;
    self.window.rootViewController = vc;
    [self.window makeKeyAndVisible];
    return YES;
}

- (void)applicationDidEnterBackground:(UIApplication *)application {
    [[NSUserDefaults standardUserDefaults] synchronize];
    if (self.mainViewController && [self.mainViewController isInActiveGameRoom]) {
        [self endActiveBackgroundTask];
        // Note: Avoid __block under 32-bit armv7 (-fno-objc-arc) + Theos SDK, as
        // _Block_byref cleanup emits __Unwind_SjLj_* symbols missing in armv7 libunwind.tbd.
        self.bgTaskId = [application beginBackgroundTaskWithExpirationHandler:^{
            [self endActiveBackgroundTask];
        }];
    }
}

- (void)applicationWillEnterForeground:(UIApplication *)application {
    [self endActiveBackgroundTask];
    if (self.mainViewController) {
        [self.mainViewController notifyWebViewAppForeground];
    }
}

- (void)applicationDidBecomeActive:(UIApplication *)application {
    [self endActiveBackgroundTask];
    if (self.mainViewController) {
        [self.mainViewController notifyWebViewAppForeground];
    }
}

- (NSUInteger)application:(UIApplication *)application supportedInterfaceOrientationsForWindow:(UIWindow *)window {
    return UIInterfaceOrientationMaskAllButUpsideDown;
}

@end
