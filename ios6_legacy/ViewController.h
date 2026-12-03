#import <UIKit/UIKit.h>
#import <CoreLocation/CoreLocation.h>
#import <AVFoundation/AVFoundation.h>
#import <MediaPlayer/MediaPlayer.h>

@interface ViewController : UIViewController <UIWebViewDelegate, CLLocationManagerDelegate, AVAudioPlayerDelegate, MPMediaPickerControllerDelegate>
@end
