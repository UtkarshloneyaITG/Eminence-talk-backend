import { v2 as cloudinary } from 'cloudinary';
import { CloudinaryStorage } from 'multer-storage-cloudinary';
import multer from 'multer';

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const createStorage = (folder, resourceType = 'auto') =>
  new CloudinaryStorage({
    cloudinary,
    params: {
      folder: `eminence-talk/${folder}`,
      resource_type: resourceType,
      allowed_formats: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'mp4', 'webm', 'mp3', 'ogg', 'pdf'],
      transformation: folder === 'avatars' ? [{ width: 400, height: 400, crop: 'fill' }] : [],
    },
  });

export const avatarUpload = multer({
  storage: createStorage('avatars', 'image'),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_, file, cb) => {
    if (!file.mimetype.startsWith('image/')) return cb(new Error('Only images allowed'));
    cb(null, true);
  },
});

export const messageFileUpload = multer({
  storage: createStorage('messages'),
  limits: { fileSize: Number(process.env.MAX_FILE_SIZE) || 52428800 },
});

export const canvasUpload = multer({
  storage: createStorage('canvas', 'image'),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
});

export { cloudinary };
