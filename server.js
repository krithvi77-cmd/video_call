const express = require('express');
const path = require('path');
const http = require('http');
const socketIO = require('socket.io');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = socketIO(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

const PORT = 1423;

// Serve static files from the public directory
app.use(express.static(path.join(__dirname, 'public')));

// Serve index.html on root path
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Socket.io event handlers for WebRTC signaling
io.on('connection', (socket) => {
  console.log(`[${socket.id}] Connected`);

 
  socket.on('join-room', (roomId) => {
    socket.join(roomId);
    const userCount = io.sockets.adapter.rooms.get(roomId)?.size || 0;
    console.log(`[${socket.id}] Joined room: ${roomId} (${userCount} users)`);
    
    socket.broadcast.to(roomId).emit('user-joined', { userId: socket.id });
    
    const existingUsers = Array.from(io.sockets.adapter.rooms.get(roomId) || [])
      .filter(id => id !== socket.id);
    socket.emit('existing-users', existingUsers);
  });


  socket.on('offer', (data) => {
    io.to(data.to).emit('offer', { from: socket.id, offer: data.offer });
  });

  socket.on('answer', (data) => {
    io.to(data.to).emit('answer', { from: socket.id, answer: data.answer });
  });

  socket.on('ice-candidate', (data) => {
    io.to(data.to).emit('ice-candidate', { from: socket.id, candidate: data.candidate });
  });

  socket.on('screen-share-start', (data) => {
    socket.broadcast.to(data.roomId).emit('screen-share-start', { userId: socket.id });
  });

  socket.on('screen-share-stop', (data) => {
    socket.broadcast.to(data.roomId).emit('screen-share-stop', { userId: socket.id });
  });

  socket.on('disconnect', () => {
    io.emit('user-disconnected', socket.id);
  });
});

// Start the server
server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});