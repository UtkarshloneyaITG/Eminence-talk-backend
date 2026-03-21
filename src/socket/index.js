import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import registerChatEvents from './chatEvents.js';
import registerCanvasEvents from './canvasEvents.js';

// In-memory presence map: userId -> Set<socketId>
export const onlineUsers = new Map();

// Singleton so controllers can emit socket events
let ioInstance = null;
export const getIO = () => ioInstance;

const initSocketServer = (io) => {
  ioInstance = io;
  // ─── JWT Auth Middleware ────────────────────────────────────────────────
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.query?.token;
      if (!token) return next(new Error('Authentication error: No token'));

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select('username avatar status');
      if (!user) return next(new Error('Authentication error: User not found'));

      socket.user = user;
      next();
    } catch {
      next(new Error('Authentication error: Invalid token'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.user._id.toString();
    console.log(`[Socket] Connected: ${socket.user.username} (${socket.id})`);

    // ─── Presence ──────────────────────────────────────────────────────────
    if (!onlineUsers.has(userId)) onlineUsers.set(userId, new Set());
    onlineUsers.get(userId).add(socket.id);

    // Update DB status
    await User.findByIdAndUpdate(userId, { status: 'online', lastSeen: new Date() });

    // Broadcast online status to all connected clients
    socket.broadcast.emit('user:status', { userId, status: 'online' });

    // Join personal room for targeted notifications
    socket.join(`user:${userId}`);

    // ─── Event Handlers ────────────────────────────────────────────────────
    registerChatEvents(io, socket);
    registerCanvasEvents(io, socket);

    // ─── Typing Indicator ──────────────────────────────────────────────────
    socket.on('typing:start', ({ chatId }) => {
      socket.to(`chat:${chatId}`).emit('typing:start', {
        chatId,
        user: { _id: userId, username: socket.user.username, avatar: socket.user.avatar },
      });
    });

    socket.on('typing:stop', ({ chatId }) => {
      socket.to(`chat:${chatId}`).emit('typing:stop', { chatId, userId });
    });

    // ─── Disconnect ────────────────────────────────────────────────────────
    socket.on('disconnect', async (reason) => {
      console.log(`[Socket] Disconnected: ${socket.user.username} — ${reason}`);

      const sockets = onlineUsers.get(userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          onlineUsers.delete(userId);
          await User.findByIdAndUpdate(userId, { status: 'offline', lastSeen: new Date() });
          socket.broadcast.emit('user:status', { userId, status: 'offline', lastSeen: new Date() });
        }
      }
    });

    // Emit current online users list to newly connected client
    socket.emit('users:online', Array.from(onlineUsers.keys()));
  });
};

export default initSocketServer;
