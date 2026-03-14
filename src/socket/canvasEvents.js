import Canvas from '../models/Canvas.js';
import Chat from '../models/Chat.js';
import Message from '../models/Message.js';

// In-memory canvas state for ultra-low latency
// canvasId -> { strokes: [], activeUsers: Set }
const canvasRooms = new Map();

const registerCanvasEvents = (io, socket) => {
  const userId = socket.user._id.toString();

  // ─── Open / join canvas session ───────────────────────────────────────────
  socket.on('canvas:join', async ({ canvasId, chatId }, ack) => {
    try {
      let canvas = await Canvas.findById(canvasId);

      if (!canvas) {
        // Verify chat membership
        const chat = await Chat.findOne({ _id: chatId, participants: userId });
        if (!chat) return ack?.({ error: 'Unauthorized' });

        canvas = await Canvas.create({ chat: chatId, createdBy: userId });
      }

      socket.join(`canvas:${canvas._id}`);

      // Initialize in-memory room
      if (!canvasRooms.has(canvas._id.toString())) {
        canvasRooms.set(canvas._id.toString(), {
          strokes: canvas.strokes || [],
          activeUsers: new Set(),
        });
      }
      canvasRooms.get(canvas._id.toString()).activeUsers.add(userId);

      // Notify room of new collaborator
      socket.to(`canvas:${canvas._id}`).emit('canvas:user_joined', {
        userId,
        username: socket.user.username,
        avatar: socket.user.avatar,
      });

      // Send current canvas state to new joiner
      ack?.({
        success: true,
        canvasId: canvas._id,
        strokes: canvasRooms.get(canvas._id.toString()).strokes,
        activeUsers: Array.from(canvasRooms.get(canvas._id.toString()).activeUsers),
      });
    } catch (err) {
      ack?.({ error: 'Failed to join canvas' });
    }
  });

  // ─── Drawing events (high frequency) ─────────────────────────────────────
  socket.on('canvas:draw_start', ({ canvasId, tool, color, size, opacity, point }) => {
    socket.to(`canvas:${canvasId}`).emit('canvas:draw_start', {
      userId, tool, color, size, opacity, point,
    });
  });

  socket.on('canvas:draw_move', ({ canvasId, point }) => {
    // Broadcast to others without persistence (ultra-low latency)
    socket.to(`canvas:${canvasId}`).emit('canvas:draw_move', { userId, point });
  });

  socket.on('canvas:draw_end', async ({ canvasId, stroke }) => {
    try {
      // Add to in-memory state
      const room = canvasRooms.get(canvasId);
      if (room) room.strokes.push({ ...stroke, user: userId });

      // Broadcast end of stroke to room
      socket.to(`canvas:${canvasId}`).emit('canvas:draw_end', { userId, stroke });

      // Persist stroke to DB (throttled — every 10 strokes)
      if (room && room.strokes.length % 10 === 0) {
        await Canvas.findByIdAndUpdate(canvasId, {
          $push: { strokes: { $each: [{ ...stroke, user: userId }] } },
        });
      }
    } catch (err) {
      console.error('[Canvas] draw_end error:', err);
    }
  });

  // ─── Cursor position sharing ──────────────────────────────────────────────
  socket.on('canvas:cursor', ({ canvasId, x, y }) => {
    socket.to(`canvas:${canvasId}`).emit('canvas:cursor', { userId, x, y });
  });

  // ─── Undo last stroke ─────────────────────────────────────────────────────
  socket.on('canvas:undo', async ({ canvasId }, ack) => {
    try {
      const room = canvasRooms.get(canvasId);
      if (!room) return;

      // Find last stroke by this user and remove it
      for (let i = room.strokes.length - 1; i >= 0; i--) {
        if (room.strokes[i].user?.toString() === userId) {
          room.strokes.splice(i, 1);
          break;
        }
      }

      io.to(`canvas:${canvasId}`).emit('canvas:undo', { userId, strokes: room.strokes });
      ack?.({ success: true });
    } catch (err) {
      ack?.({ error: 'Undo failed' });
    }
  });

  // ─── Clear canvas ─────────────────────────────────────────────────────────
  socket.on('canvas:clear', async ({ canvasId }, ack) => {
    try {
      const room = canvasRooms.get(canvasId);
      if (room) room.strokes = [];

      await Canvas.findByIdAndUpdate(canvasId, { $set: { strokes: [] } });
      io.to(`canvas:${canvasId}`).emit('canvas:clear', { userId });
      ack?.({ success: true });
    } catch (err) {
      ack?.({ error: 'Clear failed' });
    }
  });

  // ─── Save & send drawing to chat ──────────────────────────────────────────
  socket.on('canvas:send_to_chat', async ({ canvasId, imageUrl, chatId, publicId }, ack) => {
    try {
      // Save snapshot to Canvas
      await Canvas.findByIdAndUpdate(canvasId, {
        $push: { snapshots: { url: imageUrl, publicId, createdBy: userId } },
      });

      // Create message with canvas attachment
      const message = await Message.create({
        chat: chatId,
        sender: userId,
        type: 'canvas',
        attachments: [{ url: imageUrl, publicId, type: 'canvas', name: 'Drawing' }],
        canvasData: canvasId,
      });

      await message.populate('sender', 'username avatar');

      io.to(`chat:${chatId}`).emit('message:new', { message });
      ack?.({ success: true, message });
    } catch (err) {
      ack?.({ error: 'Failed to send canvas to chat' });
    }
  });

  // ─── Leave canvas ─────────────────────────────────────────────────────────
  socket.on('canvas:leave', async ({ canvasId }) => {
    socket.leave(`canvas:${canvasId}`);
    const room = canvasRooms.get(canvasId);
    if (room) {
      room.activeUsers.delete(userId);
      // Flush strokes to DB when last user leaves
      if (room.activeUsers.size === 0) {
        await Canvas.findByIdAndUpdate(canvasId, { $set: { strokes: room.strokes } });
        canvasRooms.delete(canvasId);
      }
    }
    socket.to(`canvas:${canvasId}`).emit('canvas:user_left', { userId });
  });
};

export default registerCanvasEvents;
