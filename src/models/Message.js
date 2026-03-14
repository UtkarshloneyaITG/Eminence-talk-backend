import mongoose from 'mongoose';

const reactionSchema = new mongoose.Schema(
  {
    emoji: { type: String, required: true },
    users: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  },
  { _id: false }
);

const attachmentSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String },
    type: {
      type: String,
      enum: ['image', 'video', 'audio', 'file', 'canvas'],
      required: true,
    },
    name: { type: String },
    size: { type: Number },
    mimeType: { type: String },
    duration: { type: Number }, // for audio/video in seconds
    thumbnail: { type: String }, // for video
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    chat: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Chat',
      required: true,
      index: true,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    content: {
      type: String,
      trim: true,
      maxlength: [4000, 'Message cannot exceed 4000 characters'],
    },
    type: {
      type: String,
      enum: ['text', 'image', 'video', 'audio', 'file', 'canvas', 'system'],
      default: 'text',
    },
    attachments: [attachmentSchema],
    // Reply system
    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
    },
    // Edit history
    isEdited: { type: Boolean, default: false },
    editHistory: [
      {
        content: String,
        editedAt: { type: Date, default: Date.now },
      },
    ],
    // Soft delete
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date },
    // Reactions
    reactions: [reactionSchema],
    // Read receipts
    readBy: [
      {
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        readAt: { type: Date, default: Date.now },
      },
    ],
    // Pinned
    isPinned: { type: Boolean, default: false },
    pinnedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    pinnedAt: { type: Date },
    // Canvas drawing reference
    canvasData: { type: mongoose.Schema.Types.ObjectId, ref: 'Canvas' },
  },
  { timestamps: true }
);

// Index for fast chat queries
messageSchema.index({ chat: 1, createdAt: -1 });
messageSchema.index({ content: 'text' });

// Virtual: don't expose deleted content
messageSchema.set('toJSON', {
  virtuals: true,
  transform(_, obj) {
    if (obj.isDeleted) {
      obj.content = 'This message was deleted.';
      obj.attachments = [];
    }
    return obj;
  },
});

export default mongoose.model('Message', messageSchema);
