#import <UIKit/UIKit.h>

@class ViewController;

@interface AppDelegate : UIResponder <UIApplicationDelegate>
@property (retain, nonatomic) UIWindow *window;
@property (retain, nonatomic) ViewController *mainViewController;
@property (assign, nonatomic) UIBackgroundTaskIdentifier bgTaskId;
@end
