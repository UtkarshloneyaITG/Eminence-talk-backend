import { Router } from 'express';
import {
  getMessages, sendMessage, editMessage, deleteMessage,
  addReaction, pinMessage, searchMessages
} from '../controllers/messageController.js';
import { protect } from '../middleware/auth.js';

const router = Router();

router.use(protect);

router.get('/:chatId', getMessages);
router.get('/:chatId/search', searchMessages);
router.post('/:chatId', sendMessage);
router.patch('/:messageId', editMessage);
router.delete('/:messageId', deleteMessage);
router.post('/:messageId/react', addReaction);
router.patch('/:messageId/pin', pinMessage);

export default router;
