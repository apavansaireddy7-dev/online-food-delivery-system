const express = require('express');
const crypto = require('crypto');

const router = express.Router();

const ORDER_STATUSES = [
  'Pending',
  'Confirmed',
  'Preparing',
  'Out for Delivery',
  'Delivered',
  'Cancelled'
];

const DELIVERY_FEE = 2.99;

/**
 * POST /api/orders
 * Authenticated customer (or admin) places an order.
 * Totals are ALWAYS recalculated on the server from authoritative menu prices.
 */
router.post('/', (req, res) => {
  return req.app.locals.auth.authenticate(req, res, async () => {
    const store = req.app.locals.store;
    const rawItems = req.body.items;
    const deliveryAddress =
      typeof req.body.deliveryAddress === 'string' ? req.body.deliveryAddress.trim() : '';

    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      return res.status(400).json({ error: 'Your cart is empty. Add at least one food item.' });
    }
    if (rawItems.length > 50) {
      return res.status(400).json({ error: 'Order cannot contain more than 50 distinct items.' });
    }
    if (deliveryAddress.length < 10 || deliveryAddress.length > 300) {
      return res.status(400).json({
        error: 'Please enter a complete delivery address (at least 10 characters).'
      });
    }

    const orderItems = [];
    let subtotal = 0;

    for (const entry of rawItems) {
      const foodId = typeof entry.foodId === 'string' ? entry.foodId.trim() : '';
      const quantity = Number(entry.quantity);

      if (!foodId || !Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
        return res.status(400).json({
          error: 'Each order item must have a valid foodId and a quantity between 1 and 50.'
        });
      }

      const food = store.getFoodById(foodId);
      if (!food) {
        return res.status(404).json({ error: `Food item "${foodId}" was not found.` });
      }
      if (food.available === false) {
        return res.status(400).json({ error: `"${food.name}" is currently unavailable.` });
      }

      const lineTotal = Number((food.price * quantity).toFixed(2));
      subtotal += lineTotal;

      orderItems.push({
        foodId: food.foodId,
        name: food.name,
        price: food.price,
        quantity,
        lineTotal,
        image: food.image,
        restaurant: food.restaurant || 'BiteBox Kitchen'
      });
    }

    subtotal = Number(subtotal.toFixed(2));
    const totalAmount = Number((subtotal + DELIVERY_FEE).toFixed(2));
    const now = new Date().toISOString();

    // DynamoDB-ready Orders entity
    const newOrder = {
      orderId: `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      customerId: req.user.userId,
      customerName: req.user.name,
      customerEmail: req.user.email,
      items: orderItems,
      subtotal,
      deliveryFee: DELIVERY_FEE,
      totalAmount,
      deliveryAddress,
      status: 'Pending',
      createdAt: now,
      updatedAt: now
    };

    store.createOrder(newOrder);

    // Phase 2 AWS SNS notification hook (no-op logger in local mode)
    await req.app.locals.notifyOrderEvent('ORDER_CREATED', newOrder);

    return res.status(201).json({
      message: 'Order placed successfully!',
      order: newOrder
    });
  });
});

/**
 * GET /api/orders
 * Admin receives all orders; Customer receives only their own orders.
 */
router.get('/', (req, res) => {
  return req.app.locals.auth.authenticate(req, res, () => {
    const store = req.app.locals.store;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';

    let orders =
      req.user.role === 'admin'
        ? store.listOrders()
        : store.listOrdersByCustomer(req.user.userId);

    if (statusFilter && statusFilter !== 'All') {
      orders = orders.filter((order) => order.status === statusFilter);
    }

    // Newest orders first
    orders = [...orders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    return res.json({ orders });
  });
});

/**
 * GET /api/orders/:id
 * Admin can view any order; Customer can only view their own order.
 */
router.get('/:id', (req, res) => {
  return req.app.locals.auth.authenticate(req, res, () => {
    const order = req.app.locals.store.getOrderById(req.params.id);
    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    if (req.user.role !== 'admin' && order.customerId !== req.user.userId) {
      return res.status(403).json({ error: 'You are not authorized to view this order.' });
    }

    return res.json({ order });
  });
});

/**
 * PUT /api/orders/:id/status
 * Admin-only endpoint to update order status.
 */
router.put('/:id/status', (req, res) => {
  return req.app.locals.auth.authenticate(req, res, () => {
    return req.app.locals.auth.requireAdmin(req, res, async () => {
      const nextStatus = typeof req.body.status === 'string' ? req.body.status.trim() : '';
      if (!ORDER_STATUSES.includes(nextStatus)) {
        return res.status(400).json({
          error: `Invalid status. Allowed values: ${ORDER_STATUSES.join(', ')}.`
        });
      }

      const existing = req.app.locals.store.getOrderById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Order not found.' });
      }

      const updated = req.app.locals.store.updateOrderStatus(req.params.id, nextStatus);

      // Phase 2 AWS SNS notification hook
      await req.app.locals.notifyOrderEvent('ORDER_STATUS_UPDATED', updated);

      return res.json({
        message: `Order status updated to "${nextStatus}".`,
        order: updated
      });
    });
  });
});

router.ORDER_STATUSES = ORDER_STATUSES;

module.exports = router;
