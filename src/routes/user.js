import { Router } from 'express';
import {
  searchUsers, getUserById, updateProfile, updateAvatar,
  updateStatus, getContacts, addContact, removeContact, updateNotificationSettings
} from '../controllers/userController.js';
import { protect } from '../middleware/auth.js';
import { avatarUpload } from '../config/cloudinary.js';

const router = Router();

router.use(protect);

router.get('/search', searchUsers);
router.get('/contacts', getContacts);
router.get('/:id', getUserById);
router.patch('/profile', updateProfile);
router.patch('/avatar', avatarUpload.single('avatar'), updateAvatar);
router.patch('/status', updateStatus);
router.post('/contacts/:userId', addContact);
router.delete('/contacts/:userId', removeContact);
router.patch('/notifications', updateNotificationSettings);

export default router;
