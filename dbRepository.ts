import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import crypto from 'crypto';
import { buildSeedDatabase, SeedDatabase } from '../config/seedData.ts';
import {
  UserModel,
  CategoryModel,
  ProductModel,
  CartModel,
  OrderModel,
  ReviewModel,
  CouponModel,
  NewsletterModel,
  UserPlantModel,
  PlantReminderModel,
  StoreSettingModel,
} from '../models/index.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'greenroots.json');

let usingMongo = false;
let localDb: SeedDatabase | null = null;

function ensureLocalDb(): SeedDatabase {
  if (localDb) return localDb;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DATA_FILE)) {
    try {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      localDb = JSON.parse(raw);
      return localDb!;
    } catch {
      // Fallback to fresh seed if corrupted
    }
  }
  localDb = buildSeedDatabase();
  saveLocalDb();
  return localDb;
}

function saveLocalDb() {
  if (!localDb) return;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(localDb, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DATA_FILE);
}

export async function connectDatabase(): Promise<{ mode: 'mongodb' | 'local-store' }> {
  const uri = process.env.MONGODB_URI;
  if (uri) {
    try {
      await mongoose.connect(uri);
      usingMongo = true;
      await seedMongoIfEmpty();
      console.log('[DB] Connected to MongoDB via Mongoose');
      return { mode: 'mongodb' };
    } catch (err) {
      console.warn('[DB] MongoDB connection failed, falling back to persistent local store:', (err as Error).message);
    }
  }
  ensureLocalDb();
  console.log('[DB] Initialized persistent GreenRoots data store at data/greenroots.json');
  return { mode: 'local-store' };
}

async function seedMongoIfEmpty() {
  const count = await ProductModel.countDocuments();
  if (count > 0) return;
  const seed = buildSeedDatabase();
  await UserModel.insertMany(seed.users.map(({ _id, ...u }) => u));
  await CategoryModel.insertMany(seed.categories.map(({ _id, ...c }) => c));
  await ProductModel.insertMany(seed.products.map(({ _id, ...p }) => p));
  await CouponModel.insertMany(seed.coupons.map(({ _id, ...c }) => c));
  await StoreSettingModel.create(seed.settings);
}

export function genId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export const db = {
  isMongo: () => usingMongo,

  // USERS
  async findUserByEmail(email: string) {
    const clean = email.trim().toLowerCase();
    if (usingMongo) return UserModel.findOne({ email: clean }).lean();
    return ensureLocalDb().users.find((u) => u.email.toLowerCase() === clean) || null;
  },
  async findUserById(id: string) {
    if (usingMongo) return UserModel.findById(id).lean();
    return ensureLocalDb().users.find((u) => u._id === id) || null;
  },
  async createUser(data: any) {
    if (usingMongo) {
      const doc = await UserModel.create(data);
      return doc.toObject();
    }
    const store = ensureLocalDb();
    const user = { _id: genId('usr'), wishlist: [], addresses: [], createdAt: new Date().toISOString(), ...data };
    store.users.push(user);
    saveLocalDb();
    return user;
  },
  async updateUser(id: string, patch: any) {
    if (usingMongo) return UserModel.findByIdAndUpdate(id, patch, { new: true }).lean();
    const store = ensureLocalDb();
    const idx = store.users.findIndex((u) => u._id === id);
    if (idx === -1) return null;
    store.users[idx] = { ...store.users[idx], ...patch };
    saveLocalDb();
    return store.users[idx];
  },
  async listUsers() {
    if (usingMongo) return UserModel.find().select('-password').sort({ createdAt: -1 }).lean();
    return ensureLocalDb().users.map(({ password, ...rest }) => rest);
  },

  // CATEGORIES
  async listCategories(activeOnly = false) {
    if (usingMongo) {
      const filter = activeOnly ? { isActive: true } : {};
      return CategoryModel.find(filter).sort({ displayOrder: 1 }).lean();
    }
    const cats = ensureLocalDb().categories.filter((c) => (!activeOnly ? true : c.isActive));
    return [...cats].sort((a, b) => a.displayOrder - b.displayOrder);
  },
  async createCategory(data: any) {
    if (usingMongo) return (await CategoryModel.create(data)).toObject();
    const store = ensureLocalDb();
    const cat = { _id: genId('cat'), displayOrder: store.categories.length + 1, isActive: true, ...data };
    store.categories.push(cat);
    saveLocalDb();
    return cat;
  },
  async updateCategory(id: string, patch: any) {
    if (usingMongo) return CategoryModel.findByIdAndUpdate(id, patch, { new: true }).lean();
    const store = ensureLocalDb();
    const idx = store.categories.findIndex((c) => c._id === id);
    if (idx === -1) return null;
    store.categories[idx] = { ...store.categories[idx], ...patch };
    saveLocalDb();
    return store.categories[idx];
  },
  async deleteCategory(id: string) {
    if (usingMongo) return CategoryModel.findByIdAndDelete(id).lean();
    const store = ensureLocalDb();
    const idx = store.categories.findIndex((c) => c._id === id);
    if (idx === -1) return null;
    const [removed] = store.categories.splice(idx, 1);
    saveLocalDb();
    return removed;
  },

  // PRODUCTS
  async listProducts() {
    if (usingMongo) return ProductModel.find().lean();
    return ensureLocalDb().products;
  },
  async findProductBySlugOrId(slugOrId: string) {
    if (usingMongo) {
      return (
        (await ProductModel.findOne({ slug: slugOrId }).lean()) ||
        (mongoose.isValidObjectId(slugOrId) ? await ProductModel.findById(slugOrId).lean() : null)
      );
    }
    return ensureLocalDb().products.find((p) => p.slug === slugOrId || p._id === slugOrId) || null;
  },
  async createProduct(data: any) {
    if (usingMongo) return (await ProductModel.create(data)).toObject();
    const store = ensureLocalDb();
    const prod = {
      _id: genId('prd'),
      rating: 4.8,
      reviewCount: 0,
      soldCount: 0,
      createdAt: new Date().toISOString(),
      ...data,
    };
    store.products.unshift(prod);
    saveLocalDb();
    return prod;
  },
  async updateProduct(id: string, patch: any) {
    if (usingMongo) return ProductModel.findByIdAndUpdate(id, patch, { new: true }).lean();
    const store = ensureLocalDb();
    const idx = store.products.findIndex((p) => p._id === id);
    if (idx === -1) return null;
    store.products[idx] = { ...store.products[idx], ...patch };
    saveLocalDb();
    return store.products[idx];
  },
  async deleteProduct(id: string) {
    if (usingMongo) return ProductModel.findByIdAndDelete(id).lean();
    const store = ensureLocalDb();
    const idx = store.products.findIndex((p) => p._id === id);
    if (idx === -1) return null;
    const [removed] = store.products.splice(idx, 1);
    saveLocalDb();
    return removed;
  },

  // CARTS
  async getCart(userId: string) {
    if (usingMongo) return CartModel.findOne({ userId }).lean();
    return ensureLocalDb().carts.find((c) => c.userId === userId) || { userId, items: [] };
  },
  async saveCart(userId: string, items: { productId: string; quantity: number }[]) {
    if (usingMongo) {
      return CartModel.findOneAndUpdate({ userId }, { userId, items }, { upsert: true, new: true }).lean();
    }
    const store = ensureLocalDb();
    const idx = store.carts.findIndex((c) => c.userId === userId);
    const cart = { userId, items, updatedAt: new Date().toISOString() };
    if (idx === -1) store.carts.push(cart);
    else store.carts[idx] = cart;
    saveLocalDb();
    return cart;
  },

  // ORDERS
  async listOrders(userId?: string) {
    if (usingMongo) {
      const filter = userId ? { userId } : {};
      return OrderModel.find(filter).sort({ createdAt: -1 }).lean();
    }
    const orders = ensureLocalDb().orders;
    const filtered = userId ? orders.filter((o) => o.userId === userId) : orders;
    return [...filtered].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },
  async findOrderByIdOrNumber(idOrNum: string) {
    if (usingMongo) {
      return (
        (await OrderModel.findOne({ orderNumber: idOrNum }).lean()) ||
        (mongoose.isValidObjectId(idOrNum) ? await OrderModel.findById(idOrNum).lean() : null)
      );
    }
    return ensureLocalDb().orders.find((o) => o._id === idOrNum || o.orderNumber === idOrNum) || null;
  },
  async createOrder(data: any) {
    if (usingMongo) return (await OrderModel.create(data)).toObject();
    const store = ensureLocalDb();
    const order = { _id: genId('ord'), createdAt: new Date().toISOString(), ...data };
    store.orders.unshift(order);
    saveLocalDb();
    return order;
  },
  async updateOrder(id: string, patch: any) {
    if (usingMongo) return OrderModel.findByIdAndUpdate(id, patch, { new: true }).lean();
    const store = ensureLocalDb();
    const idx = store.orders.findIndex((o) => o._id === id);
    if (idx === -1) return null;
    store.orders[idx] = { ...store.orders[idx], ...patch };
    saveLocalDb();
    return store.orders[idx];
  },

  // REVIEWS
  async listReviews(productId?: string, onlyApproved = true) {
    if (usingMongo) {
      const filter: any = {};
      if (productId) filter.productId = productId;
      if (onlyApproved) filter.isApproved = true;
      return ReviewModel.find(filter).sort({ createdAt: -1 }).lean();
    }
    const revs = ensureLocalDb().reviews.filter((r) => {
      if (productId && r.productId !== productId) return false;
      if (onlyApproved && !r.isApproved) return false;
      return true;
    });
    return [...revs].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },
  async createReview(data: any) {
    if (usingMongo) return (await ReviewModel.create(data)).toObject();
    const store = ensureLocalDb();
    const rev = { _id: genId('rev'), isApproved: true, createdAt: new Date().toISOString(), ...data };
    store.reviews.unshift(rev);
    saveLocalDb();
    return rev;
  },
  async updateReview(id: string, patch: any) {
    if (usingMongo) return ReviewModel.findByIdAndUpdate(id, patch, { new: true }).lean();
    const store = ensureLocalDb();
    const idx = store.reviews.findIndex((r) => r._id === id);
    if (idx === -1) return null;
    store.reviews[idx] = { ...store.reviews[idx], ...patch };
    saveLocalDb();
    return store.reviews[idx];
  },
  async deleteReview(id: string) {
    if (usingMongo) return ReviewModel.findByIdAndDelete(id).lean();
    const store = ensureLocalDb();
    const idx = store.reviews.findIndex((r) => r._id === id);
    if (idx === -1) return null;
    const [removed] = store.reviews.splice(idx, 1);
    saveLocalDb();
    return removed;
  },

  // COUPONS
  async listCoupons() {
    if (usingMongo) return CouponModel.find().sort({ createdAt: -1 }).lean();
    return ensureLocalDb().coupons;
  },
  async findCouponByCode(code: string) {
    const clean = code.trim().toUpperCase();
    if (usingMongo) return CouponModel.findOne({ code: clean }).lean();
    return ensureLocalDb().coupons.find((c) => c.code.toUpperCase() === clean) || null;
  },
  async createCoupon(data: any) {
    if (usingMongo) return (await CouponModel.create(data)).toObject();
    const store = ensureLocalDb();
    const cpn = { _id: genId('cpn'), usageCount: 0, isActive: true, ...data };
    store.coupons.unshift(cpn);
    saveLocalDb();
    return cpn;
  },
  async updateCoupon(id: string, patch: any) {
    if (usingMongo) return CouponModel.findByIdAndUpdate(id, patch, { new: true }).lean();
    const store = ensureLocalDb();
    const idx = store.coupons.findIndex((c) => c._id === id);
    if (idx === -1) return null;
    store.coupons[idx] = { ...store.coupons[idx], ...patch };
    saveLocalDb();
    return store.coupons[idx];
  },
  async deleteCoupon(id: string) {
    if (usingMongo) return CouponModel.findByIdAndDelete(id).lean();
    const store = ensureLocalDb();
    const idx = store.coupons.findIndex((c) => c._id === id);
    if (idx === -1) return null;
    const [removed] = store.coupons.splice(idx, 1);
    saveLocalDb();
    return removed;
  },

  // NEWSLETTER
  async subscribeNewsletter(email: string) {
    const clean = email.trim().toLowerCase();
    if (usingMongo) {
      const existing = await NewsletterModel.findOne({ email: clean }).lean();
      if (existing) return { existing: true, doc: existing };
      const doc = await NewsletterModel.create({ email: clean });
      return { existing: false, doc: doc.toObject() };
    }
    const store = ensureLocalDb();
    const existing = store.newsletters.find((n) => n.email === clean);
    if (existing) return { existing: true, doc: existing };
    const doc = { _id: genId('nl'), email: clean, subscribedAt: new Date().toISOString() };
    store.newsletters.push(doc);
    saveLocalDb();
    return { existing: false, doc };
  },

  // USER PLANTS & REMINDERS
  async listUserPlants(userId: string) {
    if (usingMongo) return UserPlantModel.find({ userId }).sort({ createdAt: -1 }).lean();
    return ensureLocalDb().userPlants.filter((p) => p.userId === userId);
  },
  async createUserPlant(data: any) {
    if (usingMongo) return (await UserPlantModel.create(data)).toObject();
    const store = ensureLocalDb();
    const item = { _id: genId('up'), createdAt: new Date().toISOString(), ...data };
    store.userPlants.unshift(item);
    saveLocalDb();
    return item;
  },
  async deleteUserPlant(id: string, userId: string) {
    if (usingMongo) {
      await PlantReminderModel.deleteMany({ userPlantId: id, userId });
      return UserPlantModel.findOneAndDelete({ _id: id, userId }).lean();
    }
    const store = ensureLocalDb();
    const idx = store.userPlants.findIndex((p) => p._id === id && p.userId === userId);
    if (idx === -1) return null;
    const [removed] = store.userPlants.splice(idx, 1);
    store.plantReminders = store.plantReminders.filter((r) => !(r.userPlantId === id && r.userId === userId));
    saveLocalDb();
    return removed;
  },
  async listPlantReminders(userId: string) {
    if (usingMongo) return PlantReminderModel.find({ userId }).sort({ dueDate: 1 }).lean();
    return ensureLocalDb()
      .plantReminders.filter((r) => r.userId === userId)
      .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
  },
  async createPlantReminder(data: any) {
    if (usingMongo) return (await PlantReminderModel.create(data)).toObject();
    const store = ensureLocalDb();
    const rem = { _id: genId('rem'), completed: false, createdAt: new Date().toISOString(), ...data };
    store.plantReminders.push(rem);
    saveLocalDb();
    return rem;
  },
  async updatePlantReminder(id: string, userId: string, patch: any) {
    if (usingMongo) return PlantReminderModel.findOneAndUpdate({ _id: id, userId }, patch, { new: true }).lean();
    const store = ensureLocalDb();
    const idx = store.plantReminders.findIndex((r) => r._id === id && r.userId === userId);
    if (idx === -1) return null;
    store.plantReminders[idx] = { ...store.plantReminders[idx], ...patch };
    saveLocalDb();
    return store.plantReminders[idx];
  },
  async deletePlantReminder(id: string, userId: string) {
    if (usingMongo) return PlantReminderModel.findOneAndDelete({ _id: id, userId }).lean();
    const store = ensureLocalDb();
    const idx = store.plantReminders.findIndex((r) => r._id === id && r.userId === userId);
    if (idx === -1) return null;
    const [removed] = store.plantReminders.splice(idx, 1);
    saveLocalDb();
    return removed;
  },

  // SETTINGS
  async getSettings() {
    if (usingMongo) {
      let s = await StoreSettingModel.findOne().lean();
      if (!s) s = (await StoreSettingModel.create({})).toObject();
      return s;
    }
    return ensureLocalDb().settings;
  },
  async updateSettings(patch: any) {
    if (usingMongo) {
      return StoreSettingModel.findOneAndUpdate({}, patch, { upsert: true, new: true }).lean();
    }
    const store = ensureLocalDb();
    store.settings = { ...store.settings, ...patch };
    saveLocalDb();
    return store.settings;
  },
};
