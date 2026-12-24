import SwiftUI
import UIKit
import UserNotifications

@objc(PhoneSceneDelegate)
class PhoneSceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = UIHostingController(rootView: ContentView())
        self.window = window
        window.makeKeyAndVisible()
        
        // Cold-launch external navigation URL jump
        if let firstURLContext = connectionOptions.urlContexts.first {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                AudioPlayerManager.shared.handleIncomingNavigationURL(firstURLContext.url)
            }
        }
    }
    
    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        guard let firstURLContext = URLContexts.first else { return }
        AudioPlayerManager.shared.handleIncomingNavigationURL(firstURLContext.url)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        window?.makeKey()
        AudioPlayerManager.shared.isDraggingMascot = false
        AudioPlayerManager.shared.onAppBackgroundChanged(false)
        if AudioPlayerManager.shared.travelMode == .transit && AudioPlayerManager.shared.transitPlans.isEmpty {
            AudioPlayerManager.shared.refreshTransitPlansForCurrentLocation(force: false)
        }
    }

    func sceneWillEnterForeground(_ scene: UIScene) {
        AudioPlayerManager.shared.onAppBackgroundChanged(false)
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        AudioPlayerManager.shared.onAppBackgroundChanged(true)
    }
}

@main
class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    var window: UIWindow?
    static var orientationLock: UIInterfaceOrientationMask = .all

    func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        return AppDelegate.orientationLock
    }

    static func setOrientation(_ mask: UIInterfaceOrientationMask, preferred: UIInterfaceOrientation) {
        let apply = {
            orientationLock = mask
            if #available(iOS 16.0, *) {
                let targetMask: UIInterfaceOrientationMask = {
                    if mask == .all {
                        switch preferred {
                        case .portrait: return .portrait
                        case .landscapeLeft: return .landscapeLeft
                        case .landscapeRight: return .landscapeRight
                        default: return mask
                        }
                    }
                    return mask
                }()
                for scene in UIApplication.shared.connectedScenes {
                    if let windowScene = scene as? UIWindowScene {
                        for win in windowScene.windows {
                            var vc = win.rootViewController
                            while let cur = vc {
                                cur.setNeedsUpdateOfSupportedInterfaceOrientations()
                                vc = cur.presentedViewController
                            }
                        }
                        windowScene.requestGeometryUpdate(.iOS(interfaceOrientations: targetMask)) { _ in }
                    }
                }
            } else {
                UIDevice.current.setValue(preferred.rawValue, forKey: "orientation")
                UIViewController.attemptRotationToDeviceOrientation()
            }
        }
        if Thread.isMainThread {
            apply()
        } else {
            DispatchQueue.main.async(execute: apply)
        }
    }
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey : Any]? = nil) -> Bool {
        // Defer AudioPlayerManager/KOnMusicManager singleton bootstrap to next main runloop tick
        // so cold launch never stalls didFinishLaunchingWithOptions or spikes memory before the first scene attaches.
        DispatchQueue.main.async {
            AudioPlayerManager.shared.configureAudioSession()
        }
        UNUserNotificationCenter.current().delegate = self
        let returnAction = UNNotificationAction(
            identifier: "HTT_NAV_RETURN",
            title: "🧭 返回导航",
            options: [.foreground]
        )
        let stopAction = UNNotificationAction(
            identifier: "HTT_NAV_STOP",
            title: "⏹ 结束导航",
            options: [.destructive]
        )
        let navCategory = UNNotificationCategory(
            identifier: "HTT_GAODE_NAV_CATEGORY",
            actions: [returnAction, stopAction],
            intentIdentifiers: [],
            options: [.customDismissAction]
        )
        UNUserNotificationCenter.current().setNotificationCategories([navCategory])
        if Bundle.main.object(forInfoDictionaryKey: "UIApplicationSceneManifest") == nil {
            let fallbackWindow = UIWindow(frame: UIScreen.main.bounds)
            fallbackWindow.rootViewController = UIHostingController(rootView: ContentView())
            self.window = fallbackWindow
            fallbackWindow.makeKeyAndVisible()
        }
        return true
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        // Suppress banner while app is in foreground; show only when in OS background
        completionHandler([])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        DispatchQueue.main.async {
            if response.actionIdentifier == "HTT_NAV_STOP" {
                AudioPlayerManager.shared.stopRouteGuidance()
            } else {
                if AudioPlayerManager.shared.hasActiveNavigation {
                    AudioPlayerManager.shared.isMapEnlarged = true
                }
            }
            completionHandler()
        }
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        if AudioPlayerManager.shared.travelMode == .transit && AudioPlayerManager.shared.transitPlans.isEmpty {
            AudioPlayerManager.shared.refreshTransitPlansForCurrentLocation(force: false)
        }
    }
    
    func application(_ application: UIApplication,
                     open url: URL,
                     options: [UIApplication.OpenURLOptionsKey : Any] = [:]) -> Bool {
        AudioPlayerManager.shared.handleIncomingNavigationURL(url)
        return true
    }
    
    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let supportsCarPlay = (Bundle.main.object(forInfoDictionaryKey: "UISupportsCarPlay") as? Bool) == true
        if supportsCarPlay && connectingSceneSession.role.rawValue == "CPTemplateApplicationSceneSessionRoleApplication" {
            let config = UISceneConfiguration(name: "CarPlayConfiguration", sessionRole: connectingSceneSession.role)
            config.delegateClass = CarPlaySceneDelegate.self
            return config
        }
        if supportsCarPlay && connectingSceneSession.role.rawValue == "CPTemplateApplicationDashboardSceneSessionRoleApplication" {
            let config = UISceneConfiguration(name: "CarPlayDashboardConfiguration", sessionRole: connectingSceneSession.role)
            config.delegateClass = CarPlayDashboardSceneDelegate.self
            return config
        }
        let config = UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
        config.delegateClass = PhoneSceneDelegate.self
        return config
    }
}


