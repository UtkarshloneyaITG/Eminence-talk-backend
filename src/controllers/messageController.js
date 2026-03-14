import Message from '../models/Message.js';
import Chat from '../models/Chat.js';
import Notification from '../models/Notification.js';
import { AppError } from '../middleware/errorHandler.js';

const PAGE_SIZE = 40;

// Get messages with cursor-based pagination
export const getMessages = async (req, res, next) => {
  try {
    const { chatId } = req.params;
    const { before, limit = PAGE_SIZE } = req.query;

    const chat = await Chat.findOne({ _id: chatId, participants: req.user._id });
    if (!chat) throw new AppError('Chat not found', 404);

    const query = { chat: chatId };
    if (before) query.createdAt = { $lt: new Date(before) };

    const messages = await Message.find(query)
      .sort({ createdAt: -1 })
      .limit(Number(limit))
      .populate('sender', 'username avatar')
      .populate('replyTo', 'content sender type attachments')
      .lean();

    // Mark messages as read
    const unreadIds = messages
      .filter((m) => !m.readBy?.some((r) => r.user.toString() === req.user._id.toString()))
      .map((m) => m._id);

    if (unreadIds.length) {
      await Message.updateMany(
        { _id: { $in: unreadIds } },
        { $addToSet: { readBy: { user: req.user._id, readAt: new Date() } } }
      );
    }

    res.json({ messages: messages.reverse(), hasMore: messages.length === Number(limit) });
  } catch (err) {
    next(err);
  }
};

// Send a message (REST fallback — socket is primary)
export const sendMessage = async (req, res, next) => {
  try {
    const { chatId } = req.params;
    const { content, type = 'text', replyTo } = req.body;

    const chat = await Chat.findOne({ _id: chatId, participants: req.user._id });
    if (!chat) throw new AppError('Chat not found', 404);

    const message = await Message.create({
      chat: chatId,
      sender: req.user._id,
      content,
      type,
      replyTo: replyTo || null,
    });

    await message.populate('sender', 'username avatar');

    // Update chat last message
    chat.lastMessage = message._id;
    chat.lastActivity = new Date();
    await chat.save();

    res.status(201).json({ message });
  } catch (err) {
    next(err);
  }
};

export const editMessage = async (req, res, next) => {
  try {
    const message = await Message.findOne({ _id: req.params.messageId, sender: req.user._id });
    if (!message) throw new AppError('Message not found or unauthorized', 404);
    if (message.isDeleted) throw new AppError('Cannot edit deleted message', 400);

    message.editHistory.push({ content: message.content });
    message.content = req.body.content;
    message.isEdited = true;
    await message.save();

    await message.populate('sender', 'username avatar');
    res.json({ message });
  } catch (err) {
    next(err);
  }
};

export const deleteMessage = async (req, res, next) => {
  try {
    const message = await Message.findOne({ _id: req.params.messageId, sender: req.user._id });
    if (!message) throw new AppError('Message not found or unauthorized', 404);

    message.isDeleted = true;
    message.deletedAt = new Date();
    await message.save();

    res.json({ message: 'Message deleted' });
  } catch (err) {
    next(err);
  }
};

export const addReaction = async (req, res, next) => {
  try {
    const { emoji } = req.body;
    const message = await Message.findById(req.params.messageId);
    if (!message) throw new AppError('Message not found', 404);

    const existing = message.reactions.find((r) => r.emoji === emoji);
    if (existing) {
      const idx = existing.users.indexOf(req.user._id);
      if (idx > -1) {
        existing.users.splice(idx, 1);
        if (existing.users.length === 0) {
          message.reactions = message.reactions.filter((r) => r.emoji !== emoji);
        }
      } else {
        existing.users.push(req.user._id);
      }
    } else {
      message.reactions.push({ emoji, users: [req.user._id] });
    }

    await message.save();
    await message.populate('sender', 'username avatar');
    res.json({ message });
  } catch (err) {
    next(err);
  }
};

export const pinMessage = async (req, res, next) => {
  try {
    const { messageId } = req.params;
    const message = await Message.findById(messageId);
    if (!message) throw new AppError('Message not found', 404);

    message.isPinned = !message.isPinned;
    message.pinnedBy = message.isPinned ? req.user._id : null;
    message.pinnedAt = message.isPinned ? new Date() : null;
    await message.save();

    // Update chat pinnedMessages list
    const update = message.isPinned
      ? { $addToSet: { pinnedMessages: messageId } }
      : { $pull: { pinnedMessages: messageId } };
    await Chat.findByIdAndUpdate(message.chat, update);

    res.json({ isPinned: message.isPinned });
  } catch (err) {
    next(err);
  }
};

export const searchMessages = async (req, res, next) => {
  try {
    const { chatId } = req.params;
    const { q } = req.query;
    if (!q || q.trim().length < 2) return res.json({ messages: [] });

    const messages = await Message.find({
      chat: chatId,
      content: { $regex: q.trim(), $options: 'i' },
      isDeleted: false,
    })
      .sort({ createdAt: -1 })
      .limit(30)
      .populate('sender', 'username avatar');

    res.json({ messages });
  } catch (err) {
    next(err);
  }
};
