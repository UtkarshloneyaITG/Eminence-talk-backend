import { Router } from 'express';
import { protect } from '../middleware/auth.js';
import Group from '../models/Group.js';
import Chat from '../models/Chat.js';
import { AppError } from '../middleware/errorHandler.js';
import { avatarUpload } from '../config/cloudinary.js';

const router = Router();
router.use(protect);

// Update group info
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
    res.json({ group });
  } catch (err) {
    next(err);
  }
});

// Add members
router.post('/:groupId/members', async (req, res, next) => {
  try {
    const { userIds } = req.body;
    const group = await Group.findById(req.params.groupId);
    if (!group) throw new AppError('Group not found', 404);

    const newMembers = userIds.map((uid) => ({ user: uid, role: 'member' }));
    group.members.push(...newMembers);
    await group.save();

    await Chat.findByIdAndUpdate(group.chat, { $addToSet: { participants: { $each: userIds } } });
    res.json({ message: 'Members added' });
  } catch (err) {
    next(err);
  }
});

// Remove / leave group
router.delete('/:groupId/members/:userId', async (req, res, next) => {
  try {
    const { groupId, userId } = req.params;
    const group = await Group.findById(groupId);
    if (!group) throw new AppError('Group not found', 404);

    group.members = group.members.filter((m) => m.user.toString() !== userId);
    await group.save();
    await Chat.findByIdAndUpdate(group.chat, { $pull: { participants: userId } });
    res.json({ message: 'Member removed' });
  } catch (err) {
    next(err);
  }
});

export default router;
