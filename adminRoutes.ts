import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { db } from '../utils/dbRepository.ts';
import { adminOnly, protect } from '../middleware/auth.ts';

const router = Router();

const uploadDir = path.resolve(process.cwd(), 'public', 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    const base = path
      .basename(file.originalname, ext)
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 32);
    cb(null, `${base}_${Date.now()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\/(jpeg|jpg|png|webp)$/.test(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG, PNG, and WebP images are permitted.'));
    }
  },
});

// Protect every admin route
router.use(protect, adminOnly);

router.post('/upload', upload.single('image'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, message: 'No image file provided.' });
  }
  res.status(201).json({
    success: true,
    url: `/uploads/${req.file.filename}`,
  });
});

router.get('/analytics', async (_req, res) => {
  try {
    const [orders, products, users, categories, reviews] = await Promise.all([
      db.listOrders(),
      db.listProducts(),
      db.listUsers(),
      db.listCategories(),
      db.listReviews(undefined, false),
    ]);

    const nonCancelledOrders = orders.filter((o: any) => o.orderStatus !== 'Cancelled');
    const totalRevenue = nonCancelledOrders.reduce((sum: number, o: any) => sum + Number(o.total || 0), 0);
    const totalOrders = orders.length;
    const totalCustomers = users.filter((u: any) => u.role === 'customer').length;
    const totalProducts = products.length;

    // Monthly Revenue aggregation from real DB orders
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthlyMap = new Map<string, { month: string; revenue: number; orders: number; sortKey: number }>();

    for (const o of nonCancelledOrders) {
      const d = new Date(o.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
      const existing = monthlyMap.get(key) || {
        month: label,
        revenue: 0,
        orders: 0,
        sortKey: d.getFullYear() * 100 + d.getMonth(),
      };
      existing.revenue += Number(o.total || 0);
      existing.orders += 1;
      monthlyMap.set(key, existing);
    }

    const monthlyRevenue = Array.from(monthlyMap.values())
      .sort((a, b) => a.sortKey - b.sortKey)
      .map(({ month, revenue, orders }) => ({ month, revenue, orders }));

    // Order Status Distribution
    const statusCounts: Record<string, number> = {};
    for (const o of orders) {
      const st = o.orderStatus || 'Confirmed';
      statusCounts[st] = (statusCounts[st] || 0) + 1;
    }
    const orderStatusDistribution = Object.entries(statusCounts).map(([name, value]) => ({ name, value }));

    // Category Sales aggregation from real DB order line items
    const catSalesMap: Record<string, number> = {};
    for (const o of nonCancelledOrders) {
      for (const item of o.items || []) {
        const cat = item.categoryName || 'Other';
        catSalesMap[cat] = (catSalesMap[cat] || 0) + Number(item.price || 0) * Number(item.quantity || 1);
      }
    }
    const categorySales = Object.entries(catSalesMap)
      .map(([name, sales]) => ({ name, sales }))
      .sort((a, b) => b.sales - a.sales);

    // Best Selling Products
    const bestSellers = [...products]
      .sort((a: any, b: any) => (b.soldCount || 0) - (a.soldCount || 0))
      .slice(0, 6)
      .map((p: any) => ({
        _id: p._id,
        name: p.name,
        categoryName: p.categoryName,
        price: p.price,
        stock: p.stock,
        soldCount: p.soldCount || 0,
        revenue: (p.soldCount || 0) * p.price,
      }));

    res.json({
      success: true,
      summary: {
        totalRevenue,
        totalOrders,
        totalCustomers,
        totalProducts,
        totalCategories: categories.length,
        totalReviews: reviews.length,
      },
      monthlyRevenue,
      orderStatusDistribution,
      categorySales,
      bestSellers,
      recentOrders: orders.slice(0, 8),
    });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

// PRODUCTS CRUD
router.post('/products', async (req, res) => {
  try {
    const body = req.body;
    if (!body.name || !body.price || !body.categorySlug) {
      return res.status(400).json({ success: false, message: 'Product name, price, and category are required.' });
    }
    const categories = await db.listCategories();
    const cat = categories.find((c: any) => c.slug === body.categorySlug);
    const slug =
      body.slug ||
      String(body.name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') +
        '-' +
        Math.floor(100 + Math.random() * 900);

    const price = Number(body.price);
    const originalPrice = Number(body.originalPrice || price);
    const discountPercent =
      originalPrice > price ? Math.round(((originalPrice - price) / originalPrice) * 100) : 0;

    const product = await db.createProduct({
      ...body,
      slug,
      sku: body.sku || `GR-${Date.now().toString().slice(-5)}`,
      categoryName: cat?.name || body.categoryName || 'Indoor Plants',
      price,
      originalPrice,
      discountPercent,
      stock: Number(body.stock ?? 10),
      images: Array.isArray(body.images) && body.images.length > 0 ? body.images : [cat?.image || ''],
    });
    res.status(201).json({ success: true, product });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.put('/products/:id', async (req, res) => {
  try {
    const body = { ...req.body };
    if (body.price !== undefined && body.originalPrice !== undefined) {
      const p = Number(body.price);
      const op = Number(body.originalPrice);
      body.discountPercent = op > p ? Math.round(((op - p) / op) * 100) : 0;
    }
    if (body.categorySlug) {
      const categories = await db.listCategories();
      const cat = categories.find((c: any) => c.slug === body.categorySlug);
      if (cat) body.categoryName = cat.name;
    }
    const updated = await db.updateProduct(req.params.id, body);
    if (!updated) return res.status(404).json({ success: false, message: 'Product not found.' });
    res.json({ success: true, product: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.delete('/products/:id', async (req, res) => {
  try {
    await db.deleteProduct(req.params.id);
    res.json({ success: true, message: 'Product deleted.' });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

// CATEGORIES CRUD
router.get('/categories', async (_req, res) => {
  const categories = await db.listCategories(false);
  res.json({ success: true, categories });
});

router.post('/categories', async (req, res) => {
  try {
    const { name, description, image } = req.body;
    if (!name || !image) {
      return res.status(400).json({ success: false, message: 'Category name and image are required.' });
    }
    const slug = String(name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const cat = await db.createCategory({ name, slug, description: description || '', image });
    res.status(201).json({ success: true, category: cat });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.put('/categories/:id', async (req, res) => {
  const updated = await db.updateCategory(req.params.id, req.body);
  res.json({ success: true, category: updated });
});

router.delete('/categories/:id', async (req, res) => {
  await db.deleteCategory(req.params.id);
  res.json({ success: true, message: 'Category deleted.' });
});

// ORDERS MANAGEMENT
router.get('/orders', async (_req, res) => {
  const orders = await db.listOrders();
  res.json({ success: true, orders });
});

router.put('/orders/:id/status', async (req, res) => {
  try {
    const { orderStatus, paymentStatus, note } = req.body;
    const order = await db.findOrderByIdOrNumber(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });

    const history = [...(order.trackingHistory || [])];
    if (orderStatus && orderStatus !== order.orderStatus) {
      history.push({
        status: orderStatus,
        note: note || `Order status updated to ${orderStatus}.`,
        timestamp: new Date().toISOString(),
      });
    }

    const updated = await db.updateOrder(String(order._id), {
      ...(orderStatus ? { orderStatus } : {}),
      ...(paymentStatus ? { paymentStatus } : {}),
      trackingHistory: history,
    });
    res.json({ success: true, order: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

// CUSTOMERS
router.get('/customers', async (_req, res) => {
  const [users, orders] = await Promise.all([db.listUsers(), db.listOrders()]);
  const customers = users
    .filter((u: any) => u.role === 'customer')
    .map((u: any) => {
      const userOrders = orders.filter((o: any) => String(o.userId) === String(u._id));
      const totalSpent = userOrders.reduce((s: number, o: any) => s + Number(o.total || 0), 0);
      return {
        ...u,
        orderCount: userOrders.length,
        totalSpent,
      };
    });
  res.json({ success: true, customers });
});

// REVIEWS MODERATION
router.get('/reviews', async (_req, res) => {
  const reviews = await db.listReviews(undefined, false);
  res.json({ success: true, reviews });
});

router.put('/reviews/:id/approve', async (req, res) => {
  const updated = await db.updateReview(req.params.id, { isApproved: Boolean(req.body.isApproved) });
  res.json({ success: true, review: updated });
});

router.delete('/reviews/:id', async (req, res) => {
  await db.deleteReview(req.params.id);
  res.json({ success: true, message: 'Review deleted.' });
});

// COUPONS
router.get('/coupons', async (_req, res) => {
  const coupons = await db.listCoupons();
  res.json({ success: true, coupons });
});

router.post('/coupons', async (req, res) => {
  try {
    const { code, description, discountType, discountValue, minOrderAmount, maxDiscountAmount, expiresAt } = req.body;
    if (!code || !discountValue) {
      return res.status(400).json({ success: false, message: 'Coupon code and discount value are required.' });
    }
    const coupon = await db.createCoupon({
      code: String(code).trim().toUpperCase(),
      description: description || `${discountValue} discount`,
      discountType: discountType || 'percentage',
      discountValue: Number(discountValue),
      minOrderAmount: Number(minOrderAmount || 0),
      maxDiscountAmount: Number(maxDiscountAmount || 0),
      expiresAt: expiresAt || new Date(Date.now() + 90 * 86400000).toISOString(),
      isActive: true,
    });
    res.status(201).json({ success: true, coupon });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.put('/coupons/:id', async (req, res) => {
  const updated = await db.updateCoupon(req.params.id, req.body);
  res.json({ success: true, coupon: updated });
});

router.delete('/coupons/:id', async (req, res) => {
  await db.deleteCoupon(req.params.id);
  res.json({ success: true, message: 'Coupon deleted.' });
});

// SETTINGS
router.get('/settings', async (_req, res) => {
  const settings = await db.getSettings();
  res.json({ success: true, settings });
});

router.put('/settings', async (req, res) => {
  const settings = await db.updateSettings(req.body);
  res.json({ success: true, settings });
});

// SALES REPORT CSV
router.get('/reports/sales', async (_req, res) => {
  const orders = await db.listOrders();
  const rows = [
    ['Order Number', 'Date', 'Customer', 'City', 'Items Count', 'Payment Method', 'Payment Status', 'Order Status', 'Total (INR)'].join(','),
    ...orders.map((o: any) =>
      [
        o.orderNumber,
        new Date(o.createdAt).toISOString().split('T')[0],
        `"${(o.shippingAddress?.fullName || 'Guest').replace(/"/g, '""')}"`,
        `"${(o.shippingAddress?.city || '').replace(/"/g, '""')}"`,
        (o.items || []).reduce((s: number, i: any) => s + Number(i.quantity || 1), 0),
        o.paymentMethod,
        o.paymentStatus,
        o.orderStatus,
        o.total,
      ].join(',')
    ),
  ];
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="greenroots-sales-report.csv"');
  res.send(rows.join('\n'));
});

export default router;
