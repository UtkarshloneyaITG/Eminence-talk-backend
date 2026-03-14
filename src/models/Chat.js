import mongoose from 'mongoose';

const chatSchema = new mongoose.Schema(
  {
    // 'direct' = 1-to-1, 'group' = group chat
    type: {
      type: String,
      enum: ['direct', 'group'],
      required: true,
    },
    participants: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
      },
    ],
    // Group-specific fields (populated from Group model)
    group: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Group',
      default: null,
    },
    lastMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
    },
    lastActivity: { type: Date, default: Date.now },
    // Per-user mute/archive settings
    settings: [
      {
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        isMuted: { type: Boolean, default: false },
        isArchived: { type: Boolean, default: false },
        mutedUntil: { type: Date },
        unreadCount: { type: Number, default: 0 },
      },
    ],
    pinnedMessages: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Message' }],
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

chatSchema.index({ participants: 1, lastActivity: -1 });

export default mongoose.model('Chat', chatSchema);
