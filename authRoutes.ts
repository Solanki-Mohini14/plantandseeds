import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { db, genId } from '../utils/dbRepository.ts';
import { AuthRequest, protect, setAuthCookie, signAuthToken } from '../middleware/auth.ts';

const router = Router();

function sanitizeUser(user: any) {
  if (!user) return null;
  const { password, resetPasswordToken, resetPasswordExpires, ...safe } = user;
  return safe;
}

router.post('/register', async (req, res) => {
  try {
    const { name, email, password, phone } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Name, email, and password are required.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }
    const existing = await db.findUserByEmail(email);
    if (existing) {
      return res.status(409).json({ success: false, message: 'An account with this email already exists.' });
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await db.createUser({
      name: String(name).trim(),
      email: String(email).trim().toLowerCase(),
      password: hashedPassword,
      phone: phone ? String(phone).trim() : '',
      role: 'customer',
      wishlist: [],
      addresses: [],
    });
    const token = signAuthToken(user);
    setAuthCookie(res, token);
    res.status(201).json({ success: true, user: sanitizeUser(user), token });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }
    const user = await db.findUserByEmail(email);
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }
    const token = signAuthToken(user);
    setAuthCookie(res, token);
    res.json({ success: true, user: sanitizeUser(user), token });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/logout', (_req, res) => {
  res.clearCookie('gr_token');
  res.json({ success: true, message: 'Signed out successfully.' });
});

router.get('/me', protect, async (req: AuthRequest, res) => {
  const user = await db.findUserById(req.user!._id);
  res.json({ success: true, user: sanitizeUser(user) });
});

router.put('/profile', protect, async (req: AuthRequest, res) => {
  try {
    const { name, phone } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Name is required.' });
    }
    const updated = await db.updateUser(req.user!._id, {
      name: String(name).trim(),
      phone: phone !== undefined ? String(phone).trim() : '',
    });
    res.json({ success: true, user: sanitizeUser(updated) });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/addresses', protect, async (req: AuthRequest, res) => {
  try {
    const { label, fullName, phone, email, address, city, state, pincode } = req.body;
    if (!fullName || !phone || !address || !city || !state || !pincode) {
      return res.status(400).json({ success: false, message: 'All address fields are required.' });
    }
    const user = await db.findUserById(req.user!._id);
    const addresses = [...(user.addresses || [])];
    addresses.push({
      _id: genId('addr'),
      label: label || 'Home',
      fullName,
      phone,
      email: email || user.email,
      address,
      city,
      state,
      pincode,
      isDefault: addresses.length === 0,
    });
    const updated = await db.updateUser(req.user!._id, { addresses });
    res.status(201).json({ success: true, user: sanitizeUser(updated) });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.delete('/addresses/:id', protect, async (req: AuthRequest, res) => {
  try {
    const user = await db.findUserById(req.user!._id);
    const addresses = (user.addresses || []).filter((a: any) => String(a._id) !== req.params.id);
    const updated = await db.updateUser(req.user!._id, { addresses });
    res.json({ success: true, user: sanitizeUser(updated) });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/wishlist/:productId', protect, async (req: AuthRequest, res) => {
  try {
    const user = await db.findUserById(req.user!._id);
    const pid = req.params.productId;
    const current: string[] = (user.wishlist || []).map(String);
    const exists = current.includes(pid);
    const nextWishlist = exists ? current.filter((id) => id !== pid) : [...current, pid];
    const updated = await db.updateUser(req.user!._id, { wishlist: nextWishlist });
    res.json({
      success: true,
      added: !exists,
      wishlist: nextWishlist,
      user: sanitizeUser(updated),
    });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/forgot-password', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required.' });
    }
    const user = await db.findUserByEmail(email);
    if (!user) {
      return res.json({
        success: true,
        message: 'If an account matches that email, a reset verification code has been generated.',
      });
    }
    const resetToken = crypto.randomBytes(4).toString('hex').toUpperCase();
    await db.updateUser(String(user._id), {
      resetPasswordToken: resetToken,
      resetPasswordExpires: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    });
    res.json({
      success: true,
      message: 'Password reset token generated. Enter the verification code below to set a new password.',
      demoResetCode: resetToken,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const { email, token, newPassword } = req.body;
    if (!email || !token || !newPassword) {
      return res.status(400).json({ success: false, message: 'Email, reset code, and new password are required.' });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }
    const user = await db.findUserByEmail(email);
    if (
      !user ||
      user.resetPasswordToken !== String(token).trim().toUpperCase() ||
      !user.resetPasswordExpires ||
      new Date(user.resetPasswordExpires).getTime() < Date.now()
    ) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset verification code.' });
    }
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await db.updateUser(String(user._id), {
      password: hashedPassword,
      resetPasswordToken: undefined,
      resetPasswordExpires: undefined,
    });
    res.json({ success: true, message: 'Password updated successfully. You can now sign in.' });
  } catch (err) {
    res.status(500).json({ success: false, message: (err as Error).message });
  }
});

export default router;
