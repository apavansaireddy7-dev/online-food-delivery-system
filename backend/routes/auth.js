const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, ...safeUser } = user;
  return safeUser;
}

function createAuthMiddleware(getJwtSecret) {
  function authenticate(req, res, next) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Authentication required. Please log in to continue.'
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({
        error: 'Missing authentication token.'
      });
    }

    try {
      const payload = jwt.verify(token, getJwtSecret());
      const user = req.app.locals.store.getUserById(payload.userId);
      if (!user) {
        return res.status(401).json({
          error: 'Account no longer exists. Please log in again.'
        });
      }

      req.user = sanitizeUser(user);
      return next();
    } catch (err) {
      return res.status(401).json({
        error: 'Invalid or expired session token. Please log in again.'
      });
    }
  }

  function requireAdmin(req, res, next) {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({
        error: 'Admin access required to perform this action.'
      });
    }
    return next();
  }

  return { authenticate, requireAdmin };
}

/**
 * POST /api/auth/register
 * Registers a new customer account.
 * Note: Public registration always creates role = "customer".
 */
router.post('/register', async (req, res, next) => {
  try {
    const store = req.app.locals.store;
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: 'Name must be between 2 and 80 characters.' });
    }
    if (!EMAIL_REGEX.test(email) || email.length > 120) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    const existing = store.getUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // DynamoDB-ready Users entity
    const newUser = {
      userId: `usr-${crypto.randomUUID()}`,
      name,
      email,
      passwordHash,
      role: 'customer',
      createdAt: new Date().toISOString()
    };

    store.createUser(newUser);

    const token = jwt.sign(
      { userId: newUser.userId, email: newUser.email, role: newUser.role },
      req.app.locals.getJwtSecret(),
      { expiresIn: req.app.locals.jwtExpiresIn }
    );

    return res.status(201).json({
      message: 'Account created successfully.',
      token,
      user: sanitizeUser(newUser)
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/auth/login
 * Authenticates customer or admin using bcrypt password verification.
 */
router.post('/login', async (req, res, next) => {
  try {
    const store = req.app.locals.store;
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!EMAIL_REGEX.test(email) || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = store.getUserByEmail(email);
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = jwt.sign(
      { userId: user.userId, email: user.email, role: user.role },
      req.app.locals.getJwtSecret(),
      { expiresIn: req.app.locals.jwtExpiresIn }
    );

    return res.json({
      message: 'Login successful.',
      token,
      user: sanitizeUser(user)
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/auth/me
 * Returns the currently authenticated user profile (without passwordHash).
 */
router.get('/me', (req, res, next) => {
  return req.app.locals.auth.authenticate(req, res, () => {
    return res.json({ user: req.user });
  });
});

/**
 * GET /api/auth/customers
 * Admin-only endpoint listing registered customers for dashboard stats & details.
 */
router.get('/customers', (req, res, next) => {
  return req.app.locals.auth.authenticate(req, res, () => {
    return req.app.locals.auth.requireAdmin(req, res, () => {
      const store = req.app.locals.store;
      const orders = store.listOrders();
      const orderCounts = new Map();
      const totalSpent = new Map();

      for (const order of orders) {
        orderCounts.set(order.customerId, (orderCounts.get(order.customerId) || 0) + 1);
        if (order.status !== 'Cancelled') {
          totalSpent.set(
            order.customerId,
            Number(((totalSpent.get(order.customerId) || 0) + order.totalAmount).toFixed(2))
          );
        }
      }

      const customers = store
        .listUsers()
        .filter((u) => u.role === 'customer')
        .map((u) => ({
          ...sanitizeUser(u),
          orderCount: orderCounts.get(u.userId) || 0,
          totalSpent: totalSpent.get(u.userId) || 0
        }));

      return res.json({ customers });
    });
  });
});

router.createAuthMiddleware = createAuthMiddleware;
router.sanitizeUser = sanitizeUser;

module.exports = router;
