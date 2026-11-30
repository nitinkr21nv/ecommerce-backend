const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    sku: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    price: { type: Number, required: true, min: 0 },
    mrp: { type: Number, min: 0 },
    category: { type: String, required: true, trim: true, index: true },
    brand: { type: String, default: 'Copper', trim: true },
    stock: { type: Number, required: true, min: 0, default: 0 },
    low_stock_threshold: { type: Number, default: 10, min: 0 },
    image_url: { type: String, default: '', trim: true },
    highlights: { type: [String], default: [] },
    rating_avg: { type: Number, default: 0 },
    review_count: { type: Number, default: 0 },
    is_active: { type: Boolean, default: true },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret) => {
        ret.id = String(ret._id);
        delete ret.__v;
        return ret;
      },
    },
  }
);

productSchema.index({ name: 'text', description: 'text', category: 'text', sku: 'text' });

module.exports = mongoose.model('Product', productSchema);
