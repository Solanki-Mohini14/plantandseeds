import mongoose, { Schema, Document } from 'mongoose';

export interface IAddress {
  _id?: string;
  label: string;
  fullName: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  isDefault?: boolean;
}

export interface IUser extends Document {
  name: string;
  email: string;
  password: string;
  phone?: string;
  role: 'customer' | 'admin';
  avatar?: string;
  wishlist: string[];
  addresses: IAddress[];
  resetPasswordToken?: string;
  resetPasswordExpires?: Date;
  createdAt: Date;
}

const AddressSchema = new Schema<IAddress>({
  label: { type: String, default: 'Home' },
  fullName: { type: String, required: true },
  phone: { type: String, required: true },
  email: { type: String, required: true },
  address: { type: String, required: true },
  city: { type: String, required: true },
  state: { type: String, required: true },
  pincode: { type: String, required: true },
  isDefault: { type: Boolean, default: false },
});

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    phone: { type: String, default: '' },
    role: { type: String, enum: ['customer', 'admin'], default: 'customer' },
    avatar: { type: String, default: '' },
    wishlist: [{ type: Schema.Types.ObjectId, ref: 'Product' }],
    addresses: [AddressSchema],
    resetPasswordToken: String,
    resetPasswordExpires: Date,
  },
  { timestamps: true }
);

export interface ICategory extends Document {
  name: string;
  slug: string;
  description: string;
  image: string;
  displayOrder: number;
  isActive: boolean;
}

const CategorySchema = new Schema<ICategory>(
  {
    name: { type: String, required: true, unique: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String, default: '' },
    image: { type: String, required: true },
    displayOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export interface IProduct extends Document {
  name: string;
  slug: string;
  sku: string;
  categorySlug: string;
  categoryName: string;
  productType: 'plant' | 'seed' | 'supply';
  price: number;
  originalPrice: number;
  discountPercent: number;
  stock: number;
  description: string;
  careInstructions: string;
  images: string[];
  rating: number;
  reviewCount: number;
  soldCount: number;
  isBestSeller: boolean;
  isNewArrival: boolean;
  isTrending: boolean;
  isSeasonal: boolean;
  plantSpecs?: {
    wateringFrequency: string;
    sunlight: string;
    soilType: string;
    plantHeight: string;
    difficulty: 'Easy' | 'Moderate' | 'Expert';
    petFriendly?: boolean;
  };
  seedSpecs?: {
    germinationPeriod: string;
    sowingSeason: string;
    seedQuantity: string;
    growingInstructions: string;
    harvestPeriod: string;
  };
  supplySpecs?: {
    material: string;
    dimensions: string;
    weight: string;
    usage: string;
  };
}

const ProductSchema = new Schema<IProduct>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    sku: { type: String, required: true, unique: true },
    categorySlug: { type: String, required: true, index: true },
    categoryName: { type: String, required: true },
    productType: { type: String, enum: ['plant', 'seed', 'supply'], default: 'plant' },
    price: { type: Number, required: true, min: 0 },
    originalPrice: { type: Number, required: true, min: 0 },
    discountPercent: { type: Number, default: 0 },
    stock: { type: Number, required: true, default: 0 },
    description: { type: String, required: true },
    careInstructions: { type: String, default: '' },
    images: [{ type: String }],
    rating: { type: Number, default: 4.7 },
    reviewCount: { type: Number, default: 0 },
    soldCount: { type: Number, default: 0 },
    isBestSeller: { type: Boolean, default: false },
    isNewArrival: { type: Boolean, default: false },
    isTrending: { type: Boolean, default: false },
    isSeasonal: { type: Boolean, default: false },
    plantSpecs: {
      wateringFrequency: String,
      sunlight: String,
      soilType: String,
      plantHeight: String,
      difficulty: String,
      petFriendly: Boolean,
    },
    seedSpecs: {
      germinationPeriod: String,
      sowingSeason: String,
      seedQuantity: String,
      growingInstructions: String,
      harvestPeriod: String,
    },
    supplySpecs: {
      material: String,
      dimensions: String,
      weight: String,
      usage: String,
    },
  },
  { timestamps: true }
);

const CartSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: [
      {
        productId: { type: String, required: true },
        quantity: { type: Number, required: true, min: 1 },
      },
    ],
  },
  { timestamps: true }
);

const OrderSchema = new Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User' },
    shippingAddress: {
      fullName: String,
      phone: String,
      email: String,
      address: String,
      city: String,
      state: String,
      pincode: String,
    },
    items: [
      {
        productId: String,
        name: String,
        slug: String,
        image: String,
        categoryName: String,
        price: Number,
        quantity: Number,
      },
    ],
    subtotal: { type: Number, required: true },
    discount: { type: Number, default: 0 },
    shippingFee: { type: Number, default: 0 },
    total: { type: Number, required: true },
    couponCode: { type: String, default: '' },
    paymentMethod: { type: String, enum: ['razorpay', 'upi', 'cod'], required: true },
    paymentStatus: { type: String, enum: ['Pending', 'Paid', 'Failed', 'Refunded'], default: 'Pending' },
    razorpayOrderId: String,
    razorpayPaymentId: String,
    orderStatus: {
      type: String,
      enum: ['Pending', 'Confirmed', 'Packed', 'Shipped', 'Delivered', 'Cancelled'],
      default: 'Confirmed',
    },
    trackingHistory: [
      {
        status: String,
        note: String,
        timestamp: Date,
      },
    ],
  },
  { timestamps: true }
);

const ReviewSchema = new Schema(
  {
    productId: { type: String, required: true, index: true },
    productName: { type: String, default: '' },
    userId: { type: String, required: true },
    userName: { type: String, required: true },
    userLocation: { type: String, default: '' },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, required: true },
    comment: { type: String, required: true },
    isApproved: { type: Boolean, default: true },
    verifiedPurchase: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const CouponSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    description: { type: String, required: true },
    discountType: { type: String, enum: ['percentage', 'fixed'], required: true },
    discountValue: { type: Number, required: true, min: 1 },
    minOrderAmount: { type: Number, default: 0 },
    maxDiscountAmount: { type: Number, default: 0 },
    applicableCategory: { type: String, default: 'all' },
    expiresAt: { type: Date, required: true },
    isActive: { type: Boolean, default: true },
    usageCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const NewsletterSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    subscribedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

const UserPlantSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    productId: { type: String, default: '' },
    nickname: { type: String, required: true },
    species: { type: String, required: true },
    image: { type: String, default: '' },
    location: { type: String, default: 'Living Room' },
    wateringIntervalDays: { type: Number, default: 7 },
    fertilizingIntervalDays: { type: Number, default: 30 },
    sunlight: { type: String, default: 'Bright Indirect Light' },
    notes: { type: String, default: '' },
    lastWateredAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

const PlantReminderSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    userPlantId: { type: String, required: true },
    plantName: { type: String, required: true },
    taskType: { type: String, enum: ['Watering', 'Fertilizing', 'Pruning', 'Misting', 'Repotting'], required: true },
    frequencyDays: { type: Number, default: 7 },
    dueDate: { type: Date, required: true },
    completed: { type: Boolean, default: false },
    completedAt: Date,
  },
  { timestamps: true }
);

const StoreSettingSchema = new Schema(
  {
    storeName: { type: String, default: 'GreenRoots' },
    supportEmail: { type: String, default: 'support@greenroots.com' },
    supportPhone: { type: String, default: '+91 98765 43210' },
    address: { type: String, default: '42 Botanical Avenue, Ahmedabad, Gujarat 380015' },
    freeShippingThreshold: { type: Number, default: 999 },
    shippingFee: { type: Number, default: 99 },
    codEnabled: { type: Boolean, default: true },
    taxRatePercent: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const UserModel = mongoose.models.User || mongoose.model<IUser>('User', UserSchema);
export const CategoryModel = mongoose.models.Category || mongoose.model<ICategory>('Category', CategorySchema);
export const ProductModel = mongoose.models.Product || mongoose.model<IProduct>('Product', ProductSchema);
export const CartModel = mongoose.models.Cart || mongoose.model('Cart', CartSchema);
export const OrderModel = mongoose.models.Order || mongoose.model('Order', OrderSchema);
export const ReviewModel = mongoose.models.Review || mongoose.model('Review', ReviewSchema);
export const CouponModel = mongoose.models.Coupon || mongoose.model('Coupon', CouponSchema);
export const NewsletterModel = mongoose.models.Newsletter || mongoose.model('Newsletter', NewsletterSchema);
export const UserPlantModel = mongoose.models.UserPlant || mongoose.model('UserPlant', UserPlantSchema);
export const PlantReminderModel = mongoose.models.PlantReminder || mongoose.model('PlantReminder', PlantReminderSchema);
export const StoreSettingModel = mongoose.models.StoreSetting || mongoose.model('StoreSetting', StoreSettingSchema);
