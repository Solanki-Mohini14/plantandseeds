import { Router } from 'express';
import { db } from '../utils/dbRepository.ts';
import { AuthRequest, protect } from '../middleware/auth.ts';

const router = Router();

router.get('/categories', async (_req, res) => {
  try {
    const [categories, products] = await Promise.all([db.listCategories(true), db.listProducts()]);
    const withCounts = categories.map((c: any) => ({
      ...c,
      productCount: products.filter((p: any) => p.categorySlug === c.slug).length,
    }));
    res.json({ success: true, categories: withCounts });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.get('/stats', async (_req, res) => {
  try {
    const [products, categories, users, reviews, orders] = await Promise.all([
      db.listProducts(),
      db.listCategories(true),
      db.listUsers(),
      db.listReviews(undefined, true),
      db.listOrders(),
    ]);
    const avgRating =
      reviews.length > 0
        ? Number((reviews.reduce((sum: number, r: any) => sum + Number(r.rating), 0) / reviews.length).toFixed(1))
        : 4.8;
    const customerCount = users.filter((u: any) => u.role === 'customer').length;
    const plantVarieties = products.filter((p: any) => p.productType === 'plant' || p.productType === 'seed').length;

    res.json({
      success: true,
      stats: {
        totalProducts: products.length,
        plantVarieties,
        totalCategories: categories.length,
        customerCount,
        totalOrders: orders.length,
        reviewCount: reviews.length,
        averageRating: avgRating,
      },
      testimonials: reviews.slice(0, 4),
    });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.get('/products', async (req, res) => {
  try {
    const {
      search,
      category,
      type,
      minPrice,
      maxPrice,
      rating,
      inStock,
      bestseller,
      newArrival,
      trending,
      seasonal,
      sort = 'newest',
      page = '1',
      limit = '12',
    } = req.query as Record<string, string>;

    let products = [...(await db.listProducts())];

    if (search) {
      const q = search.trim().toLowerCase();
      products = products.filter(
        (p: any) =>
          p.name.toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q)
      );
    }

    if (category && category !== 'all') {
      const cats = category.split(',').map((s) => s.trim().toLowerCase());
      products = products.filter((p: any) => cats.includes(p.categorySlug.toLowerCase()));
    }

    if (type && type !== 'all') {
      products = products.filter((p: any) => p.productType === type);
    }

    if (minPrice) {
      products = products.filter((p: any) => p.price >= Number(minPrice));
    }
    if (maxPrice) {
      products = products.filter((p: any) => p.price <= Number(maxPrice));
    }
    if (rating) {
      products = products.filter((p: any) => p.rating >= Number(rating));
    }
    if (inStock === 'true') {
      products = products.filter((p: any) => p.stock > 0);
    }
    if (bestseller === 'true') {
      products = products.filter((p: any) => p.isBestSeller);
    }
    if (newArrival === 'true') {
      products = products.filter((p: any) => p.isNewArrival);
    }
    if (trending === 'true') {
      products = products.filter((p: any) => p.isTrending);
    }
    if (seasonal === 'true') {
      products = products.filter((p: any) => p.isSeasonal);
    }

    if (sort === 'price-asc') {
      products.sort((a: any, b: any) => a.price - b.price);
    } else if (sort === 'price-desc') {
      products.sort((a: any, b: any) => b.price - a.price);
    } else if (sort === 'popular') {
      products.sort((a: any, b: any) => (b.soldCount || 0) - (a.soldCount || 0));
    } else if (sort === 'rating') {
      products.sort((a: any, b: any) => (b.rating || 0) - (a.rating || 0));
    } else {
      products.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    const total = products.length;
    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.max(1, Math.min(50, Number(limit) || 12));
    const start = (pageNum - 1) * limitNum;
    const paginated = products.slice(start, start + limitNum);

    res.json({
      success: true,
      products: paginated,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil(total / limitNum)),
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.get('/products/:slug', async (req, res) => {
  try {
    const product = await db.findProductBySlugOrId(req.params.slug);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }
    const [reviews, allProducts] = await Promise.all([
      db.listReviews(String(product._id), true),
      db.listProducts(),
    ]);
    const related = allProducts
      .filter((p: any) => String(p._id) !== String(product._id))
      .sort((a: any, b: any) => (a.categorySlug === product.categorySlug ? -1 : 1) - (b.categorySlug === product.categorySlug ? -1 : 1))
      .slice(0, 4);

    res.json({ success: true, product, reviews, related });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/products/:id/reviews', protect, async (req: AuthRequest, res) => {
  try {
    const { rating, title, comment, userLocation } = req.body;
    if (!rating || !title || !comment) {
      return res.status(400).json({ success: false, message: 'Rating, title, and review comment are required.' });
    }
    const product = await db.findProductBySlugOrId(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }
    const review = await db.createReview({
      productId: String(product._id),
      productName: product.name,
      userId: req.user!._id,
      userName: req.user!.name,
      userLocation: userLocation || 'India',
      rating: Math.min(5, Math.max(1, Number(rating))),
      title: String(title).trim(),
      comment: String(comment).trim(),
      isApproved: true,
      verifiedPurchase: true,
    });

    const allReviews = await db.listReviews(String(product._id), true);
    const avg = allReviews.reduce((s: number, r: any) => s + Number(r.rating), 0) / allReviews.length;
    await db.updateProduct(String(product._id), {
      rating: Number(avg.toFixed(1)),
      reviewCount: allReviews.length,
    });

    res.status(201).json({ success: true, review });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

export default router;
