import User from '../models/User.js';
import { cloudinary } from '../config/cloudinary.js';
import { AppError } from '../middleware/errorHandler.js';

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
    await User.findByIdAndUpdate(req.user._id, { $pull: { contacts: req.params.userId } });
    res.json({ message: 'Contact removed' });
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
