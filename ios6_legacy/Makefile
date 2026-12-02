ARCHS = armv7
TARGET = iphone:clang:latest:6.0

include $(THEOS)/makefiles/common.mk

APPLICATION_NAME = HTTLegacy
HTTLegacy_FILES = main.m AppDelegate.m ViewController.m
HTTLegacy_FRAMEWORKS = UIKit Foundation CoreLocation QuartzCore AudioToolbox
HTTLegacy_WEAK_FRAMEWORKS = AVFoundation
HTTLegacy_CFLAGS = -fobjc-arc -Wno-deprecated-declarations

include $(THEOS_MAKE_PATH)/application.mk
