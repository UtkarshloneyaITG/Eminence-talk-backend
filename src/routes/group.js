import { Router } from 'express';
import { protect } from '../middleware/auth.js';
import Group from '../models/Group.js';
import Chat from '../models/Chat.js';
import Message from '../models/Message.js';
import { AppError } from '../middleware/errorHandler.js';
import { avatarUpload } from '../config/cloudinary.js';
import { getIO } from '../socket/index.js';

const router = Router();
router.use(protect);

// Get group details (full members populated)
router.get('/:groupId', async (req, res, next) => {
  try {
    const group = await Group.findOne({
      _id: req.params.groupId,
      'members.user': req.user._id,
    }).populate('members.user', 'username avatar status');

    if (!group) throw new AppError('Group not found', 404);
    res.json({ group });
  } catch (err) {
    next(err);
  }
});

// Update group info (name / description / avatar) — owner or admin only
router.patch('/:groupId', avatarUpload.single('avatar'), async (req, res, next) => {
  try {
    const { name, description } = req.body;
    const group = await Group.findOne({
      _id: req.params.groupId,
      'members.user': req.user._id,
      'members.role': { $in: ['owner', 'admin'] },
    });
    if (!group) throw new AppError('Group not found or insufficient permissions', 404);

    if (name) group.name = name;
    if (description !== undefined) group.description = description;
    if (req.file) group.avatar = { url: req.file.path, publicId: req.file.filename };

    await group.save();

    // Notify all participants
    const io = getIO();
    const chat = await Chat.findById(group.chat);
    chat?.participants.forEach((pid) => {
      io?.to(`user:${pid.toString()}`).emit('group:updated', {
        chatId: group.chat.toString(),
        update: { name: group.name, description: group.description, avatar: group.avatar },
      });
    });

    res.json({ group });
  } catch (err) {
    next(err);
  }
});

// Add members — owner or admin only
router.post('/:groupId/members', async (req, res, next) => {
  try {
    const { userIds } = req.body;
    const group = await Group.findOne({
      _id: req.params.groupId,
      'members.user': req.user._id,
    });
    if (!group) throw new AppError('Group not found', 404);

    const isAdminOrOwner = group.members.some(
      (m) => m.user.toString() === req.user._id.toString() && ['owner', 'admin'].includes(m.role)
    );
    if (!isAdminOrOwner) throw new AppError('Only admins can add members', 403);

    // Filter already-existing members
    const existing = new Set(group.members.map((m) => m.user.toString()));
    const toAdd = userIds.filter((id) => !existing.has(id));

    if (toAdd.length === 0) return res.json({ message: 'All users already in group' });

    const newMembers = toAdd.map((uid) => ({ user: uid, role: 'member' }));
    group.members.push(...newMembers);
    await group.save();

    await Chat.findByIdAndUpdate(group.chat, {
      $addToSet: { participants: { $each: toAdd } },
      $push: { settings: { $each: toAdd.map((uid) => ({ user: uid })) } },
    });

    // Get populated chat for socket event
    const updatedChat = await Chat.findById(group.chat)
      .populate('participants', 'username email avatar status lastSeen')
      .populate({
        path: 'group',
        select: 'name avatar description members settings createdBy',
        populate: { path: 'members.user', select: 'username avatar status' },
      })
      .populate({ path: 'lastMessage', populate: { path: 'sender', select: 'username avatar' } });

    const io = getIO();
    // Send full chat to newly added members
    toAdd.forEach((uid) => {
      io?.to(`user:${uid}`).emit('chat:new', { chat: updatedChat });
    });
    // Notify existing participants of member update
    group.members.forEach((m) => {
      const id = m.user?._id?.toString() ?? m.user.toString();
      if (!toAdd.includes(id)) {
        io?.to(`user:${id}`).emit('group:memberAdded', {
          chatId: group.chat.toString(),
          newMembers: toAdd,
        });
      }
    });

    res.json({ message: 'Members added', chat: updatedChat });
  } catch (err) {
    next(err);
  }
});

// Change a member's role (owner only for making/revoking admin)
router.patch('/:groupId/members/:userId/role', async (req, res, next) => {
  try {
    const { groupId, userId } = req.params;
    const { role } = req.body; // 'admin' | 'member'

    if (!['admin', 'member'].includes(role)) throw new AppError('Invalid role', 400);

    const group = await Group.findById(groupId);
    if (!group) throw new AppError('Group not found', 404);

    // Only the owner can change roles
    const requester = group.members.find((m) => m.user.toString() === req.user._id.toString());
    if (!requester || requester.role !== 'owner') {
      throw new AppError('Only the group owner can change roles', 403);
    }

    // Cannot change the owner's own role
    const target = group.members.find((m) => m.user.toString() === userId);
    if (!target) throw new AppError('Member not found', 404);
    if (target.role === 'owner') throw new AppError('Cannot change owner role', 400);

    target.role = role;
    await group.save();

    const io = getIO();
    const chatId = group.chat.toString();
    group.members.forEach((m) => {
      const id = m.user?.toString?.() ?? m.user;
      io?.to(`user:${id}`).emit('group:roleChanged', { chatId, userId, role });
    });

    res.json({ message: 'Role updated' });
  } catch (err) {
    next(err);
  }
});

// Remove member or leave group
router.delete('/:groupId/members/:userId', async (req, res, next) => {
  try {
    const { groupId, userId } = req.params;
    const isSelf = userId === req.user._id.toString();

    const group = await Group.findById(groupId);
    if (!group) throw new AppError('Group not found', 404);

    if (!isSelf) {
      const requester = group.members.find((m) => m.user.toString() === req.user._id.toString());
      if (!requester || !['owner', 'admin'].includes(requester.role)) {
        throw new AppError('Only admins can remove members', 403);
      }
      // Admin cannot remove another admin — only owner can
      const target = group.members.find((m) => m.user.toString() === userId);
      if (target?.role === 'admin' && requester.role !== 'owner') {
        throw new AppError('Admins cannot remove other admins', 403);
      }
      if (target?.role === 'owner') {
        throw new AppError('Cannot remove the group owner', 403);
      }
    }

    group.members = group.members.filter((m) => m.user.toString() !== userId);
    await group.save();
    await Chat.findByIdAndUpdate(group.chat, { $pull: { participants: userId } });

    const io = getIO();
    const chatId = group.chat.toString();

    group.members.forEach((m) => {
      const id = m.user?.toString?.() ?? m.user;
      io?.to(`user:${id}`).emit('group:memberRemoved', { chatId, removedUserId: userId });
    });
    io?.to(`user:${userId}`).emit('chat:removed', { chatId });

    res.json({ message: isSelf ? 'Left group' : 'Member removed' });
  } catch (err) {
    next(err);
  }
});

// Delete entire group (owner only)
router.delete('/:groupId', async (req, res, next) => {
  try {
    const group = await Group.findById(req.params.groupId);
    if (!group) throw new AppError('Group not found', 404);

    const requester = group.members.find((m) => m.user.toString() === req.user._id.toString());
    if (!requester || requester.role !== 'owner') {
      throw new AppError('Only the group owner can delete the group', 403);
    }

    const chatId = group.chat.toString();
    const participantIds = [...group.members.map((m) => m.user.toString())];

    // Hard delete messages + chat + group
    await Message.deleteMany({ chat: group.chat });
    await Chat.findByIdAndDelete(group.chat);
    await Group.findByIdAndDelete(group._id);

    const io = getIO();
    participantIds.forEach((pid) => {
      io?.to(`user:${pid}`).emit('chat:removed', { chatId });
    });

    res.json({ message: 'Group deleted' });
  } catch (err) {
    next(err);
  }
});

export default router;
