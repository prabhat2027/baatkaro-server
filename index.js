const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

// Store active rooms
// rooms = { roomCode: { userA: { socketId, speaks, hears }, userB: {...} } }
const rooms = {};

app.get('/', (req, res) => {
  res.send('BaatKaro server is running 🎙️');
});

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // ── Join Room ──
  socket.on('join_room', ({ roomCode, speaks, hears }) => {
    console.log(`User ${socket.id} joining room ${roomCode}`);

    // Create room if doesn't exist
    if (!rooms[roomCode]) {
      rooms[roomCode] = {};
    }

    const room = rooms[roomCode];

    // Assign as userA or userB
    if (!room.userA) {
      room.userA = { socketId: socket.id, speaks, hears };
      socket.join(roomCode);
      socket.emit('room_joined', { role: 'userA', message: 'Waiting for other person...' });
      console.log(`Room ${roomCode}: userA joined`);

    } else if (!room.userB) {
      room.userB = { socketId: socket.id, speaks, hears };
      socket.join(roomCode);
      socket.emit('room_joined', { role: 'userB', message: 'Connected!' });

      // Notify userA that call can start
      io.to(room.userA.socketId).emit('user_joined', { message: 'Other person joined! Starting call...' });
      console.log(`Room ${roomCode}: userB joined - call starting`);

    } else {
      // Room is full
      socket.emit('room_full', { message: 'Room is full' });
    }
  });

  // ── Receive translated text, send to other person as audio trigger ──
  socket.on('send_text', ({ roomCode, text, targetLang }) => {
    const room = rooms[roomCode];
    if (!room) return;

    // Figure out who is the other person
    let targetSocketId = null;
    if (room.userA && room.userA.socketId === socket.id) {
      targetSocketId = room.userB?.socketId;
    } else if (room.userB && room.userB.socketId === socket.id) {
      targetSocketId = room.userA?.socketId;
    }

    if (targetSocketId) {
      // Send text to other person to be spoken via TTS
      io.to(targetSocketId).emit('receive_text', { text, targetLang });
      console.log(`Room ${roomCode}: Sent "${text}" → ${targetLang}`);
    }
  });

  // ── WebRTC Signaling ──
  socket.on('webrtc_offer', ({ roomCode, offer }) => {
    socket.to(roomCode).emit('webrtc_offer', { offer });
  });

  socket.on('webrtc_answer', ({ roomCode, answer }) => {
    socket.to(roomCode).emit('webrtc_answer', { answer });
  });

  socket.on('webrtc_ice_candidate', ({ roomCode, candidate }) => {
    socket.to(roomCode).emit('webrtc_ice_candidate', { candidate });
  });

  // ── Disconnect ──
  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);

    // Find and clean up room
    for (const roomCode in rooms) {
      const room = rooms[roomCode];
      if (room.userA?.socketId === socket.id || room.userB?.socketId === socket.id) {
        // Notify other person
        socket.to(roomCode).emit('user_left', { message: 'Other person left the call' });
        delete rooms[roomCode];
        console.log(`Room ${roomCode} closed`);
        break;
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`BaatKaro server running on port ${PORT}`);
});