import { Router } from 'express';
import {
  searchUsers, getUserById, updateProfile, updateAvatar,
  updateStatus, getContacts, addContact, removeContact, updateNotificationSettings,
  getFriendRequests, sendFriendRequest, acceptFriendRequest, declineFriendRequest,
} from '../controllers/userController.js';
import { protect } from '../middleware/auth.js';
import { avatarUpload } from '../config/cloudinary.js';

const router = Router();

router.use(protect);

// Specific paths must come before /:id to avoid being swallowed by the wildcard
router.get('/search', searchUsers);
router.get('/contacts', getContacts);
router.get('/friend-requests', getFriendRequests);
router.post('/friend-requests/:userId', sendFriendRequest);
router.post('/friend-requests/:userId/accept', acceptFriendRequest);
router.post('/friend-requests/:userId/decline', declineFriendRequest);
router.patch('/profile', updateProfile);
router.patch('/avatar', avatarUpload.single('avatar'), updateAvatar);
router.patch('/status', updateStatus);
router.patch('/notifications', updateNotificationSettings);
router.post('/contacts/:userId', addContact);
router.delete('/contacts/:userId', removeContact);

// Wildcard last — so it never intercepts named paths above
router.get('/:id', getUserById);

export default router;
