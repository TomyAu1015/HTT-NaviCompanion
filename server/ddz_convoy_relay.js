/**
 * HTT-NaviCompanion Unified WebSocket Relay Server (v1.6.4)
 * Supports:
 * - Path: /ddz (or root /)
 * - Protocols: joinRequest, stateSync (Convoy GPS/PTT/Music/Switch Backseat + Doudizhu/Mahjong/Rummikub), leaveRoom
 * - Explicit Server Confirmation: roomAck (with live memberCount & roster) + convoy_ping -> convoy_pong RTT measurement
 * - Zero hardcoded domains or secrets; configure PORT via env (default 8765).
 */
const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = parseInt(process.env.PORT || '8765', 10);
const rooms = new Map(); // roomCode -> Map<ws, { peerId, nick, joinedAt }>

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, uptimeSec: Math.floor(process.uptime()) }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('HTT-NaviCompanion Relay Server Running (/ddz)');
});

const wss = new WebSocketServer({ server });

function broadcastRoom(roomCode, rawText, excludeWs = null) {
  const members = rooms.get(roomCode);
  if (!members) return;
  for (const [client] of members.entries()) {
    if (client !== excludeWs && client.readyState === 1) {
      client.send(rawText);
    }
  }
}

function sendRoomAck(roomCode) {
  const members = rooms.get(roomCode);
  if (!members) return;
  const roster = Array.from(members.values()).map((m) => ({
    peerId: m.peerId,
    nick: m.nick
  }));
  const ack = JSON.stringify({
    kind: 'roomAck',
    roomCode,
    memberCount: members.size,
    roster,
    serverTs: Date.now()
  });
  for (const [client] of members.entries()) {
    if (client.readyState === 1) client.send(ack);
  }
}

function leaveCurrentRoom(ws) {
  const roomCode = ws._httRoom;
  if (!roomCode) return;
  const members = rooms.get(roomCode);
  if (members) {
    members.delete(ws);
    if (members.size === 0) {
      rooms.delete(roomCode);
    } else {
      sendRoomAck(roomCode);
    }
  }
  ws._httRoom = null;
}

wss.on('connection', (ws) => {
  ws._httRoom = null;
  ws._httPeerId = '';
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (data) => {
    const raw = data.toString('utf8');
    let pkt;
    try {
      pkt = JSON.parse(raw);
    } catch {
      return;
    }
    const kind = pkt.kind || pkt.type || '';

    // 1. RTT Ping-Pong
    if (kind === 'convoy_ping' || kind === 'ping') {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify({
          kind: 'convoy_pong',
          t: pkt.t || Date.now(),
          roomCode: ws._httRoom || '',
          memberCount: ws._httRoom && rooms.get(ws._httRoom) ? rooms.get(ws._httRoom).size : 0
        }));
      }
      return;
    }

    // 2. Join room
    if (kind === 'joinRequest') {
      const roomCode = String(pkt.roomCode || pkt.room || '').trim().toUpperCase();
      if (!roomCode) return;
      if (ws._httRoom && ws._httRoom !== roomCode) leaveCurrentRoom(ws);
      if (!rooms.has(roomCode)) rooms.set(roomCode, new Map());
      ws._httRoom = roomCode;
      ws._httPeerId = String(pkt.senderName || pkt.peerId || 'guest');
      rooms.get(roomCode).set(ws, {
        peerId: ws._httPeerId,
        nick: String(pkt.nick || pkt.senderName || '队员'),
        joinedAt: Date.now()
      });
      // Notify other room members + send explicit roomAck to everyone
      broadcastRoom(roomCode, raw, ws);
      sendRoomAck(roomCode);
      return;
    }

    // 3. Leave room
    if (kind === 'leaveRoom') {
      leaveCurrentRoom(ws);
      return;
    }

    // 4. Relay stateSync (Convoy GPS / Live PTT Audio / Switch Backseat / Card Games)
    const targetRoom = String(pkt.roomCode || pkt.room || ws._httRoom || '').trim().toUpperCase();
    if (!targetRoom) return;
    if (!ws._httRoom) {
      if (!rooms.has(targetRoom)) rooms.set(targetRoom, new Map());
      ws._httRoom = targetRoom;
      rooms.get(targetRoom).set(ws, {
        peerId: String(pkt.senderName || 'guest'),
        nick: String(pkt.nick || pkt.senderName || '队员'),
        joinedAt: Date.now()
      });
      sendRoomAck(targetRoom);
    }
    broadcastRoom(targetRoom, raw, ws);
  });

  ws.on('close', () => leaveCurrentRoom(ws));
  ws.on('error', () => leaveCurrentRoom(ws));
});

// Keepalive sweep every 30s
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      leaveCurrentRoom(ws);
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[HTT Relay] Listening on ws://0.0.0.0:${PORT}/ddz (health: /health)`);
});
