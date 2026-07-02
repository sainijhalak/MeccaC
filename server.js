/* ===================== MECCA CAMELEON — MULTIPLAYER SERVER (RAILWAY READY) ===================== */
const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const PREP_TIME = 30;

const app = express();

// ✅ CORS - Sab ke liye open (Railway ke liye zaroori)
app.use(cors({
  origin: "*",
  methods: ["GET", "POST"],
  credentials: true
}));

// ✅ Static files serve karo (public folder)
app.use(express.static('public'));

const server = http.createServer(app);

// ✅ Socket.io - Railway compatible settings
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
    credentials: true
  },
  transports: ['websocket', 'polling'],
  allowEIO3: true,
  pingTimeout: 60000,
  pingInterval: 25000
});

// ✅ Routes
app.get('/', (req, res) => {
  res.sendFile(__dirname + '/public/index.html');
});

app.get('/health', (req, res) => {
  res.json({ ok: true, timestamp: Date.now() });
});

/* ===================== LOBBY SYSTEM ===================== */
const lobbies = new Map();

function now() { return Date.now() / 1000; }

function makePlayer(id, name) {
  return {
    id, name,
    color: '#8a8a8a', pose: 'stand',
    x: 0, y: 0, z: 0, yaw: 0,
    role: 'hider', alive: true, tagsMade: 0,
    stunnedUntil: 0, connected: true
  };
}

function roster(lobby) {
  return Array.from(lobby.players.values()).map(p => ({
    id: p.id, name: p.name, color: p.color, pose: p.pose,
    x: p.x, y: p.y, z: p.z, yaw: p.yaw,
    role: p.role, alive: p.alive, tagsMade: p.tagsMade
  }));
}

function publicSettings(lobby) {
  return {
    lobbyName: lobby.name,
    hasPassword: !!lobby.password,
    map: lobby.settings.map,
    mode: lobby.settings.mode,
    hunterCount: lobby.settings.hunterCount,
    roundTime: lobby.settings.roundTime,
    prepTime: PREP_TIME
  };
}

function broadcastLobbyState(lobby) {
  io.to(lobby.name).emit('lobby-state', {
    hostId: lobby.hostId,
    settings: publicSettings(lobby),
    roster: roster(lobby),
    phase: lobby.phase
  });
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/* -------- round lifecycle -------- */
function startPrep(lobby) {
  const s = lobby.settings;
  const ids = shuffle(Array.from(lobby.players.keys()));
  const total = ids.length;
  let hunterIds = [];
  if (s.mode === 'normal' || s.mode === 'infection') {
    const count = Math.max(1, Math.min(s.hunterCount, total - 1));
    hunterIds = ids.slice(0, count);
  }
  lobby.players.forEach((p, id) => {
    p.alive = true; p.tagsMade = 0; p.stunnedUntil = 0;
    p.pose = 'stand'; p.color = '#8a8a8a';
    p.role = hunterIds.includes(id) ? 'hunter' : 'hider';
  });
  lobby.phase = 'prep';
  lobby.prepEndTime = now() + PREP_TIME;
  lobby.roundEndTime = 0;
  io.to(lobby.name).emit('match-start', {
    settings: publicSettings(lobby),
    roster: roster(lobby),
    prepEndTime: lobby.prepEndTime
  });
}

function goToRound(lobby) {
  const s = lobby.settings;
  if (s.mode === 'double') {
    lobby.players.forEach(p => { p.role = 'hunter'; });
  }
  lobby.phase = 'round';
  lobby.roundEndTime = now() + s.roundTime;
  io.to(lobby.name).emit('phase-change', { phase: 'round', roundEndTime: lobby.roundEndTime, roster: roster(lobby) });
}

function endRound(lobby) {
  lobby.phase = 'results';
  const s = lobby.settings;
  const players = Array.from(lobby.players.values());
  let title = '', lines = [];
  if (s.mode === 'normal' || s.mode === 'infection') {
    const hidersLeft = players.filter(p => p.role === 'hider' && p.alive).length;
    if (hidersLeft > 0) { title = 'HIDERS WIN!'; lines.push(`${hidersLeft} hider(s) survived the clock.`); }
    else { title = 'HUNTERS WIN!'; lines.push(s.mode === 'infection' ? 'The infection spread to everyone.' : 'Every hider was tagged out.'); }
  } else if (s.mode === 'double') {
    const ranked = [...players].sort((a, b) => b.tagsMade - a.tagsMade);
    const top = ranked[0];
    title = top ? `${top.name.toUpperCase()} WINS!` : 'ROUND OVER';
    if (top) lines.push(`${top.name} tagged ${top.tagsMade} player(s).`);
    ranked.slice(0, 8).forEach((p, i) => lines.push(`${i + 1}. ${p.name} — ${p.tagsMade} tag(s)`));
  }
  io.to(lobby.name).emit('results', { title, lines });
}

function checkWinConditions(lobby) {
  if (lobby.phase !== 'round') return;
  const s = lobby.settings;
  if (s.mode === 'normal' || s.mode === 'infection') {
    const hidersLeft = Array.from(lobby.players.values()).filter(p => p.role === 'hider' && p.alive).length;
    if (hidersLeft === 0) endRound(lobby);
  }
}

/* -------- server tick -------- */
setInterval(() => {
  const t = now();
  lobbies.forEach(lobby => {
    if (lobby.players.size === 0) return;
    if (lobby.phase === 'prep' && t >= lobby.prepEndTime) goToRound(lobby);
    else if (lobby.phase === 'round' && t >= lobby.roundEndTime) endRound(lobby);
  });
}, 400);

/* -------- socket handlers -------- */
io.on('connection', (socket) => {
  console.log('✅ Player connected:', socket.id);
  let lobbyName = null;

  function currentLobby() { return lobbyName ? lobbies.get(lobbyName) : null; }

  socket.on('create-lobby', ({ lobbyName: name, password, playerName, settings }) => {
    name = (name || '').trim().slice(0, 24) || ('Lobby-' + Math.floor(1000 + Math.random() * 9000));
    if (lobbies.has(name)) {
      socket.emit('lobby-error', { message: `A lobby named "${name}" already exists. Pick another name or join it instead.` });
      return;
    }
    const lobby = {
      name, password: password || '', hostId: socket.id,
      settings: {
        map: (settings && settings.map) || 'canopy',
        mode: (settings && settings.mode) || 'normal',
        hunterCount: (settings && settings.hunterCount) || 1,
        roundTime: (settings && settings.roundTime) || 90
      },
      players: new Map(),
      phase: 'waiting', prepEndTime: 0, roundEndTime: 0
    };
    lobby.players.set(socket.id, makePlayer(socket.id, (playerName || 'Player').slice(0, 18)));
    lobbies.set(name, lobby);
    lobbyName = name;
    socket.join(name);
    socket.emit('lobby-joined', { isHost: true, settings: publicSettings(lobby), roster: roster(lobby), phase: lobby.phase, yourId: socket.id });
    broadcastLobbyState(lobby);
    console.log('🏠 Lobby created:', name);
  });

  socket.on('join-lobby', ({ lobbyName: name, password, playerName }) => {
    name = (name || '').trim();
    const lobby = lobbies.get(name);
    if (!lobby) { socket.emit('lobby-error', { message: `No lobby named "${name}" found.` }); return; }
    if ((lobby.password || '') !== (password || '')) { socket.emit('lobby-error', { message: 'Wrong password.' }); return; }
    if (lobby.phase !== 'waiting') { socket.emit('lobby-error', { message: 'That match already started. Ask the host to wait for you, or try again after this round.' }); return; }
    if (lobby.players.size >= 24) { socket.emit('lobby-error', { message: 'That lobby is full (24 players).' }); return; }
    lobby.players.set(socket.id, makePlayer(socket.id, (playerName || 'Player').slice(0, 18)));
    lobbyName = name;
    socket.join(name);
    socket.emit('lobby-joined', { isHost: false, settings: publicSettings(lobby), roster: roster(lobby), phase: lobby.phase, yourId: socket.id });
    broadcastLobbyState(lobby);
    console.log('🔗 Player joined:', name);
  });

  socket.on('update-settings', (partial) => {
    const lobby = currentLobby();
    if (!lobby || lobby.hostId !== socket.id || lobby.phase !== 'waiting') return;
    Object.assign(lobby.settings, {
      map: partial.map ?? lobby.settings.map,
      mode: partial.mode ?? lobby.settings.mode,
      hunterCount: partial.hunterCount ?? lobby.settings.hunterCount,
      roundTime: partial.roundTime ?? lobby.settings.roundTime
    });
    broadcastLobbyState(lobby);
  });

  socket.on('start-game', () => {
    const lobby = currentLobby();
    if (!lobby || lobby.hostId !== socket.id) return;
    if (lobby.players.size < 2) {
      socket.emit('lobby-error', { message: 'Need at least 2 players to start!' });
      return;
    }
    startPrep(lobby);
  });

  socket.on('state', (d) => {
    const lobby = currentLobby();
    const p = lobby && lobby.players.get(socket.id);
    if (!p) return;
    p.x = d.x; p.y = d.y; p.z = d.z; p.yaw = d.yaw;
    if (d.pose) p.pose = d.pose;
    socket.to(lobby.name).emit('state', { id: socket.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pose: p.pose });
  });

  socket.on('paint', ({ colorHex }) => {
    const lobby = currentLobby();
    const p = lobby && lobby.players.get(socket.id);
    if (!p || typeof colorHex !== 'string') return;
    p.color = colorHex;
    socket.to(lobby.name).emit('paint', { id: socket.id, colorHex });
  });

  socket.on('pose', ({ pose }) => {
    const lobby = currentLobby();
    const p = lobby && lobby.players.get(socket.id);
    if (!p) return;
    p.pose = pose;
    socket.to(lobby.name).emit('pose', { id: socket.id, pose });
  });

  socket.on('taunt', () => {
    const lobby = currentLobby();
    if (!lobby || !lobby.players.get(socket.id)) return;
    socket.to(lobby.name).emit('taunt', { id: socket.id });
  });

  socket.on('shoot', ({ targetId }) => {
    const lobby = currentLobby();
    if (!lobby || lobby.phase !== 'round') return;
    const shooter = lobby.players.get(socket.id);
    const target = lobby.players.get(targetId);
    if (!shooter || !target || !target.alive || targetId === socket.id) return;
    if (shooter.role !== 'hunter') return;

    const s = lobby.settings;
    if (s.mode === 'normal') {
      if (target.role !== 'hider') return;
      target.alive = false;
      io.to(lobby.name).emit('hit', { mode: 'normal', shooterId: socket.id, targetId, shooterName: shooter.name, targetName: target.name });
      checkWinConditions(lobby);
    } else if (s.mode === 'infection') {
      if (target.role !== 'hider') return;
      target.role = 'hunter';
      io.to(lobby.name).emit('hit', { mode: 'infection', shooterId: socket.id, targetId, shooterName: shooter.name, targetName: target.name });
      checkWinConditions(lobby);
    } else if (s.mode === 'double') {
      if (now() < target.stunnedUntil) return;
      shooter.tagsMade++;
      target.stunnedUntil = now() + 2.2;
      io.to(lobby.name).emit('hit', { mode: 'double', shooterId: socket.id, targetId, shooterName: shooter.name, targetName: target.name, tagsMade: shooter.tagsMade });
    }
  });

  socket.on('play-again', () => {
    const lobby = currentLobby();
    if (!lobby || lobby.hostId !== socket.id) return;
    lobby.phase = 'waiting';
    broadcastLobbyState(lobby);
  });

  socket.on('leave-lobby', () => handleLeave());
  socket.on('disconnect', () => handleLeave());

  function handleLeave() {
    const lobby = currentLobby();
    if (!lobby) return;
    lobby.players.delete(socket.id);
    socket.leave(lobby.name);
    if (lobby.players.size === 0) {
      lobbies.delete(lobby.name);
    } else {
      if (lobby.hostId === socket.id) {
        lobby.hostId = lobby.players.keys().next().value;
      }
      io.to(lobby.name).emit('player-left', { id: socket.id });
      broadcastLobbyState(lobby);
      checkWinConditions(lobby);
    }
    lobbyName = null;
  }
});

/* ===================== START SERVER ===================== */
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🎮 Mecca Cameleon Server Running`);
  console.log(`📡 http://localhost:${PORT}`);
  console.log(`🌐 Ready for connections on Railway!`);
});