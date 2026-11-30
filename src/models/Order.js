const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
    product_id: { type: String, default: '' },
    product_name: { type: String, required: true },
    product_sku: { type: String, default: '' },
    product_image_url: { type: String, default: '' },
    unit_price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    line_total: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    note: { type: String, default: '' },
    changed_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    changed_by_name: { type: String, default: 'System' },
    created_at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    order_number: { type: String, required: true, unique: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    customer_name: { type: String, default: '' },
    customer_email: { type: String, default: '' },
    items: { type: [orderItemSchema], required: true },
    subtotal: { type: Number, required: true, min: 0 },
    discount_amount: { type: Number, default: 0 },
    shipping_fee: { type: Number, default: 0 },
    tax_amount: { type: Number, default: 0 },
    total_amount: { type: Number, required: true, min: 0 },
    coupon_code: { type: String, default: null },
    status: {
      type: String,
      enum: ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'],
      default: 'Pending',
      index: true,
    },
    payment_method: { type: String, default: 'UPI' },
    payment_status: { type: String, enum: ['Pending', 'Paid', 'Refunded'], default: 'Pending' },
    shipping_address: { type: String, default: '' },
    notes: { type: String, default: '' },
    status_history: { type: [statusHistorySchema], default: [] },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret) => {
        ret.id = String(ret._id);
        ret.customer_id = String(ret.customer);
        delete ret.__v;
        return ret;
      },
    },
  }
);

module.exports = mongoose.model('Order', orderSchema);
