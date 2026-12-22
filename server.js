import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import { connectDatabase } from './server/utils/dbRepository.ts';
import authRoutes from './server/routes/authRoutes.ts';
import productRoutes from './server/routes/productRoutes.ts';
import cartRoutes from './server/routes/cartRoutes.ts';
import orderRoutes from './server/routes/orderRoutes.ts';
import plantCareRoutes from './server/routes/plantCareRoutes.ts';
import newsletterRoutes from './server/routes/newsletterRoutes.ts';
import adminRoutes from './server/routes/adminRoutes.ts';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  await connectDatabase();

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  // Serve uploaded product images & static public files
  app.use('/uploads', express.static(path.resolve(process.cwd(), 'public', 'uploads')));

  // API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api', productRoutes);
  app.use('/api/cart', cartRoutes);
  app.use('/api', orderRoutes);
  app.use('/api/plant-care', plantCareRoutes);
  app.use('/api', newsletterRoutes);
  app.use('/api/admin', adminRoutes);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'GreenRoots API' });
  });

  app.get('/api/download-zip', (_req, res) => {
    const zipPath = path.resolve(process.cwd(), 'public', 'greenroots-ecommerce.zip');
    if (!fs.existsSync(zipPath)) {
      return res.status(404).json({ success: false, message: 'Project zip archive not found.' });
    }
    res.download(zipPath, 'greenroots-ecommerce.zip');
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GreenRoots server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start GreenRoots server:', err);
  process.exit(1);
});
