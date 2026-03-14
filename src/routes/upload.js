import { Router } from 'express';
import { protect } from '../middleware/auth.js';
import { messageFileUpload, canvasUpload } from '../config/cloudinary.js';
import { AppError } from '../middleware/errorHandler.js';

const router = Router();
router.use(protect);

// Upload message attachment (image, video, audio, file)
router.post('/message', messageFileUpload.single('file'), (req, res, next) => {
  try {
    if (!req.file) throw new AppError('No file uploaded', 400);
    const mimeType = req.file.mimetype;
    let type = 'file';
    if (mimeType.startsWith('image/')) type = 'image';
    else if (mimeType.startsWith('video/')) type = 'video';
    else if (mimeType.startsWith('audio/')) type = 'audio';

    res.json({
      url: req.file.path,
      publicId: req.file.filename,
      type,
      name: req.file.originalname,
      size: req.file.size,
      mimeType,
    });
  } catch (err) {
    next(err);
  }
});

// Upload canvas snapshot
router.post('/canvas', canvasUpload.single('canvas'), (req, res, next) => {
  try {
    if (!req.file) throw new AppError('No file uploaded', 400);
    res.json({ url: req.file.path, publicId: req.file.filename, type: 'canvas' });
  } catch (err) {
    next(err);
  }
});

export default router;
