import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    type: {
      type: String,
      enum: [
        'new_message',
        'group_invite',
        'mention',
        'reaction',
        'contact_request',
        'contact_accepted',
        'system',
      ],
      required: true,
    },
    title: { type: String, required: true, maxlength: 100 },
    body: { type: String, maxlength: 300 },
    // Reference data
    meta: {
      chatId: { type: mongoose.Schema.Types.ObjectId, ref: 'Chat' },
      messageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Message' },
      groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Group' },
    },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date },
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });

// Auto-delete notifications older than 30 days
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export default mongoose.model('Notification', notificationSchema);
