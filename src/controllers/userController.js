import User from '../models/User.js';
import Chat from '../models/Chat.js';
import Message from '../models/Message.js';
import Notification from '../models/Notification.js';
import { cloudinary } from '../config/cloudinary.js';
import { AppError } from '../middleware/errorHandler.js';
import { getIO } from '../socket/index.js';

export const searchUsers = async (req, res, next) => {
  try {
    const { q } = req.query;
    if (!q || q.trim().length < 2) return res.json({ users: [] });

    const users = await User.find({
      $or: [
        { username: { $regex: q.trim(), $options: 'i' } },
        { email: { $regex: q.trim(), $options: 'i' } },
      ],
      _id: { $ne: req.user._id },
    })
      .select('username email avatar status lastSeen bio')
      .limit(20);

    res.json({ users });
  } catch (err) {
    next(err);
  }
};

export const getUserById = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id).select(
      'username email avatar status lastSeen bio theme contacts'
    );
    if (!user) throw new AppError('User not found', 404);
    res.json({ user });
  } catch (err) {
    next(err);
  }
};

export const updateProfile = async (req, res, next) => {
  try {
    const { username, bio, theme } = req.body;
    const update = {};

    if (username) {
      const exists = await User.findOne({ username, _id: { $ne: req.user._id } });
      if (exists) throw new AppError('Username already taken', 409);
      update.username = username;
    }
    if (bio !== undefined) update.bio = bio;
    if (theme) update.theme = { ...req.user.theme, ...theme };

    const user = await User.findByIdAndUpdate(req.user._id, update, {
      new: true,
      runValidators: true,
    });
    res.json({ user: user.toPublicJSON() });
  } catch (err) {
    next(err);
  }
};

export const updateAvatar = async (req, res, next) => {
  try {
    if (!req.file) throw new AppError('No file provided', 400);

    // Delete old avatar if exists
    if (req.user.avatar?.publicId) {
      await cloudinary.uploader.destroy(req.user.avatar.publicId);
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { avatar: { url: req.file.path, publicId: req.file.filename } },
      { new: true }
    );
    res.json({ user: user.toPublicJSON() });
  } catch (err) {
    next(err);
  }
};

export const updateStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    const allowed = ['online', 'offline', 'away', 'busy'];
    if (!allowed.includes(status)) throw new AppError('Invalid status', 400);

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { status, lastSeen: new Date() },
      { new: true }
    );
    res.json({ user: user.toPublicJSON() });
  } catch (err) {
    next(err);
  }
};

export const getContacts = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).populate(
      'contacts',
      'username email avatar status lastSeen bio'
    );
    res.json({ contacts: user.contacts });
  } catch (err) {
    next(err);
  }
};

export const addContact = async (req, res, next) => {
  try {
    const { userId } = req.params;
    if (userId === req.user._id.toString()) throw new AppError('Cannot add yourself', 400);

    const target = await User.findById(userId);
    if (!target) throw new AppError('User not found', 404);

    await User.findByIdAndUpdate(req.user._id, { $addToSet: { contacts: userId } });
    res.json({ message: 'Contact added' });
  } catch (err) {
    next(err);
  }
};

export const removeContact = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const myId = req.user._id.toString();

    // 1. Remove from both contacts arrays
    await Promise.all([
      User.findByIdAndUpdate(myId, { $pull: { contacts: userId } }),
      User.findByIdAndUpdate(userId, { $pull: { contacts: myId } }),
    ]);

    // 2. Hard-delete ALL direct chats between them (+ their messages)
    const chats = await Chat.find({
      type: 'direct',
      participants: { $all: [myId, userId], $size: 2 },
    });

    if (chats.length) {
      const chatIds = chats.map((c) => c._id);

      await Promise.all([
        Message.deleteMany({ chat: { $in: chatIds } }),
        Chat.deleteMany({ _id: { $in: chatIds } }),
      ]);

      // 3. Notify BOTH users so their sidebars update instantly
      const io = getIO();
      chatIds.forEach((chatId) => {
        io?.to(`user:${myId}`).emit('chat:removed', { chatId: chatId.toString() });
        io?.to(`user:${userId}`).emit('chat:removed', { chatId: chatId.toString() });
      });
    }

    res.json({ message: 'Friend removed' });
  } catch (err) {
    next(err);
  }
};

// ─── Friend Requests ──────────────────────────────────────────────────────────

export const getFriendRequests = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).populate(
      'friendRequests.from',
      'username email avatar status bio'
    );
    res.json({ friendRequests: user.friendRequests || [] });
  } catch (err) {
    next(err);
  }
};

export const sendFriendRequest = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const senderId = req.user._id.toString();

    if (userId === senderId) throw new AppError('Cannot send request to yourself', 400);

    const target = await User.findById(userId);
    if (!target) throw new AppError('User not found', 404);

    // Already contacts?
    if (req.user.contacts?.map(String).includes(userId))
      throw new AppError('Already in contacts', 400);

    // Request already pending?
    const alreadySent = target.friendRequests?.some(r => r.from.toString() === senderId);
    if (alreadySent) throw new AppError('Friend request already sent', 400);

    // Add to target's friendRequests
    await User.findByIdAndUpdate(userId, {
      $push: { friendRequests: { from: senderId } },
    });

    // Create notification
    const notif = await Notification.create({
      recipient: userId,
      sender: senderId,
      type: 'contact_request',
      title: `${req.user.username} sent you a friend request`,
      body: 'Accept or decline below',
    });

    const populated = await Notification.findById(notif._id).populate('sender', 'username avatar');

    // Emit real-time to target
    getIO()?.to(`user:${userId}`).emit('friend:request', {
      notification: populated,
      from: { _id: req.user._id, username: req.user.username, avatar: req.user.avatar },
    });

    res.json({ message: 'Friend request sent' });
  } catch (err) {
    next(err);
  }
};

export const acceptFriendRequest = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const myId = req.user._id.toString();

    const me = await User.findById(myId);
    const reqExists = me.friendRequests?.some(r => r.from.toString() === userId);
    if (!reqExists) throw new AppError('Friend request not found', 404);

    // Remove request + add to both contacts
    await User.findByIdAndUpdate(myId, {
      $pull: { friendRequests: { from: userId } },
      $addToSet: { contacts: userId },
    });
    await User.findByIdAndUpdate(userId, { $addToSet: { contacts: myId } });

    // Always create a fresh chat (old one was hard-deleted on unfriend)
    const chat = await Chat.create({
      type: 'direct',
      participants: [myId, userId],
      settings: [{ user: myId }, { user: userId }],
    });

    // Fully populate so both clients can render it immediately
    const populatedChat = await Chat.findById(chat._id)
      .populate('participants', 'username email avatar status lastSeen')
      .populate({ path: 'lastMessage', populate: { path: 'sender', select: 'username avatar' } });

    // Push the new chat to BOTH users' sidebars
    const io = getIO();
    io?.to(`user:${myId}`).emit('chat:new', { chat: populatedChat });
    io?.to(`user:${userId}`).emit('chat:new', { chat: populatedChat });

    // Also notify the original sender
    const notif = await Notification.create({
      recipient: userId,
      sender: myId,
      type: 'contact_accepted',
      title: `${req.user.username} accepted your friend request`,
      body: 'You can now chat with each other',
    });
    const populated = await Notification.findById(notif._id).populate('sender', 'username avatar');
    io?.to(`user:${userId}`).emit('friend:accepted', {
      notification: populated,
      by: { _id: req.user._id, username: req.user.username, avatar: req.user.avatar },
    });

    res.json({ message: 'Friend request accepted', chat: populatedChat });
  } catch (err) {
    next(err);
  }
};

export const declineFriendRequest = async (req, res, next) => {
  try {
    const { userId } = req.params;
    await User.findByIdAndUpdate(req.user._id, {
      $pull: { friendRequests: { from: userId } },
    });
    res.json({ message: 'Friend request declined' });
  } catch (err) {
    next(err);
  }
};

export const updateNotificationSettings = async (req, res, next) => {
  try {
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { notificationSettings: req.body },
      { new: true, runValidators: true }
    );
    res.json({ notificationSettings: user.notificationSettings });
  } catch (err) {
    next(err);
  }
};
