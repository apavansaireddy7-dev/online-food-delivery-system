const express = require('express');
const crypto = require('crypto');

const router = express.Router();

const SAFE_RELATIVE_IMAGE_REGEX = /^src\/images\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp|gif)$/i;

function isValidImagePath(image) {
  if (typeof image !== 'string') return false;
  const trimmed = image.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (SAFE_RELATIVE_IMAGE_REGEX.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function validateFoodPayload(body, { partial = false } = {}) {
  const errors = [];
  const data = {};

  if (!partial || body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 100) {
      errors.push('Food name must be between 2 and 100 characters.');
    } else {
      data.name = name;
    }
  }

  if (!partial || body.description !== undefined) {
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (description.length < 5 || description.length > 400) {
      errors.push('Description must be between 5 and 400 characters.');
    } else {
      data.description = description;
    }
  }

  if (!partial || body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isFinite(price) || price <= 0 || price > 10000) {
      errors.push('Price must be a valid positive number.');
    } else {
      data.price = Number(price.toFixed(2));
    }
  }

  if (!partial || body.category !== undefined) {
    const category = typeof body.category === 'string' ? body.category.trim() : '';
    if (category.length < 2 || category.length > 40) {
      errors.push('Category must be between 2 and 40 characters.');
    } else {
      data.category = category;
    }
  }

  if (body.restaurant !== undefined || !partial) {
    const restaurant =
      typeof body.restaurant === 'string' && body.restaurant.trim()
        ? body.restaurant.trim()
        : 'BiteBox Kitchen';
    if (restaurant.length < 2 || restaurant.length > 80) {
      errors.push('Restaurant name must be between 2 and 80 characters.');
    } else {
      data.restaurant = restaurant;
    }
  }

  if (!partial || body.image !== undefined) {
    const rawImage =
      typeof body.image === 'string' && body.image.trim()
        ? body.image.trim()
        : 'src/images/hero-feast.jpg';
    if (!isValidImagePath(rawImage)) {
      errors.push(
        'Image must be a valid http(s) URL or a local path under src/images/ (jpg, jpeg, png, webp, gif).'
      );
    } else {
      data.image = rawImage;
    }
  }

  if (body.prepTime !== undefined) {
    const prepTime = typeof body.prepTime === 'string' ? body.prepTime.trim() : '';
    if (prepTime.length > 30) {
      errors.push('Prep time must be 30 characters or fewer.');
    } else if (prepTime) {
      data.prepTime = prepTime;
    }
  } else if (!partial) {
    data.prepTime = '20-25 min';
  }

  if (body.rating !== undefined) {
    const rating = Number(body.rating);
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      errors.push('Rating must be between 1 and 5.');
    } else {
      data.rating = Number(rating.toFixed(1));
    }
  } else if (!partial) {
    data.rating = 4.7;
  }

  if (body.available !== undefined) {
    if (typeof body.available === 'boolean') {
      data.available = body.available;
    } else if (body.available === 'true' || body.available === 'false') {
      data.available = body.available === 'true';
    } else {
      errors.push('Available must be a boolean value.');
    }
  } else if (!partial) {
    data.available = true;
  }

  return { errors, data };
}

/**
 * GET /api/food
 * Public endpoint to browse, search, and filter food items.
 */
router.get('/', (req, res) => {
  const store = req.app.locals.store;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
  const availableOnly = req.query.available === 'true';

  let items = store.listFood();

  if (availableOnly) {
    items = items.filter((item) => item.available !== false);
  }

  if (category && category !== 'all') {
    items = items.filter((item) => String(item.category).toLowerCase() === category);
  }

  if (search) {
    items = items.filter((item) => {
      return (
        String(item.name).toLowerCase().includes(search) ||
        String(item.description).toLowerCase().includes(search) ||
        String(item.category).toLowerCase().includes(search) ||
        String(item.restaurant || '').toLowerCase().includes(search)
      );
    });
  }

  return res.json({ items });
});

/**
 * GET /api/food/:id
 * Public endpoint to retrieve a single food item by foodId.
 */
router.get('/:id', (req, res) => {
  const item = req.app.locals.store.getFoodById(req.params.id);
  if (!item) {
    return res.status(404).json({ error: 'Food item not found.' });
  }
  return res.json({ item });
});

/**
 * POST /api/food
 * Admin-only endpoint to create a new food item.
 */
router.post('/', (req, res) => {
  return req.app.locals.auth.authenticate(req, res, () => {
    return req.app.locals.auth.requireAdmin(req, res, () => {
      const { errors, data } = validateFoodPayload(req.body, { partial: false });
      if (errors.length > 0) {
        return res.status(400).json({ error: errors.join(' ') });
      }

      // DynamoDB-ready Food entity
      const newItem = {
        foodId: `food-${crypto.randomUUID().slice(0, 8)}`,
        name: data.name,
        restaurant: data.restaurant,
        description: data.description,
        price: data.price,
        category: data.category,
        image: data.image,
        rating: data.rating,
        prepTime: data.prepTime,
        available: data.available
      };

      req.app.locals.store.createFood(newItem);
      return res.status(201).json({
        message: 'Food item added successfully.',
        item: newItem
      });
    });
  });
});

/**
 * PUT /api/food/:id
 * Admin-only endpoint to update an existing food item.
 */
router.put('/:id', (req, res) => {
  return req.app.locals.auth.authenticate(req, res, () => {
    return req.app.locals.auth.requireAdmin(req, res, () => {
      const existing = req.app.locals.store.getFoodById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Food item not found.' });
      }

      const { errors, data } = validateFoodPayload(req.body, { partial: true });
      if (errors.length > 0) {
        return res.status(400).json({ error: errors.join(' ') });
      }

      const updated = req.app.locals.store.updateFood(req.params.id, data);
      return res.json({
        message: 'Food item updated successfully.',
        item: updated
      });
    });
  });
});

/**
 * DELETE /api/food/:id
 * Admin-only endpoint to delete a food item.
 */
router.delete('/:id', (req, res) => {
  return req.app.locals.auth.authenticate(req, res, () => {
    return req.app.locals.auth.requireAdmin(req, res, () => {
      const deleted = req.app.locals.store.deleteFood(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: 'Food item not found.' });
      }
      return res.json({
        message: 'Food item deleted successfully.',
        foodId: req.params.id
      });
    });
  });
});

module.exports = router;
