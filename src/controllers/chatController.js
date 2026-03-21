import Chat from '../models/Chat.js';
import Group from '../models/Group.js';
import Message from '../models/Message.js';
import User from '../models/User.js';
import { AppError } from '../middleware/errorHandler.js';
import { getIO } from '../socket/index.js';
import { v4 as uuid } from 'uuid';

// Get all chats for the current user
export const getChats = async (req, res, next) => {
  try {
    const chats = await Chat.find({
      participants: req.user._id,
      isActive: true,
    })
      .populate('participants', 'username email avatar status lastSeen')
      .populate({
        path: 'group',
        select: 'name avatar description members settings createdBy',
        populate: { path: 'members.user', select: 'username avatar status' },
      })
      .populate({
        path: 'lastMessage',
        populate: { path: 'sender', select: 'username avatar' },
      })
      .sort({ lastActivity: -1 });

    res.json({ chats });
  } catch (err) {
    next(err);
  }
};

// Create or get direct chat
export const getOrCreateDirectChat = async (req, res, next) => {
  try {
    const { userId } = req.params;
    if (userId === req.user._id.toString()) throw new AppError('Cannot chat with yourself', 400);

    const target = await User.findById(userId);
    if (!target) throw new AppError('User not found', 404);

    // Find existing direct chat
    let chat = await Chat.findOne({
      type: 'direct',
      participants: { $all: [req.user._id, userId], $size: 2 },
    })
      .populate('participants', 'username email avatar status lastSeen')
      .populate({ path: 'lastMessage', populate: { path: 'sender', select: 'username avatar' } });

    if (!chat) {
      chat = await Chat.create({
        type: 'direct',
        participants: [req.user._id, userId],
        settings: [
          { user: req.user._id },
          { user: userId },
        ],
      });
      chat = await chat.populate('participants', 'username email avatar status lastSeen');
    }

    res.json({ chat });
  } catch (err) {
    next(err);
  }
};

// Create group chat
export const createGroupChat = async (req, res, next) => {
  try {
    const { name, description, memberIds, members } = req.body;
    if (!name) throw new AppError('Group name is required', 400);
    const rawIds = memberIds || members || [];

    const uniqueMembers = [...new Set([...rawIds, req.user._id.toString()])];

    // Create Chat first
    const chat = await Chat.create({
      type: 'group',
      participants: uniqueMembers,
      settings: uniqueMembers.map((uid) => ({ user: uid })),
    });

    // Create Group record
    const group = await Group.create({
      name,
      description: description || '',
      chat: chat._id,
      createdBy: req.user._id,
      members: uniqueMembers.map((uid) => ({
        user: uid,
        role: uid === req.user._id.toString() ? 'owner' : 'member',
      })),
      settings: { inviteLink: uuid() },
    });

    // Link group to chat
    chat.group = group._id;
    await chat.save();

    const populated = await Chat.findById(chat._id)
      .populate('participants', 'username email avatar status lastSeen')
      .populate({
        path: 'group',
        select: 'name avatar description members settings createdBy',
        populate: { path: 'members.user', select: 'username avatar status' },
      });

    // Notify all members of the new group chat
    const io = getIO();
    uniqueMembers.forEach((pid) => {
      io?.to(`user:${pid.toString()}`).emit('chat:new', { chat: populated });
    });

    res.status(201).json({ chat: populated });
  } catch (err) {
    next(err);
  }
};

// Get pinned messages for a chat
export const getPinnedMessages = async (req, res, next) => {
  try {
    const chat = await Chat.findById(req.params.chatId).populate({
      path: 'pinnedMessages',
      populate: { path: 'sender', select: 'username avatar' },
    });
    if (!chat) throw new AppError('Chat not found', 404);
    res.json({ pinnedMessages: chat.pinnedMessages });
  } catch (err) {
    next(err);
  }
};

// Delete only messages sent by the requesting user; chat and friend's messages stay intact
export const deleteChat = async (req, res, next) => {
  try {
    const myId = req.user._id;
    const chat = await Chat.findOne({ _id: req.params.chatId, participants: myId });
    if (!chat) throw new AppError('Chat not found', 404);

    const chatId = chat._id.toString();

    // Remove only this user's sent messages
    await Message.deleteMany({ chat: chat._id, sender: myId });

    // Recalculate lastMessage from remaining messages
    const lastMsg = await Message.findOne({ chat: chat._id })
      .sort({ createdAt: -1 })
      .populate('sender', 'username avatar');

    await Chat.findByIdAndUpdate(chat._id, { lastMessage: lastMsg?._id || null });

    // Notify all participants: pass who deleted and the new lastMessage
    const io = getIO();
    chat.participants.forEach((pid) => {
      io?.to(`user:${pid.toString()}`).emit('chat:cleared', {
        chatId,
        deletedBy: myId.toString(),
        lastMessage: lastMsg || null,
      });
    });

    res.json({ message: 'Chat cleared', lastMessage: lastMsg || null });
  } catch (err) {
    next(err);
  }
};

// Archive / mute chat
export const updateChatSettings = async (req, res, next) => {
  try {
    const { chatId } = req.params;
    const { isMuted, isArchived } = req.body;

    const chat = await Chat.findOneAndUpdate(
      { _id: chatId, 'settings.user': req.user._id },
      { $set: { 'settings.$.isMuted': isMuted, 'settings.$.isArchived': isArchived } },
      { new: true }
    );
    if (!chat) throw new AppError('Chat not found', 404);
    res.json({ message: 'Settings updated' });
  } catch (err) {
    next(err);
  }
};
