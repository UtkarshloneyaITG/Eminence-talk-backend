import mongoose from 'mongoose';

const strokeSchema = new mongoose.Schema(
  {
    tool: {
      type: String,
      enum: ['pen', 'brush', 'eraser', 'line', 'rect', 'circle', 'fill'],
      default: 'pen',
    },
    color: { type: String, default: '#ffffff' },
    size: { type: Number, default: 4 },
    opacity: { type: Number, default: 1, min: 0, max: 1 },
    points: [{ x: Number, y: Number }],
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const canvasSchema = new mongoose.Schema(
  {
    chat: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Chat',
      required: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    title: { type: String, default: 'Untitled Canvas', maxlength: 100 },
    // Collaborative state
    strokes: [strokeSchema],
    // Snapshot URLs (saved exports)
    snapshots: [
      {
        url: { type: String },
        publicId: { type: String },
        createdAt: { type: Date, default: Date.now },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    // Canvas dimensions
    width: { type: Number, default: 1280 },
    height: { type: Number, default: 720 },
    background: { type: String, default: '#1a1a2e' },
    // Active collaborators (runtime — not persisted long-term)
    activeUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

canvasSchema.index({ chat: 1, createdAt: -1 });

export default mongoose.model('Canvas', canvasSchema);
