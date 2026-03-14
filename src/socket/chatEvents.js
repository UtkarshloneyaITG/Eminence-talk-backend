import Message from '../models/Message.js';
import Chat from '../models/Chat.js';
import Notification from '../models/Notification.js';
import { onlineUsers } from './index.js';

const registerChatEvents = (io, socket) => {
  const userId = socket.user._id.toString();

  // ─── Join chat room ───────────────────────────────────────────────────────
  socket.on('chat:join', ({ chatId }) => {
    socket.join(`chat:${chatId}`);
  });

  socket.on('chat:leave', ({ chatId }) => {
    socket.leave(`chat:${chatId}`);
  });

  // ─── Send message ─────────────────────────────────────────────────────────
  socket.on('message:send', async (data, ack) => {
    try {
      const { chatId, content, type = 'text', attachments = [], replyTo } = data;

      const chat = await Chat.findOne({ _id: chatId, participants: userId });
      if (!chat) return ack?.({ error: 'Chat not found' });

      const message = await Message.create({
        chat: chatId,
        sender: userId,
        content,
        type,
        attachments,
        replyTo: replyTo || null,
      });

      await message.populate([
        { path: 'sender', select: 'username avatar' },
        { path: 'replyTo', select: 'content sender type attachments', populate: { path: 'sender', select: 'username avatar' } },
      ]);

      // Update chat
      chat.lastMessage = message._id;
      chat.lastActivity = new Date();
      await chat.save();

      // Broadcast to chat room
      io.to(`chat:${chatId}`).emit('message:new', { message });

      // Send notifications to offline participants
      const offlineParticipants = chat.participants.filter(
        (p) => p.toString() !== userId && !onlineUsers.has(p.toString())
      );

      if (offlineParticipants.length > 0) {
        const notifications = offlineParticipants.map((recipientId) => ({
          recipient: recipientId,
          sender: userId,
          type: 'new_message',
          title: `New message from ${socket.user.username}`,
          body: type === 'text' ? content?.substring(0, 100) : `Sent a ${type}`,
          meta: { chatId, messageId: message._id },
        }));
        await Notification.insertMany(notifications);
      }

      // Push real-time notification to online participants not in the chat room
      chat.participants.forEach((participantId) => {
        const pid = participantId.toString();
        if (pid !== userId) {
          io.to(`user:${pid}`).emit('notification:new', {
            type: 'new_message',
            chatId,
            message: { _id: message._id, content, type, sender: message.sender },
          });
        }
      });

      ack?.({ success: true, message });
    } catch (err) {
      console.error('[Socket] message:send error:', err);
      ack?.({ error: 'Failed to send message' });
    }
  });

  // ─── Edit message ─────────────────────────────────────────────────────────
  socket.on('message:edit', async ({ messageId, content }, ack) => {
    try {
      const message = await Message.findOne({ _id: messageId, sender: userId });
      if (!message) return ack?.({ error: 'Message not found' });

      message.editHistory.push({ content: message.content });
      message.content = content;
      message.isEdited = true;
      await message.save();
      await message.populate('sender', 'username avatar');

      io.to(`chat:${message.chat.toString()}`).emit('message:edited', { message });
      ack?.({ success: true, message });
    } catch (err) {
      ack?.({ error: 'Failed to edit message' });
    }
  });

  // ─── Delete message ───────────────────────────────────────────────────────
  socket.on('message:delete', async ({ messageId }, ack) => {
    try {
      const message = await Message.findOne({ _id: messageId, sender: userId });
      if (!message) return ack?.({ error: 'Not authorized' });

      message.isDeleted = true;
      message.deletedAt = new Date();
      await message.save();

      io.to(`chat:${message.chat.toString()}`).emit('message:deleted', { messageId, chatId: message.chat });
      ack?.({ success: true });
    } catch (err) {
      ack?.({ error: 'Failed to delete message' });
    }
  });

  // ─── Reactions ────────────────────────────────────────────────────────────
  socket.on('message:react', async ({ messageId, emoji }, ack) => {
    try {
      const message = await Message.findById(messageId);
      if (!message) return ack?.({ error: 'Message not found' });

      const existing = message.reactions.find((r) => r.emoji === emoji);
      let action = 'added';
      if (existing) {
        const idx = existing.users.findIndex((u) => u.toString() === userId);
        if (idx > -1) {
          existing.users.splice(idx, 1);
          action = 'removed';
          if (existing.users.length === 0)
            message.reactions = message.reactions.filter((r) => r.emoji !== emoji);
        } else {
          existing.users.push(userId);
        }
      } else {
        message.reactions.push({ emoji, users: [userId] });
      }

      await message.save();
      io.to(`chat:${message.chat.toString()}`).emit('message:reaction', {
        messageId, emoji, userId, action, reactions: message.reactions,
      });
      ack?.({ success: true });
    } catch (err) {
      ack?.({ error: 'Failed to add reaction' });
    }
  });

  // ─── Read receipts ────────────────────────────────────────────────────────
  socket.on('message:read', async ({ chatId, messageIds }) => {
    try {
      await Message.updateMany(
        { _id: { $in: messageIds }, 'readBy.user': { $ne: userId } },
        { $addToSet: { readBy: { user: userId, readAt: new Date() } } }
      );
      socket.to(`chat:${chatId}`).emit('message:read', { chatId, userId, messageIds });
    } catch (err) {
      console.error('[Socket] read receipt error:', err);
    }
  });
};

export default registerChatEvents;
