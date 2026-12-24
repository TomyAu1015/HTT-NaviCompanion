package com.tomy.httnavicompanion.audio

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.util.Base64
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Standalone Face-to-Face LAN WebSocket Relay + UDP/NSD Discovery for Sakuragaoka Deduction.
 * Speaks the exact same JSON room-broadcast protocol (`convoy_GD_<room>`, `convoy_ping`/`convoy_pong`,
 * `leaveRoom`) as `server/ddz_convoy_relay.js` so Android <-> Android and Android <-> iOS 15+
 * can play face-to-face over shared Wi-Fi or Personal Hotspot with zero VPS traffic.
 */
class DeductionLanRelayServer(
    private val context: Context,
    private val onRoomsUpdated: (String) -> Unit
) {
    companion object {
        private const val TAG = "DeductionLanRelay"
        const val WS_PORT = 47810
        const val UDP_PORT = 47811
        private const val SERVICE_TYPE = "_kon-gd._tcp."
        private const val WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
    }

    private data class WsClient(
        val socket: Socket,
        val out: OutputStream,
        @Volatile var roomCode: String = ""
    ) {
        fun sendTextFrame(text: String) {
            val payload = text.toByteArray(Charsets.UTF_8)
            synchronized(out) {
                val len = payload.size
                out.write(0x81) // FIN + Text Frame
                when {
                    len <= 125 -> out.write(len)
                    len <= 65535 -> {
                        out.write(126)
                        out.write((len shr 8) and 0xFF)
                        out.write(len and 0xFF)
                    }
                    else -> {
                        out.write(127)
                        for (shift in 56 downTo 0 step 8) {
                            out.write(((len.toLong() shr shift) and 0xFFL).toInt())
                        }
                    }
                }
                out.write(payload)
                out.flush()
            }
        }

        fun closeQuietly() {
            runCatching { socket.close() }
        }
    }

    private data class DiscoveredRoom(
        val key: String,
        val code: String,
        val host: String,
        val ip: String,
        val wsPort: Int,
        var lastSeenMs: Long
    )

    private val hosting = AtomicBoolean(false)
    private val scanning = AtomicBoolean(false)
    @Volatile private var serverSocket: ServerSocket? = null
    @Volatile private var udpAdvSocket: DatagramSocket? = null
    @Volatile private var udpScanSocket: DatagramSocket? = null
    @Volatile private var multicastLock: WifiManager.MulticastLock? = null
    @Volatile private var nsdManager: NsdManager? = null
    @Volatile private var nsdRegListener: NsdManager.RegistrationListener? = null
    @Volatile private var nsdDiscListener: NsdManager.DiscoveryListener? = null

    private val clients = CopyOnWriteArrayList<WsClient>()
    private val discovered = ConcurrentHashMap<String, DiscoveredRoom>()
    @Volatile private var currentRoomCode: String = "104"
    @Volatile private var currentHostName: String = "房主"

    fun getLocalIpAddress(): String {
        try {
            val ifaces = NetworkInterface.getNetworkInterfaces() ?: return "127.0.0.1"
            var fallback = "127.0.0.1"
            while (ifaces.hasMoreElements()) {
                val nif = ifaces.nextElement()
                if (!nif.isUp || nif.isLoopback) continue
                val addrs = nif.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress ?: continue
                        if (nif.name.startsWith("wlan") || nif.name.startsWith("ap") || nif.name.startsWith("swlan")) {
                            return ip
                        }
                        fallback = ip
                    }
                }
            }
            return fallback
        } catch (_: Exception) {
            return "127.0.0.1"
        }
    }

    private fun getBroadcastAddresses(): List<InetAddress> {
        val list = mutableListOf<InetAddress>()
        runCatching { list.add(InetAddress.getByName("255.255.255.255")) }
        runCatching {
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces != null && ifaces.hasMoreElements()) {
                val nif = ifaces.nextElement()
                if (!nif.isUp || nif.isLoopback) continue
                for (ia in nif.interfaceAddresses) {
                    val bc = ia.broadcast
                    if (bc is Inet4Address && !list.contains(bc)) list.add(bc)
                }
            }
        }
        return list
    }

    private fun acquireMulticastLock() {
        runCatching {
            if (multicastLock == null) {
                val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
                multicastLock = wm?.createMulticastLock("kon_gd_multicast")?.apply {
                    setReferenceCounted(false)
                    acquire()
                }
            }
        }
    }

    private fun releaseMulticastLock() {
        runCatching {
            if (multicastLock?.isHeld == true) multicastLock?.release()
            multicastLock = null
        }
    }

    fun startHost(roomCode: String, hostName: String): String {
        stopHost()
        currentRoomCode = roomCode.trim().ifEmpty { "104" }
        currentHostName = hostName.trim().ifEmpty { "轻音房主" }
        val ip = getLocalIpAddress()

        return try {
            val ss = ServerSocket()
            ss.reuseAddress = true
            ss.bind(InetSocketAddress(WS_PORT))
            serverSocket = ss
            hosting.set(true)
            acquireMulticastLock()

            // 1. Accept loop for RFC-6455 WebSocket connections
            Thread({
                while (hosting.get() && !ss.isClosed) {
                    try {
                        val sock = ss.accept()
                        handleWebSocketClient(sock)
                    } catch (_: Exception) {
                        if (!hosting.get()) break
                    }
                }
            }, "GD-LanWsAccept").start()

            // 2. UDP broadcast advertiser (every 1.2s)
            Thread({
                try {
                    val ds = DatagramSocket()
                    ds.broadcast = true
                    udpAdvSocket = ds
                    while (hosting.get() && !ds.isClosed) {
                        runCatching {
                            val curIp = getLocalIpAddress()
                            val pktJson = JSONObject().apply {
                                put("type", "kon_gd_room")
                                put("code", currentRoomCode)
                                put("host", currentHostName)
                                put("ip", curIp)
                                put("wsPort", WS_PORT)
                            }.toString().toByteArray(Charsets.UTF_8)
                            for (bc in getBroadcastAddresses()) {
                                runCatching { ds.send(DatagramPacket(pktJson, pktJson.size, bc, UDP_PORT)) }
                            }
                        }
                        Thread.sleep(1200)
                    }
                } catch (_: Exception) {}
            }, "GD-LanUdpAdv").start()

            // 3. NSD Bonjour service registration (_kon-gd._tcp.) for iOS/Android discovery
            runCatching {
                val nsd = context.getSystemService(Context.NSD_SERVICE) as NsdManager
                nsdManager = nsd
                val svc = NsdServiceInfo().apply {
                    serviceName = "HTT-GD-$currentRoomCode-${currentHostName.take(8)}"
                    serviceType = SERVICE_TYPE
                    port = WS_PORT
                    setAttribute("code", currentRoomCode)
                    setAttribute("host", currentHostName)
                    setAttribute("wsPort", WS_PORT.toString())
                }
                val regL = object : NsdManager.RegistrationListener {
                    override fun onServiceRegistered(info: NsdServiceInfo) {}
                    override fun onRegistrationFailed(info: NsdServiceInfo, code: Int) {}
                    override fun onServiceUnregistered(info: NsdServiceInfo) {}
                    override fun onUnregistrationFailed(info: NsdServiceInfo, code: Int) {}
                }
                nsdRegListener = regL
                nsd.registerService(svc, NsdManager.PROTOCOL_DNS_SD, regL)
            }

            JSONObject().apply {
                put("active", true)
                put("ip", ip)
                put("port", WS_PORT)
                put("room", currentRoomCode)
                put("wsUrl", "ws://$ip:$WS_PORT")
                put("localWsUrl", "ws://127.0.0.1:$WS_PORT")
            }.toString()
        } catch (e: Exception) {
            Log.w(TAG, "startHost failed: ${e.message}")
            stopHost()
            JSONObject().apply {
                put("active", false)
                put("error", "局域网建房失败: ${e.message}")
            }.toString()
        }
    }

    fun stopHost() {
        hosting.set(false)
        runCatching { serverSocket?.close() }
        serverSocket = null
        runCatching { udpAdvSocket?.close() }
        udpAdvSocket = null
        runCatching { nsdRegListener?.let { nsdManager?.unregisterService(it) } }
        nsdRegListener = null
        for (c in clients) c.closeQuietly()
        clients.clear()
        if (!scanning.get()) releaseMulticastLock()
    }

    fun startScan() {
        stopScan()
        discovered.clear()
        scanning.set(true)
        acquireMulticastLock()

        // 1. UDP listener on port 47811
        Thread({
            try {
                val ds = DatagramSocket(null)
                ds.reuseAddress = true
                ds.bind(InetSocketAddress(UDP_PORT))
                ds.soTimeout = 1500
                udpScanSocket = ds
                val buf = ByteArray(1024)
                while (scanning.get() && !ds.isClosed) {
                    try {
                        val dp = DatagramPacket(buf, buf.size)
                        ds.receive(dp)
                        val msg = String(dp.data, 0, dp.length, Charsets.UTF_8)
                        val obj = JSONObject(msg)
                        if (obj.optString("type") == "kon_gd_room") {
                            val ip = obj.optString("ip").ifEmpty { dp.address?.hostAddress ?: "" }
                            val port = obj.optInt("wsPort", WS_PORT)
                            val code = obj.optString("code", "104")
                            val host = obj.optString("host", "房主")
                            if (ip.isNotEmpty()) {
                                val key = "$ip:$port"
                                discovered[key] = DiscoveredRoom(key, code, host, ip, port, System.currentTimeMillis())
                                emitDiscoveredRooms()
                            }
                        }
                    } catch (_: Exception) {
                        pruneStaleRooms()
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "UDP scan note: ${e.message}")
            }
        }, "GD-LanUdpScan").start()

        // 2. NSD Bonjour browser (_kon-gd._tcp.) for iOS hosts
        runCatching {
            val nsd = context.getSystemService(Context.NSD_SERVICE) as NsdManager
            nsdManager = nsd
            val discL = object : NsdManager.DiscoveryListener {
                override fun onDiscoveryStarted(regType: String) {}
                override fun onServiceFound(service: NsdServiceInfo) {
                    if (!service.serviceType.contains("kon-gd")) return
                    runCatching {
                        @Suppress("DEPRECATION")
                        nsd.resolveService(service, object : NsdManager.ResolveListener {
                            override fun onResolveFailed(si: NsdServiceInfo, code: Int) {}
                            override fun onServiceResolved(si: NsdServiceInfo) {
                                @Suppress("DEPRECATION")
                                val hostIp = si.host?.hostAddress ?: return
                                val port = if (si.port > 0) si.port else WS_PORT
                                val rawName = si.serviceName ?: "HTT-GD-104"
                                val parts = rawName.split("-")
                                val code = if (parts.size >= 3) parts[2] else "104"
                                val host = if (parts.size >= 4) parts[3] else rawName
                                val key = "$hostIp:$port"
                                discovered[key] = DiscoveredRoom(key, code, host, hostIp, port, System.currentTimeMillis())
                                emitDiscoveredRooms()
                            }
                        })
                    }
                }
                override fun onServiceLost(service: NsdServiceInfo) {}
                override fun onDiscoveryStopped(serviceType: String) {}
                override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {}
                override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
            }
            nsdDiscListener = discL
            nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discL)
        }
    }

    fun stopScan() {
        scanning.set(false)
        runCatching { udpScanSocket?.close() }
        udpScanSocket = null
        runCatching { nsdDiscListener?.let { nsdManager?.stopServiceDiscovery(it) } }
        nsdDiscListener = null
        if (!hosting.get()) releaseMulticastLock()
    }

    fun shutdown() {
        stopHost()
        stopScan()
        releaseMulticastLock()
    }

    private fun pruneStaleRooms() {
        val now = System.currentTimeMillis()
        var changed = false
        for ((k, v) in discovered.entries) {
            if (now - v.lastSeenMs > 8000L) {
                discovered.remove(k)
                changed = true
            }
        }
        if (changed) emitDiscoveredRooms()
    }

    private fun emitDiscoveredRooms() {
        val arr = JSONArray()
        for (r in discovered.values) {
            arr.put(JSONObject().apply {
                put("code", r.code)
                put("host", r.host)
                put("ip", r.ip)
                put("wsPort", r.wsPort)
                put("wsUrl", "ws://${r.ip}:${r.wsPort}")
            })
        }
        onRoomsUpdated(arr.toString())
    }

    private fun handleWebSocketClient(sock: Socket) {
        Thread({
            var client: WsClient? = null
            try {
                sock.tcpNoDelay = true
                sock.soTimeout = 75_000
                val ins = BufferedInputStream(sock.getInputStream())
                val outs = BufferedOutputStream(sock.getOutputStream())
                // Read HTTP Upgrade request cleanly up to \r\n\r\n
                val hdrBuf = ByteArrayOutputStream()
                var st = 0
                while (st < 4) {
                    val b = ins.read()
                    if (b == -1) return@Thread
                    hdrBuf.write(b)
                    st = when {
                        st == 0 && b == '\r'.code -> 1
                        st == 1 && b == '\n'.code -> 2
                        st == 2 && b == '\r'.code -> 3
                        st == 3 && b == '\n'.code -> 4
                        b == '\r'.code -> 1
                        else -> 0
                    }
                    if (hdrBuf.size() > 8192) return@Thread
                }
                val hdrStr = hdrBuf.toString("UTF-8")
                var secKey = ""
                for (line in hdrStr.split("\r\n")) {
                    if (line.lowercase().startsWith("sec-websocket-key:")) {
                        secKey = line.substringAfter(":").trim()
                        break
                    }
                }
                if (secKey.isEmpty()) return@Thread
                val sha1 = MessageDigest.getInstance("SHA-1").digest((secKey + WS_GUID).toByteArray(Charsets.US_ASCII))
                val accept = Base64.encodeToString(sha1, Base64.NO_WRAP)
                val resp = "HTTP/1.1 101 Switching Protocols\r\n" +
                    "Upgrade: websocket\r\n" +
                    "Connection: Upgrade\r\n" +
                    "Sec-WebSocket-Accept: $accept\r\n\r\n"
                outs.write(resp.toByteArray(Charsets.US_ASCII))
                outs.flush()

                client = WsClient(sock, outs)
                clients.add(client)

                while (hosting.get() && !sock.isClosed) {
                    val text = readWsTextFrame(ins, outs) ?: break
                    handleRelayText(client, text)
                }
            } catch (_: Exception) {
            } finally {
                if (client != null) {
                    clients.remove(client)
                    client.closeQuietly()
                } else {
                    runCatching { sock.close() }
                }
            }
        }, "GD-LanWsClient").start()
    }

    private fun readFully(ins: InputStream, buf: ByteArray, len: Int): Boolean {
        var off = 0
        while (off < len) {
            val n = ins.read(buf, off, len - off)
            if (n <= 0) return false
            off += n
        }
        return true
    }

    private fun readWsTextFrame(ins: InputStream, outs: OutputStream): String? {
        var fragBuf: ByteArrayOutputStream? = null
        while (true) {
            val b0 = ins.read()
            if (b0 == -1) return null
            val b1 = ins.read()
            if (b1 == -1) return null
            val fin = (b0 and 0x80) != 0
            val opcode = b0 and 0x0F
            val masked = (b1 and 0x80) != 0
            var payloadLen = (b1 and 0x7F).toLong()
            if (payloadLen == 126L) {
                val ext = ByteArray(2)
                if (!readFully(ins, ext, 2)) return null
                payloadLen = (((ext[0].toInt() and 0xFF) shl 8) or (ext[1].toInt() and 0xFF)).toLong()
            } else if (payloadLen == 127L) {
                val ext = ByteArray(8)
                if (!readFully(ins, ext, 8)) return null
                payloadLen = 0L
                for (i in 0 until 8) payloadLen = (payloadLen shl 8) or (ext[i].toLong() and 0xFFL)
            }
            if (payloadLen < 0 || payloadLen > 512 * 1024) return null
            val maskKey = ByteArray(4)
            if (masked && !readFully(ins, maskKey, 4)) return null
            val payload = ByteArray(payloadLen.toInt())
            if (payloadLen > 0 && !readFully(ins, payload, payloadLen.toInt())) return null
            if (masked) {
                for (i in payload.indices) {
                    payload[i] = (payload[i].toInt() xor maskKey[i % 4].toInt()).toByte()
                }
            }
            when (opcode) {
                0x8 -> return null // Close
                0x9 -> { // Ping -> Pong
                    synchronized(outs) {
                        outs.write(0x8A)
                        outs.write(payload.size.coerceAtMost(125))
                        outs.write(payload, 0, payload.size.coerceAtMost(125))
                        outs.flush()
                    }
                }
                0xA -> continue // Pong
                0x1, 0x2 -> {
                    if (fin && fragBuf == null) {
                        return String(payload, Charsets.UTF_8)
                    }
                    val buf = ByteArrayOutputStream().also { fragBuf = it }
                    buf.write(payload)
                    if (fin) {
                        val full = buf.toByteArray()
                        fragBuf = null
                        return String(full, Charsets.UTF_8)
                    }
                }
                0x0 -> { // Continuation frame
                    val buf = fragBuf ?: continue
                    if (buf.size() + payload.size > 512 * 1024) return null
                    buf.write(payload)
                    if (fin) {
                        val full = buf.toByteArray()
                        fragBuf = null
                        return String(full, Charsets.UTF_8)
                    }
                }
                else -> continue
            }
        }
    }

    private fun handleRelayText(sender: WsClient, raw: String) {
        val obj = runCatching { JSONObject(raw) }.getOrNull() ?: return
        val kind = obj.optString("kind").ifEmpty { obj.optString("type") }
        val room = obj.optString("roomCode").ifEmpty { obj.optString("room") }.trim().uppercase()

        if (kind == "convoy_ping" || kind == "ping") {
            val pong = JSONObject().apply {
                put("kind", "convoy_pong")
                put("t", obj.optLong("t", System.currentTimeMillis()))
                put("roomCode", sender.roomCode)
            }.toString()
            runCatching { sender.sendTextFrame(pong) }
            return
        }
        if (kind == "leaveRoom") {
            sender.roomCode = ""
            return
        }
        if (room.isNotEmpty()) sender.roomCode = room
        val targetRoom = sender.roomCode
        if (targetRoom.isEmpty()) return

        for (c in clients) {
            if (c !== sender && c.roomCode == targetRoom) {
                if (runCatching { c.sendTextFrame(raw) }.isFailure) {
                    clients.remove(c)
                    c.closeQuietly()
                }
            }
        }
    }
}
