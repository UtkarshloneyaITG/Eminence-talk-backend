import { Router } from 'express';
import {
  getChats, getOrCreateDirectChat, createGroupChat,
  getPinnedMessages, updateChatSettings, deleteChat
} from '../controllers/chatController.js';
import { protect } from '../middleware/auth.js';

const router = Router();

router.use(protect);

router.get('/', getChats);
router.get('/direct/:userId', getOrCreateDirectChat);
router.post('/group', createGroupChat);
router.get('/:chatId/pinned', getPinnedMessages);
router.patch('/:chatId/settings', updateChatSettings);
router.delete('/:chatId', deleteChat);

export default router;
