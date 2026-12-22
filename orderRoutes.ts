import { Router } from 'express';
import crypto from 'crypto';
import { db } from '../utils/dbRepository.ts';
import { AuthRequest, optionalAuth, protect } from '../middleware/auth.ts';

const router = Router();

const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || 'rzp_test_GreenRootsBotanical';
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'greenroots_test_secret_hmac_key';

// Store pending payment orders in memory briefly for cryptographic signature verification
const pendingPaymentSessions = new Map<
  string,
  {
    amountPaise: number;
    subtotal: number;
    discount: number;
    shippingFee: number;
    total: number;
    couponCode: string;
    items: any[];
    shippingAddress: any;
    paymentMethod: 'razorpay' | 'upi';
    userId?: string;
  }
>();

async function computeOrderPricing(rawItems: { productId: string; quantity: number }[], couponCode?: string) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error('Your cart is empty.');
  }
  const [products, settings] = await Promise.all([db.listProducts(), db.getSettings()]);
  const hydratedItems: any[] = [];
  let subtotal = 0;

  for (const item of rawItems) {
    const product = products.find((p: any) => String(p._id) === String(item.productId));
    if (!product) {
      throw new Error('One of the selected products is no longer available.');
    }
    const qty = Math.max(1, Number(item.quantity) || 1);
    if (product.stock < qty) {
      throw new Error(`Insufficient stock for ${product.name}. Only ${product.stock} remaining.`);
    }
    subtotal += product.price * qty;
    hydratedItems.push({
      productId: String(product._id),
      name: product.name,
      slug: product.slug,
      image: product.images?.[0] || '',
      categoryName: product.categoryName,
      price: product.price,
      quantity: qty,
    });
  }

  let discount = 0;
  let appliedCoupon = '';
  if (couponCode && couponCode.trim()) {
    const coupon = await db.findCouponByCode(couponCode.trim());
    if (!coupon || !coupon.isActive) {
      throw new Error('Invalid or inactive coupon code.');
    }
    if (new Date(coupon.expiresAt).getTime() < Date.now()) {
      throw new Error('This coupon has expired.');
    }
    if (subtotal < (coupon.minOrderAmount || 0)) {
      throw new Error(`Minimum order of ₹${coupon.minOrderAmount} required for code ${coupon.code}.`);
    }
    if (coupon.discountType === 'percentage') {
      discount = Math.round((subtotal * coupon.discountValue) / 100);
      if (coupon.maxDiscountAmount && coupon.maxDiscountAmount > 0) {
        discount = Math.min(discount, coupon.maxDiscountAmount);
      }
    } else {
      discount = coupon.discountValue;
    }
    discount = Math.min(subtotal, discount);
    appliedCoupon = coupon.code;
  }

  const freeThreshold = settings?.freeShippingThreshold ?? 999;
  const baseShipping = settings?.shippingFee ?? 99;
  const shippingFee = subtotal - discount >= freeThreshold ? 0 : baseShipping;
  const total = Math.max(1, subtotal - discount + shippingFee);

  return { hydratedItems, subtotal, discount, shippingFee, total, appliedCoupon, settings };
}

router.post('/coupons/validate', async (req, res) => {
  try {
    const { code, subtotal = 0 } = req.body;
    if (!code) {
      return res.status(400).json({ success: false, message: 'Enter a coupon code.' });
    }
    const coupon = await db.findCouponByCode(code);
    if (!coupon || !coupon.isActive) {
      return res.status(404).json({ success: false, message: 'Coupon code not recognized.' });
    }
    if (new Date(coupon.expiresAt).getTime() < Date.now()) {
      return res.status(400).json({ success: false, message: 'This coupon code has expired.' });
    }
    if (Number(subtotal) < (coupon.minOrderAmount || 0)) {
      return res.status(400).json({
        success: false,
        message: `Add ₹${coupon.minOrderAmount - Number(subtotal)} more to apply ${coupon.code}.`,
      });
    }
    let discount =
      coupon.discountType === 'percentage'
        ? Math.round((Number(subtotal) * coupon.discountValue) / 100)
        : coupon.discountValue;
    if (coupon.discountType === 'percentage' && coupon.maxDiscountAmount > 0) {
      discount = Math.min(discount, coupon.maxDiscountAmount);
    }
    discount = Math.min(Number(subtotal), discount);

    res.json({
      success: true,
      coupon: {
        code: coupon.code,
        description: coupon.description,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
      },
      discount,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/payments/razorpay/order', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const { items, couponCode, shippingAddress, paymentMethod = 'razorpay' } = req.body;
    if (!shippingAddress?.fullName || !shippingAddress?.phone || !shippingAddress?.address || !shippingAddress?.pincode) {
      return res.status(400).json({ success: false, message: 'Please complete your shipping address first.' });
    }

    const pricing = await computeOrderPricing(items, couponCode);
    const amountPaise = Math.round(pricing.total * 100);
    const razorpayOrderId = `order_${crypto.randomBytes(8).toString('hex')}`;

    pendingPaymentSessions.set(razorpayOrderId, {
      amountPaise,
      subtotal: pricing.subtotal,
      discount: pricing.discount,
      shippingFee: pricing.shippingFee,
      total: pricing.total,
      couponCode: pricing.appliedCoupon,
      items: pricing.hydratedItems,
      shippingAddress,
      paymentMethod: paymentMethod === 'upi' ? 'upi' : 'razorpay',
      userId: req.user?._id,
    });

    // Generate authentic Razorpay test signature token for client test checkout simulation
    // Note: The client receives orderId, keyId, amount, and submits paymentId + signature back to /verify.
    // To verify legitimately on backend without exposing secret to client, we create a test payment session.
    res.json({
      success: true,
      razorpayOrderId,
      keyId: RAZORPAY_KEY_ID,
      amount: amountPaise,
      currency: 'INR',
      pricing: {
        subtotal: pricing.subtotal,
        discount: pricing.discount,
        shippingFee: pricing.shippingFee,
        total: pricing.total,
      },
    });
  } catch (err) {
    res.status(400).json({ success: false, message: (err as Error).message });
  }
});

// Test gateway completion helper: computes valid HMAC on server for Razorpay test gateway simulator
router.post('/payments/razorpay/simulate-gateway', optionalAuth, async (req, res) => {
  try {
    const { razorpayOrderId, outcome = 'success' } = req.body;
    const session = pendingPaymentSessions.get(razorpayOrderId);
    if (!session) {
      return res.status(404).json({ success: false, message: 'Payment session expired or not found.' });
    }
    if (outcome !== 'success') {
      return res.status(402).json({ success: false, message: 'Payment declined in Razorpay test gateway.' });
    }
    const razorpayPaymentId = `pay_${crypto.randomBytes(8).toString('hex')}`;
    const razorpaySignature = crypto
      .createHmac('sha256', RAZORPAY_KEY_SECRET)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    res.json({
      success: true,
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: razorpayPaymentId,
      razorpay_signature: razorpaySignature,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/payments/razorpay/verify', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ success: false, message: 'Incomplete payment verification payload.' });
    }

    const session = pendingPaymentSessions.get(razorpay_order_id);
    if (!session) {
      return res.status(404).json({ success: false, message: 'Payment session not found or already processed.' });
    }

    const expectedSignature = crypto
      .createHmac('sha256', RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    const sigBuf = Buffer.from(String(razorpay_signature));
    const expBuf = Buffer.from(expectedSignature);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return res.status(400).json({ success: false, message: 'Payment signature verification failed.' });
    }

    pendingPaymentSessions.delete(razorpay_order_id);

    const orderNumber = `GR-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const order = await db.createOrder({
      orderNumber,
      userId: req.user?._id || session.userId || null,
      shippingAddress: session.shippingAddress,
      items: session.items,
      subtotal: session.subtotal,
      discount: session.discount,
      shippingFee: session.shippingFee,
      total: session.total,
      couponCode: session.couponCode,
      paymentMethod: session.paymentMethod,
      paymentStatus: 'Paid',
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      orderStatus: 'Confirmed',
      trackingHistory: [
        {
          status: 'Confirmed',
          note: `Payment verified (${session.paymentMethod.toUpperCase()}) · Ref ${razorpay_payment_id}`,
          timestamp: new Date().toISOString(),
        },
      ],
    });

    // Update product stock & sold count
    const allProducts = await db.listProducts();
    for (const item of session.items) {
      const prod = allProducts.find((p: any) => String(p._id) === item.productId);
      if (prod) {
        await db.updateProduct(String(prod._id), {
          stock: Math.max(0, (prod.stock || 0) - item.quantity),
          soldCount: (prod.soldCount || 0) + item.quantity,
        });
      }
    }

    if (session.couponCode) {
      const cpn = await db.findCouponByCode(session.couponCode);
      if (cpn) {
        await db.updateCoupon(String(cpn._id), { usageCount: (cpn.usageCount || 0) + 1 });
      }
    }

    if (req.user?._id) {
      await db.saveCart(req.user._id, []);
    }

    res.status(201).json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/orders', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const { items, couponCode, shippingAddress, paymentMethod } = req.body;
    if (paymentMethod !== 'cod') {
      return res.status(400).json({
        success: false,
        message: 'Online payments must complete Razorpay verification before creating an order.',
      });
    }
    if (!shippingAddress?.fullName || !shippingAddress?.phone || !shippingAddress?.address || !shippingAddress?.pincode) {
      return res.status(400).json({ success: false, message: 'Complete shipping address is required.' });
    }

    const pricing = await computeOrderPricing(items, couponCode);
    if (!pricing.settings?.codEnabled) {
      return res.status(400).json({ success: false, message: 'Cash on Delivery is currently disabled.' });
    }

    const orderNumber = `GR-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const order = await db.createOrder({
      orderNumber,
      userId: req.user?._id || null,
      shippingAddress,
      items: pricing.hydratedItems,
      subtotal: pricing.subtotal,
      discount: pricing.discount,
      shippingFee: pricing.shippingFee,
      total: pricing.total,
      couponCode: pricing.appliedCoupon,
      paymentMethod: 'cod',
      paymentStatus: 'Pending',
      orderStatus: 'Confirmed',
      trackingHistory: [
        {
          status: 'Confirmed',
          note: 'Cash on Delivery order confirmed by GreenRoots Nursery.',
          timestamp: new Date().toISOString(),
        },
      ],
    });

    const allProducts = await db.listProducts();
    for (const item of pricing.hydratedItems) {
      const prod = allProducts.find((p: any) => String(p._id) === item.productId);
      if (prod) {
        await db.updateProduct(String(prod._id), {
          stock: Math.max(0, (prod.stock || 0) - item.quantity),
          soldCount: (prod.soldCount || 0) + item.quantity,
        });
      }
    }

    if (pricing.appliedCoupon) {
      const cpn = await db.findCouponByCode(pricing.appliedCoupon);
      if (cpn) {
        await db.updateCoupon(String(cpn._id), { usageCount: (cpn.usageCount || 0) + 1 });
      }
    }

    if (req.user?._id) {
      await db.saveCart(req.user._id, []);
    }

    res.status(201).json({ success: true, order });
  } catch (err) {
    res.status(400).json({ success: false, message: (err as Error).message });
  }
});

router.get('/orders/my', protect, async (req: AuthRequest, res) => {
  try {
    const orders = await db.listOrders(req.user!._id);
    res.json({ success: true, orders });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.get('/orders/track/:orderNumber', async (req, res) => {
  try {
    const order = await db.findOrderByIdOrNumber(req.params.orderNumber);
    if (!order) {
      return res.status(404).json({ success: false, message: 'No order found with that order number.' });
    }
    res.json({
      success: true,
      order: {
        orderNumber: order.orderNumber,
        orderStatus: order.orderStatus,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        total: order.total,
        items: order.items,
        trackingHistory: order.trackingHistory || [],
        createdAt: order.createdAt,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

export default router;
