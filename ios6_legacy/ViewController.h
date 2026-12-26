#import <UIKit/UIKit.h>
#import <CoreLocation/CoreLocation.h>
#import <AVFoundation/AVFoundation.h>

@interface ViewController : UIViewController <UIWebViewDelegate, CLLocationManagerDelegate, AVAudioPlayerDelegate>
- (BOOL)isInActiveGameRoom;
- (void)notifyWebViewAppForeground;
@end
