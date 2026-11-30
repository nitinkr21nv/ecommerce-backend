const mongoose = require('mongoose');

const inventoryLogSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    product_name: { type: String, required: true },
    change_amount: { type: Number, required: true },
    stock_before: { type: Number, required: true },
    stock_after: { type: Number, required: true },
    reason: { type: String, required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actor_name: { type: String, default: 'System' },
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

module.exports = mongoose.model('InventoryLog', inventoryLogSchema);
