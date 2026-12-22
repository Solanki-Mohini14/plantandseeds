import { Router } from 'express';
import { db } from '../utils/dbRepository.ts';

const router = Router();

router.post('/newsletter', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }
    const result = await db.subscribeNewsletter(email);
    if (result.existing) {
      return res.json({
        success: true,
        alreadySubscribed: true,
        message: 'You are already subscribed to the GreenRoots Botanical Journal.',
      });
    }
    res.status(201).json({
      success: true,
      message: 'Welcome to GreenRoots! Watch your inbox for seasonal planting guides and exclusive offers.',
    });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.get('/settings', async (_req, res) => {
  try {
    const settings = await db.getSettings();
    res.json({ success: true, settings });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/contact', async (req, res) => {
  try {
    const { name, email, subject, message } = req.body;
    if (!name || !email || !message) {
      return res.status(400).json({ success: false, message: 'Name, email, and message are required.' });
    }
    res.status(201).json({
      success: true,
      message: `Thank you, ${name}. Our botanical concierge team will reply to ${email} within 24 hours.`,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

export default router;
