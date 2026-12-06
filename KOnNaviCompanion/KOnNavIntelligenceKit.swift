//
//  KOnNavIntelligenceKit.swift
//  KOnNaviCompanion
//
//  Advanced Navigation & Map Intelligence (Zero-VPS, On-Device):
//  - Low-Speed Compass Freeze (< 5 km/h prevents magnetic mount spin)
//  - Tunnel Dead-Reckoning (continues moving along polyline during GPS blackout)
//  - Combo-Turn Merging (< 80m consecutive turns announced together)
//  - 0.1-Degree Local Grid Cache for Traffic Signals (prevents Overpass 429)
//  - Speed + Turn-Distance Auto-Zoom Curve
//  - Personal ETA Calibration & Local Road Avoidance / Home-Work Shortcuts
//

import Foundation
import CoreLocation
import MapKit

// MARK: - 1. Low-Speed Compass Freeze & Heading Stabilizer (#12)
final class KOnHeadingStabilizer {
    static let shared = KOnHeadingStabilizer()
    private var lastStableHeading: Double = 0.0
    private var hasStableHeading: Bool = false

    func stabilize(speedKmh: Double, gpsCourse: Double, magneticHeading: Double) -> Double {
        if speedKmh >= 5.0 && gpsCourse >= 0 && gpsCourse <= 360 {
            if !hasStableHeading {
                lastStableHeading = gpsCourse
                hasStableHeading = true
            } else {
                var diff = gpsCourse - lastStableHeading
                while diff > 180 { diff -= 360 }
                while diff < -180 { diff += 360 }
                lastStableHeading = (lastStableHeading + diff * 0.35 + 360).truncatingRemainder(dividingBy: 360)
            }
            return lastStableHeading
        }
        if hasStableHeading {
            // Freeze heading below 5 km/h to eliminate magnetic car-mount spin at red lights
            return lastStableHeading
        }
        if magneticHeading >= 0 && magneticHeading <= 360 {
            lastStableHeading = magneticHeading
            hasStableHeading = true
        }
        return lastStableHeading
    }
}

// MARK: - 2. Tunnel Dead-Reckoning Engine (#11)
final class KOnTunnelDeadReckoning {
    static let shared = KOnTunnelDeadReckoning()
    private var lastGpsTimestamp: Date = Date()
    private var lastValidSpeedMps: Double = 0.0
    private var lastKnownCoord: CLLocationCoordinate2D? = nil

    func recordValidGPS(coord: CLLocationCoordinate2D, speedMps: Double) {
        lastGpsTimestamp = Date()
        if speedMps > 2.0 { lastValidSpeedMps = speedMps }
        lastKnownCoord = coord
    }

    func extrapolateAlongPolylineIfBlackout(_ polyline: MKPolyline?) -> CLLocationCoordinate2D? {
        guard let poly = polyline, poly.pointCount >= 2, lastValidSpeedMps >= 3.0 else { return nil }
        let elapsed = Date().timeIntervalSince(lastGpsTimestamp)
        // Activate Dead Reckoning between 3s and 120s of GPS loss (typical tunnel)
        guard elapsed >= 3.0 && elapsed <= 120.0, let last = lastKnownCoord else { return nil }
        let pts = poly.points()
        let cnt = poly.pointCount
        var bestIdx = 0
        var bestDist = Double.greatestFiniteMagnitude
        let lastLoc = CLLocation(latitude: last.latitude, longitude: last.longitude)
        for i in 0..<cnt {
            let c = pts[i].coordinate
            let d = lastLoc.distance(from: CLLocation(latitude: c.latitude, longitude: c.longitude))
            if d < bestDist { bestDist = d; bestIdx = i }
        }
        var remainAdvance = lastValidSpeedMps * elapsed
        var idx = bestIdx
        while idx + 1 < cnt && remainAdvance > 0 {
            let c1 = pts[idx].coordinate
            let c2 = pts[idx + 1].coordinate
            let seg = CLLocation(latitude: c1.latitude, longitude: c1.longitude)
                .distance(from: CLLocation(latitude: c2.latitude, longitude: c2.longitude))
            if seg >= remainAdvance && seg > 0.1 {
                let ratio = remainAdvance / seg
                return CLLocationCoordinate2D(
                    latitude: c1.latitude + (c2.latitude - c1.latitude) * ratio,
                    longitude: c1.longitude + (c2.longitude - c1.longitude) * ratio
                )
            }
            remainAdvance -= seg
            idx += 1
        }
        return pts[min(idx, cnt - 1)].coordinate
    }
}

// MARK: - 3. Combo-Turn (<80m) Instruction Merger (#13)
enum KOnComboTurnHelper {
    static func mergedInstruction(steps: [MKRoute.Step], currentIndex: Int) -> String? {
        guard currentIndex >= 0 && currentIndex < steps.count else { return nil }
        let cur = steps[currentIndex]
        let curInst = cur.instructions.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !curInst.isEmpty else { return nil }
        if currentIndex + 1 < steps.count {
            let nxt = steps[currentIndex + 1]
            let nxtInst = nxt.instructions.trimmingCharacters(in: .whitespacesAndNewlines)
            if !nxtInst.isEmpty && nxt.distance > 0 && nxt.distance <= 80.0 {
                return "\(curInst)，随后 \(Int(nxt.distance)) 米立即 \(nxtInst)"
            }
        }
        return curInst
    }
}

// MARK: - 4. Speed + Turn-Distance Dual-Curve Auto-Zoom (#20)
enum KOnAutoZoomCalculator {
    static func recommendedCameraDistance(speedKmh: Double, distanceToNextTurnM: Double) -> CLLocationDistance {
        if distanceToNextTurnM > 0 && distanceToNextTurnM < 250 {
            return 340.0
        }
        if speedKmh >= 75.0 { return 1150.0 }
        if speedKmh >= 45.0 { return 720.0 }
        return 460.0
    }
}

// MARK: - 5. 0.1-Degree Local Grid Cache for Overpass Traffic Signals (#16)
final class KOnTrafficGridCache {
    static let shared = KOnTrafficGridCache()
    private let ttlSeconds: TimeInterval = 7 * 24 * 3600

    private func gridKey(lat: Double, lon: Double) -> String {
        let gLat = Int(floor(lat * 10.0))
        let gLon = Int(floor(lon * 10.0))
        return "htt_tl_grid_\(gLat)_\(gLon)"
    }

    func load(lat: Double, lon: Double) -> [CLLocationCoordinate2D]? {
        let key = gridKey(lat: lat, lon: lon)
        guard let dict = UserDefaults.standard.dictionary(forKey: key),
              let ts = dict["ts"] as? TimeInterval,
              Date().timeIntervalSince1970 - ts < ttlSeconds,
              let pts = dict["pts"] as? [[Double]] else { return nil }
        return pts.compactMap { $0.count == 2 ? CLLocationCoordinate2D(latitude: $0[0], longitude: $0[1]) : nil }
    }

    func save(lat: Double, lon: Double, points: [CLLocationCoordinate2D]) {
        guard !points.isEmpty else { return }
        let key = gridKey(lat: lat, lon: lon)
        let arr = points.prefix(200).map { [$0.latitude, $0.longitude] }
        UserDefaults.standard.set(["ts": Date().timeIntervalSince1970, "pts": arr], forKey: key)
    }
}

// MARK: - 6. Personal Commute ETA Calibrator & Night Map Helper (#2, #17, #19)
enum KOnCommuteHelper {
    static var isNightTime: Bool {
        let h = Calendar.current.component(.hour, from: Date())
        return h >= 19 || h < 6
    }

    static func calibratedEtaMinutes(rawMinutes: Int) -> Int {
        let ratio = UserDefaults.standard.double(forKey: "htt_personal_eta_ratio")
        let factor = (ratio >= 0.75 && ratio <= 1.45) ? ratio : 1.0
        return max(1, Int((Double(rawMinutes) * factor).rounded()))
    }

    static func recordCompletedTrip(estimatedMin: Double, actualMin: Double) {
        guard estimatedMin >= 5.0, actualMin >= 3.0 else { return }
        let sample = min(1.45, max(0.75, actualMin / estimatedMin))
        let prev = UserDefaults.standard.double(forKey: "htt_personal_eta_ratio")
        let next = (prev >= 0.75 && prev <= 1.45) ? (prev * 0.75 + sample * 0.25) : sample
        UserDefaults.standard.set(next, forKey: "htt_personal_eta_ratio")
    }
}
