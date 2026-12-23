require('dotenv').config();

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const authRoutes = require('./routes/auth');
const foodRoutes = require('./routes/food');
const orderRoutes = require('./routes/orders');

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PRODUCTION = NODE_ENV === 'production';

// ---------------------------------------------------------------------------
// Security / JWT Configuration
// ---------------------------------------------------------------------------
let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret === 'replace-with-a-long-random-secret-key') {
  if (IS_PRODUCTION) {
    console.error('[FATAL] JWT_SECRET must be set to a strong secret in production.');
    process.exit(1);
  }
  jwtSecret = crypto.randomBytes(32).toString('hex');
  console.warn(
    '[WARN] JWT_SECRET not configured in .env. Using a temporary secret for this development session (tokens reset on restart).'
  );
}

const jwtExpiresIn = process.env.JWT_EXPIRES_IN || '24h';
app.locals.getJwtSecret = () => jwtSecret;
app.locals.jwtExpiresIn = jwtExpiresIn;

// ---------------------------------------------------------------------------
// Local JSON Persistence Layer (DynamoDB-Ready Repository Interface)
// In Phase 2, replace these methods with AWS SDK v3 DynamoDB DocumentClient
// calls targeting Users, Food, and Orders tables using an EC2 IAM Role.
// ---------------------------------------------------------------------------
const DATA_DIR = path.join(__dirname, 'data');
const SEED_FOOD_FILE = path.join(DATA_DIR, 'sample-food.json');
const RUNTIME_FOOD_FILE = path.join(DATA_DIR, 'food-store.json');
const RUNTIME_USERS_FILE = path.join(DATA_DIR, 'users.json');
const RUNTIME_ORDERS_FILE = path.join(DATA_DIR, 'orders.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJsonFile(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error(`[ERROR] Failed reading ${path.basename(filePath)}:`, err.message);
    return fallback;
  }
}

function writeJsonFile(filePath, data) {
  ensureDataDir();
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tempPath, filePath);
}

function loadInitialFood() {
  if (fs.existsSync(RUNTIME_FOOD_FILE)) {
    return readJsonFile(RUNTIME_FOOD_FILE, []);
  }
  const seed = readJsonFile(SEED_FOOD_FILE, []);
  return Array.isArray(seed) ? seed : [];
}

const state = {
  users: readJsonFile(RUNTIME_USERS_FILE, []),
  food: loadInitialFood(),
  orders: readJsonFile(RUNTIME_ORDERS_FILE, [])
};

const store = {
  // Users entity (PK: userId, GSI: email)
  listUsers: () => state.users,
  getUserById: (userId) => state.users.find((u) => u.userId === userId) || null,
  getUserByEmail: (email) =>
    state.users.find((u) => u.email.toLowerCase() === String(email).toLowerCase()) || null,
  createUser: (user) => {
    state.users.push(user);
    writeJsonFile(RUNTIME_USERS_FILE, state.users);
    return user;
  },

  // Food entity (PK: foodId)
  listFood: () => state.food,
  getFoodById: (foodId) => state.food.find((f) => f.foodId === foodId) || null,
  createFood: (item) => {
    state.food.unshift(item);
    writeJsonFile(RUNTIME_FOOD_FILE, state.food);
    return item;
  },
  updateFood: (foodId, updates) => {
    const idx = state.food.findIndex((f) => f.foodId === foodId);
    if (idx === -1) return null;
    state.food[idx] = { ...state.food[idx], ...updates, foodId };
    writeJsonFile(RUNTIME_FOOD_FILE, state.food);
    return state.food[idx];
  },
  deleteFood: (foodId) => {
    const idx = state.food.findIndex((f) => f.foodId === foodId);
    if (idx === -1) return false;
    state.food.splice(idx, 1);
    writeJsonFile(RUNTIME_FOOD_FILE, state.food);
    return true;
  },

  // Orders entity (PK: orderId, GSI: customerId)
  listOrders: () => state.orders,
  listOrdersByCustomer: (customerId) => state.orders.filter((o) => o.customerId === customerId),
  getOrderById: (orderId) => state.orders.find((o) => o.orderId === orderId) || null,
  createOrder: (order) => {
    state.orders.unshift(order);
    writeJsonFile(RUNTIME_ORDERS_FILE, state.orders);
    return order;
  },
  updateOrderStatus: (orderId, status) => {
    const idx = state.orders.findIndex((o) => o.orderId === orderId);
    if (idx === -1) return null;
    state.orders[idx] = {
      ...state.orders[idx],
      status,
      updatedAt: new Date().toISOString()
    };
    writeJsonFile(RUNTIME_ORDERS_FILE, state.orders);
    return state.orders[idx];
  }
};

app.locals.store = store;
app.locals.auth = authRoutes.createAuthMiddleware(app.locals.getJwtSecret);

// ---------------------------------------------------------------------------
// Phase 2 AWS SNS Hook (No-op local logger; replace with PublishCommand later)
// ---------------------------------------------------------------------------
app.locals.notifyOrderEvent = async (eventType, order) => {
  console.log(
    `[ORDER EVENT] ${eventType} | orderId=${order.orderId} | status=${order.status} | total=$${order.totalAmount.toFixed(2)}`
  );
};

// ---------------------------------------------------------------------------
// Safe Development-Only Admin Bootstrap (no hardcoded production credentials)
// ---------------------------------------------------------------------------
async function bootstrapDevAdmin() {
  const setupEnabled = String(process.env.ADMIN_SETUP_ENABLED || '').toLowerCase() === 'true';
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  const adminName = (process.env.ADMIN_NAME || 'Kitchen Admin').trim();

  if (IS_PRODUCTION) {
    return;
  }

  if (!setupEnabled) {
    console.log('[INFO] Dev admin bootstrap disabled (ADMIN_SETUP_ENABLED is not true).');
    return;
  }

  if (
    !adminEmail ||
    !adminPassword ||
    adminPassword === 'replace-with-your-local-dev-admin-password'
  ) {
    console.warn(
      '[WARN] Set ADMIN_EMAIL and ADMIN_PASSWORD in backend/.env (with ADMIN_SETUP_ENABLED=true) to auto-create a local development admin account.'
    );
    return;
  }

  const existing = store.getUserByEmail(adminEmail);
  if (existing) {
    console.log(`[INFO] Dev admin account ready: ${existing.email}`);
    return;
  }

  const passwordHash = await bcrypt.hash(adminPassword, 10);
  store.createUser({
    userId: `usr-admin-${crypto.randomUUID().slice(0, 8)}`,
    name: adminName,
    email: adminEmail,
    passwordHash,
    role: 'admin',
    createdAt: new Date().toISOString()
  });

  console.log(`[INFO] Created development admin account: ${adminEmail}`);
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000,http://127.0.0.1:3000')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    // Allow same-origin / curl / server-to-server requests with no Origin header
    if (!origin) return callback(null, true);
    const normalized = String(origin).trim().replace(/\/+$/, '');
    // Allow direct file:// opening during local development
    if (!IS_PRODUCTION && normalized === 'null') return callback(null, true);
    if (allowedOrigins.includes(normalized)) return callback(null, true);
    if (!IS_PRODUCTION) {
      console.warn(`[CORS] Blocked origin: ${origin} (allowed: ${allowedOrigins.join(', ')})`);
    }
    return callback(new Error('CORS policy blocked request from this origin.'));
  },
  credentials: true
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '1mb' }));

// ---------------------------------------------------------------------------
// API Routes
// ---------------------------------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Online Food Delivery API',
    storageMode: 'local-json',
    awsReady: {
      dynamodb: false,
      sns: false
    },
    timestamp: new Date().toISOString()
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/food', foodRoutes);
app.use('/api/orders', orderRoutes);

// 404 handler for unknown API routes
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

// Global error handler
app.use((err, req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON payload.' });
  }
  if (err && err.message && err.message.startsWith('CORS policy')) {
    return res.status(403).json({ error: err.message });
  }

  console.error('[SERVER ERROR]', err);
  return res.status(500).json({
    error: IS_PRODUCTION ? 'An unexpected server error occurred.' : err.message || 'Server error.'
  });
});

// ---------------------------------------------------------------------------
// Start Server
// ---------------------------------------------------------------------------
bootstrapDevAdmin()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`==================================================`);
      console.log(` BiteBox Food Delivery API running on port ${PORT}`);
      console.log(` Health check: http://localhost:${PORT}/api/health`);
      console.log(` Storage mode: Local JSON (DynamoDB-ready schema)`);
      console.log(`==================================================`);
    });
  })
  .catch((err) => {
    console.error('[FATAL] Failed to initialize server:', err);
    process.exit(1);
  });
