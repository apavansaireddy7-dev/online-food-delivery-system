/* ==========================================================================
   BiteBox Online Food Delivery System — Frontend Application (Vanilla JS)
   ========================================================================== */

(() => {
  'use strict';

  // Backend API base URL.
  // Uses same-origin /api over HTTP(S) (proxied by frontend dev server to port 5000 locally,
  // and ready for Nginx / ALB routing on AWS EC2). Falls back to localhost:5000 for file://.
  const API_BASE_URL =
    window.location.protocol === 'file:' ? 'http://localhost:5000/api' : '/api';

  const STORAGE_KEYS = {
    token: 'bitebox_jwt_token',
    cart: 'bitebox_cart_items'
  };

  const DELIVERY_FEE = 2.99;

  const ORDER_STATUSES = [
    'Pending',
    'Confirmed',
    'Preparing',
    'Out for Delivery',
    'Delivered',
    'Cancelled'
  ];

  const PROGRESS_STEPS = [
    'Pending',
    'Confirmed',
    'Preparing',
    'Out for Delivery',
    'Delivered'
  ];

  const state = {
    view: 'home',
    adminTab: 'orders',
    user: null,
    token: localStorage.getItem(STORAGE_KEYS.token) || '',
    foodItems: [],
    allCategories: ['All'],
    activeCategory: 'All',
    searchQuery: '',
    cart: loadCart(),
    customerOrders: [],
    adminOrders: [],
    adminCustomers: [],
    adminStatusFilter: 'All',
    adminFoodSearch: '',
    pendingDeleteFoodId: null,
    lastConfirmedOrder: null,
    postAuthView: null
  };

  // ---------------------------------------------------------------------------
  // Utilities (Formatting, Escaping, Safe URLs, Toasts)
  // ---------------------------------------------------------------------------
  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeImageUrl(rawUrl) {
    const fallback = 'src/images/hero-feast.jpg';
    if (typeof rawUrl !== 'string') return fallback;
    const trimmed = rawUrl.trim();
    if (/^src\/images\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp|gif)$/i.test(trimmed)) {
      return trimmed;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.href;
      }
    } catch {
      return fallback;
    }
    return fallback;
  }

  function formatMoney(amount) {
    const num = Number(amount);
    return `$${Number.isFinite(num) ? num.toFixed(2) : '0.00'}`;
  }

  function formatDate(isoString) {
    if (!isoString) return '—';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  }

  function statusClass(status) {
    return `status-badge--${String(status || 'pending')
      .toLowerCase()
      .replace(/\s+/g, '-')}`;
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.textContent = message;

    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'opacity 180ms ease, transform 180ms ease';
      setTimeout(() => toast.remove(), 200);
    }, 3400);
  }

  function loadCart() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.cart) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveCart() {
    localStorage.setItem(STORAGE_KEYS.cart, JSON.stringify(state.cart));
    updateCartBadge();
  }

  async function apiRequest(endpoint, options = {}) {
    const headers = {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    };

    if (state.token) {
      headers.Authorization = `Bearer ${state.token}`;
    }

    let response;
    try {
      response = await fetch(`${API_BASE_URL}${endpoint}`, {
        ...options,
        headers
      });
    } catch {
      throw new Error(
        'Cannot connect to the backend server. Make sure the Express server is running on port 5000.'
      );
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data.error || `Request failed (${response.status}).`);
      err.status = response.status;
      throw err;
    }

    return data;
  }

  // ---------------------------------------------------------------------------
  // Navigation & View Routing
  // ---------------------------------------------------------------------------
  function navigateTo(view) {
    const validViews = ['home', 'cart', 'confirmation', 'orders', 'admin'];
    state.view = validViews.includes(view) ? view : 'home';

    document.querySelectorAll('.view').forEach((el) => {
      const isTarget = el.id === `view-${state.view}`;
      el.hidden = !isTarget;
      el.classList.toggle('is-active', isTarget);
    });

    document.querySelectorAll('.nav-link').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.view === state.view);
    });

    document.querySelectorAll('.mobile-nav__link').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.view === state.view);
    });

    closeMobileMenu();
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (state.view === 'home') {
      renderFoodGrid();
    } else if (state.view === 'cart') {
      renderCartView();
    } else if (state.view === 'orders') {
      loadAndRenderMyOrders();
    } else if (state.view === 'admin') {
      renderAdminView();
    }
  }

  function closeMobileMenu() {
    const menu = document.getElementById('mobile-nav');
    const toggle = document.getElementById('mobile-menu-toggle');
    if (menu) menu.hidden = true;
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  }

  // ---------------------------------------------------------------------------
  // Authentication UI & Actions
  // ---------------------------------------------------------------------------
  function renderAuthNav() {
    const slot = document.getElementById('auth-nav-slot');
    const mobileSlot = document.getElementById('mobile-auth-slot');

    if (state.user) {
      const roleLabel = state.user.role === 'admin' ? 'Admin' : 'Customer';
      slot.innerHTML = `
        <div class="user-pill">
          <span class="user-pill__name" title="${escapeHtml(state.user.email)}">${escapeHtml(state.user.name)}</span>
          <span class="user-pill__role">${escapeHtml(roleLabel)}</span>
          <button type="button" class="user-pill__logout" id="btn-logout">Logout</button>
        </div>
      `;
      mobileSlot.innerHTML = `
        <div style="font-size:0.86rem;color:var(--ink-600);padding:0 4px;">
          Signed in as <strong>${escapeHtml(state.user.name)}</strong> (${escapeHtml(roleLabel)})
        </div>
        <button type="button" class="btn btn--outline btn--sm" id="btn-mobile-logout">Logout</button>
      `;
      document.getElementById('btn-logout')?.addEventListener('click', handleLogout);
      document.getElementById('btn-mobile-logout')?.addEventListener('click', handleLogout);
    } else {
      slot.innerHTML = `
        <button type="button" class="btn btn--primary btn--sm" id="btn-open-auth">Sign In</button>
      `;
      mobileSlot.innerHTML = `
        <button type="button" class="btn btn--primary btn--sm" id="btn-mobile-auth">Sign In / Register</button>
      `;
      document.getElementById('btn-open-auth')?.addEventListener('click', () => openAuthModal('login'));
      document.getElementById('btn-mobile-auth')?.addEventListener('click', () => {
        closeMobileMenu();
        openAuthModal('login');
      });
    }
  }

  function openAuthModal(tab = 'login', afterAuthView = null) {
    state.postAuthView = afterAuthView;
    const modal = document.getElementById('auth-modal');
    modal.hidden = false;
    switchAuthTab(tab);
  }

  function closeAuthModal() {
    document.getElementById('auth-modal').hidden = true;
    state.postAuthView = null;
  }

  function switchAuthTab(tab) {
    const isLogin = tab === 'login';
    document.getElementById('tab-login').classList.toggle('is-active', isLogin);
    document.getElementById('tab-login').setAttribute('aria-selected', String(isLogin));
    document.getElementById('tab-register').classList.toggle('is-active', !isLogin);
    document.getElementById('tab-register').setAttribute('aria-selected', String(!isLogin));

    document.getElementById('login-form').hidden = !isLogin;
    document.getElementById('register-form').hidden = isLogin;
    document.getElementById('auth-modal-title').textContent = isLogin
      ? 'Welcome back to BiteBox'
      : 'Create your customer account';
  }

  function setSession(token, user) {
    state.token = token;
    state.user = user;
    localStorage.setItem(STORAGE_KEYS.token, token);
    renderAuthNav();
  }

  function clearSession() {
    state.token = '';
    state.user = null;
    state.customerOrders = [];
    state.adminOrders = [];
    state.adminCustomers = [];
    localStorage.removeItem(STORAGE_KEYS.token);
    renderAuthNav();
  }

  function handleLogout() {
    clearSession();
    showToast('You have been logged out.', 'info');
    if (state.view === 'admin' || state.view === 'orders') {
      navigateTo('home');
    } else if (state.view === 'cart') {
      renderCartView();
    }
  }

  async function restoreSession() {
    if (!state.token) {
      renderAuthNav();
      return;
    }
    try {
      const data = await apiRequest('/auth/me');
      state.user = data.user;
    } catch {
      clearSession();
    }
    renderAuthNav();
  }

  async function handleLoginSubmit(event) {
    event.preventDefault();
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const btn = document.getElementById('btn-login-submit');

    if (!email || !password) {
      showToast('Please enter both email and password.', 'error');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Signing in...';
    try {
      const data = await apiRequest('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });
      setSession(data.token, data.user);
      event.target.reset();
      const target = state.postAuthView || (data.user.role === 'admin' ? 'admin' : state.view);
      closeAuthModal();
      showToast(`Welcome back, ${data.user.name}!`, 'success');
      navigateTo(target);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign In';
    }
  }

  async function handleRegisterSubmit(event) {
    event.preventDefault();
    const name = document.getElementById('register-name').value.trim();
    const email = document.getElementById('register-email').value.trim();
    const password = document.getElementById('register-password').value;
    const btn = document.getElementById('btn-register-submit');

    if (name.length < 2) {
      showToast('Please enter your full name.', 'error');
      return;
    }
    if (!email) {
      showToast('Please enter a valid email address.', 'error');
      return;
    }
    if (password.length < 6) {
      showToast('Password must be at least 6 characters long.', 'error');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Creating account...';
    try {
      const data = await apiRequest('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password })
      });
      setSession(data.token, data.user);
      event.target.reset();
      const target = state.postAuthView || state.view;
      closeAuthModal();
      showToast(`Account created! Welcome, ${data.user.name}.`, 'success');
      navigateTo(target);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Create Customer Account';
    }
  }

  async function handleAdminLoginSubmit(event) {
    event.preventDefault();
    const email = document.getElementById('admin-email').value.trim();
    const password = document.getElementById('admin-password').value;
    const btn = document.getElementById('btn-admin-login-submit');

    if (!email || !password) {
      showToast('Enter admin email and password.', 'error');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Verifying...';
    try {
      const data = await apiRequest('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });

      if (data.user.role !== 'admin') {
        showToast('This account does not have admin privileges.', 'error');
        return;
      }

      setSession(data.token, data.user);
      event.target.reset();
      showToast('Signed in to Admin Dashboard.', 'success');
      renderAdminView();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign In to Dashboard';
    }
  }

  // ---------------------------------------------------------------------------
  // Food Catalog (Load, Filter, Search, Render)
  // ---------------------------------------------------------------------------
  function renderFoodSkeletons() {
    const grid = document.getElementById('food-grid');
    grid.innerHTML = Array.from({ length: 6 })
      .map(
        () => `
        <div class="skeleton-card" aria-hidden="true">
          <div class="skeleton-shimmer"></div>
        </div>`
      )
      .join('');
  }

  async function fetchFoodItems() {
    renderFoodSkeletons();
    try {
      const data = await apiRequest('/food');
      state.foodItems = Array.isArray(data.items) ? data.items : [];
      const uniqueCategories = Array.from(
        new Set(state.foodItems.map((item) => item.category).filter(Boolean))
      );
      state.allCategories = ['All', ...uniqueCategories];
      if (!state.allCategories.includes(state.activeCategory)) {
        state.activeCategory = 'All';
      }
      renderCategories();
      renderFoodGrid();
      syncCartWithMenu();
    } catch (err) {
      document.getElementById('food-grid').innerHTML = '';
      document.getElementById('food-empty-state').hidden = false;
      document.querySelector('#food-empty-state h3').textContent = 'Unable to load menu';
      document.querySelector('#food-empty-state p').textContent = err.message;
      showToast(err.message, 'error');
    }
  }

  function syncCartWithMenu() {
    // Keep cart item snapshots fresh against server menu prices & availability
    const byId = new Map(state.foodItems.map((item) => [item.foodId, item]));
    let changed = false;
    state.cart = state.cart
      .filter((entry) => {
        const exists = byId.has(entry.foodId);
        if (!exists) changed = true;
        return exists;
      })
      .map((entry) => {
        const fresh = byId.get(entry.foodId);
        if (fresh.price !== entry.price || fresh.name !== entry.name || fresh.image !== entry.image) {
          changed = true;
        }
        return {
          foodId: fresh.foodId,
          name: fresh.name,
          restaurant: fresh.restaurant || 'BiteBox Kitchen',
          price: fresh.price,
          image: fresh.image,
          quantity: entry.quantity
        };
      });
    if (changed) {
      saveCart();
    } else {
      updateCartBadge();
    }
  }

  function renderCategories() {
    const bar = document.getElementById('category-bar');
    bar.innerHTML = state.allCategories
      .map(
        (cat) => `
        <button
          type="button"
          class="category-pill ${state.activeCategory === cat ? 'is-active' : ''}"
          data-category="${escapeHtml(cat)}"
          role="tab"
          aria-selected="${state.activeCategory === cat}"
        >
          ${escapeHtml(cat)}
        </button>`
      )
      .join('');

    bar.querySelectorAll('.category-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeCategory = btn.dataset.category;
        renderCategories();
        renderFoodGrid();
      });
    });
  }

  function getFilteredFood() {
    const query = state.searchQuery.trim().toLowerCase();
    return state.foodItems.filter((item) => {
      const matchesCat =
        state.activeCategory === 'All' || item.category === state.activeCategory;
      if (!matchesCat) return false;
      if (!query) return true;
      return (
        String(item.name).toLowerCase().includes(query) ||
        String(item.description).toLowerCase().includes(query) ||
        String(item.category).toLowerCase().includes(query) ||
        String(item.restaurant || '').toLowerCase().includes(query)
      );
    });
  }

  function getCartQuantity(foodId) {
    const found = state.cart.find((item) => item.foodId === foodId);
    return found ? found.quantity : 0;
  }

  function renderFoodGrid() {
    const grid = document.getElementById('food-grid');
    const emptyState = document.getElementById('food-empty-state');
    const meta = document.getElementById('menu-results-meta');
    const clearBtn = document.getElementById('btn-clear-filters');

    const filtered = getFilteredFood();
    const hasFilter = state.activeCategory !== 'All' || state.searchQuery.trim() !== '';
    clearBtn.hidden = !hasFilter;

    if (hasFilter) {
      meta.textContent = `Showing ${filtered.length} ${filtered.length === 1 ? 'dish' : 'dishes'}${
        state.activeCategory !== 'All' ? ` in ${state.activeCategory}` : ''
      }${state.searchQuery.trim() ? ` for "${state.searchQuery.trim()}"` : ''}`;
    } else {
      meta.textContent = `Showing ${filtered.length} freshly prepared ${filtered.length === 1 ? 'dish' : 'dishes'}`;
    }

    if (filtered.length === 0) {
      grid.innerHTML = '';
      emptyState.hidden = false;
      document.querySelector('#food-empty-state h3').textContent = 'No dishes match your search';
      document.querySelector('#food-empty-state p').textContent =
        'Try another keyword or reset your category filter to browse the full menu.';
      return;
    }

    emptyState.hidden = true;
    grid.innerHTML = filtered
      .map((item) => {
        const qty = getCartQuantity(item.foodId);
        const available = item.available !== false;
        const imgSrc = safeImageUrl(item.image);
        const rating = Number(item.rating || 4.7).toFixed(1);
        const prepTime = item.prepTime || '20-25 min';

        const actionHtml = !available
          ? `<button type="button" class="btn btn--outline btn--sm" disabled>Unavailable</button>`
          : qty > 0
            ? `
              <div class="qty-stepper" aria-label="Quantity for ${escapeHtml(item.name)}">
                <button type="button" class="qty-stepper__btn" data-cart-dec="${escapeHtml(item.foodId)}" aria-label="Decrease quantity">−</button>
                <span class="qty-stepper__val">${qty}</span>
                <button type="button" class="qty-stepper__btn" data-cart-inc="${escapeHtml(item.foodId)}" aria-label="Increase quantity">+</button>
              </div>`
            : `<button type="button" class="btn btn--primary btn--sm" data-cart-add="${escapeHtml(item.foodId)}">+ Add to Cart</button>`;

        return `
          <article class="food-card ${available ? '' : 'is-unavailable'}">
            <div class="food-card__media">
              <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(item.name)}" class="food-card__image" loading="lazy" />
              <div class="food-card__badges">
                <span class="chip chip--light"><span class="chip--star">★</span> ${escapeHtml(rating)}</span>
                <span class="chip chip--dark">${escapeHtml(prepTime)}</span>
              </div>
              ${available ? '' : '<div class="food-card__soldout"><span>Currently Sold Out</span></div>'}
            </div>
            <div class="food-card__body">
              <div class="food-card__meta">
                <span class="food-card__restaurant">${escapeHtml(item.restaurant || 'BiteBox Kitchen')}</span>
                <span class="food-card__category">${escapeHtml(item.category)}</span>
              </div>
              <h3 class="food-card__title">${escapeHtml(item.name)}</h3>
              <p class="food-card__desc">${escapeHtml(item.description)}</p>
              <div class="food-card__footer">
                <span class="food-card__price">${formatMoney(item.price)}</span>
                ${actionHtml}
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    grid.querySelectorAll('[data-cart-add]').forEach((btn) => {
      btn.addEventListener('click', () => addToCart(btn.dataset.cartAdd));
    });
    grid.querySelectorAll('[data-cart-inc]').forEach((btn) => {
      btn.addEventListener('click', () => updateCartItemQuantity(btn.dataset.cartInc, 1));
    });
    grid.querySelectorAll('[data-cart-dec]').forEach((btn) => {
      btn.addEventListener('click', () => updateCartItemQuantity(btn.dataset.cartDec, -1));
    });
  }

  function clearFilters() {
    state.activeCategory = 'All';
    state.searchQuery = '';
    document.getElementById('food-search-input').value = '';
    if (state.foodItems.length === 0) {
      fetchFoodItems();
      return;
    }
    renderCategories();
    renderFoodGrid();
  }

  // ---------------------------------------------------------------------------
  // Cart Operations
  // ---------------------------------------------------------------------------
  function updateCartBadge() {
    const count = state.cart.reduce((sum, item) => sum + item.quantity, 0);
    document.getElementById('cart-badge').textContent = String(count);
    const mobileCount = document.getElementById('mobile-cart-count');
    if (mobileCount) mobileCount.textContent = String(count);
  }

  function addToCart(foodId) {
    const food = state.foodItems.find((item) => item.foodId === foodId);
    if (!food || food.available === false) {
      showToast('This dish is currently unavailable.', 'error');
      return;
    }

    const existing = state.cart.find((item) => item.foodId === foodId);
    if (existing) {
      existing.quantity += 1;
    } else {
      state.cart.push({
        foodId: food.foodId,
        name: food.name,
        restaurant: food.restaurant || 'BiteBox Kitchen',
        price: food.price,
        image: food.image,
        quantity: 1
      });
    }

    saveCart();
    renderFoodGrid();
    showToast(`Added "${food.name}" to your cart.`, 'success');
  }

  function updateCartItemQuantity(foodId, delta) {
    const idx = state.cart.findIndex((item) => item.foodId === foodId);
    if (idx === -1) return;

    const nextQty = state.cart[idx].quantity + delta;
    if (nextQty <= 0) {
      const removedName = state.cart[idx].name;
      state.cart.splice(idx, 1);
      showToast(`Removed "${removedName}" from cart.`, 'info');
    } else if (nextQty <= 50) {
      state.cart[idx].quantity = nextQty;
    }

    saveCart();
    if (state.view === 'home') renderFoodGrid();
    if (state.view === 'cart') renderCartView();
  }

  function removeFromCart(foodId) {
    const idx = state.cart.findIndex((item) => item.foodId === foodId);
    if (idx === -1) return;
    const name = state.cart[idx].name;
    state.cart.splice(idx, 1);
    saveCart();
    renderCartView();
    showToast(`Removed "${name}" from cart.`, 'info');
  }

  function clearCart() {
    state.cart = [];
    saveCart();
    renderCartView();
    showToast('Cart cleared.', 'info');
  }

  function renderCartView() {
    const emptyEl = document.getElementById('cart-empty');
    const layoutEl = document.getElementById('cart-layout');
    const clearBtn = document.getElementById('btn-clear-cart');
    const listEl = document.getElementById('cart-items-list');
    const authNotice = document.getElementById('checkout-auth-notice');
    const placeOrderBtn = document.getElementById('btn-place-order');

    if (state.cart.length === 0) {
      emptyEl.hidden = false;
      layoutEl.hidden = true;
      clearBtn.hidden = true;
      return;
    }

    emptyEl.hidden = true;
    layoutEl.hidden = false;
    clearBtn.hidden = false;

    const subtotal = state.cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const total = subtotal + DELIVERY_FEE;

    document.getElementById('cart-subtotal').textContent = formatMoney(subtotal);
    document.getElementById('cart-delivery-fee').textContent = formatMoney(DELIVERY_FEE);
    document.getElementById('cart-total').textContent = formatMoney(total);

    authNotice.hidden = Boolean(state.user);
    placeOrderBtn.textContent = state.user ? `Place Order • ${formatMoney(total)}` : 'Sign In to Place Order';

    listEl.innerHTML = state.cart
      .map(
        (item) => `
        <div class="cart-item">
          <img src="${escapeHtml(safeImageUrl(item.image))}" alt="${escapeHtml(item.name)}" class="cart-item__img" />
          <div class="cart-item__info">
            <div class="cart-item__name">${escapeHtml(item.name)}</div>
            <div class="cart-item__meta">${escapeHtml(item.restaurant)} · ${formatMoney(item.price)} each</div>
          </div>
          <div class="cart-item__controls">
            <div class="qty-stepper" aria-label="Quantity for ${escapeHtml(item.name)}">
              <button type="button" class="qty-stepper__btn" data-cart-dec="${escapeHtml(item.foodId)}" aria-label="Decrease quantity">−</button>
              <span class="qty-stepper__val">${item.quantity}</span>
              <button type="button" class="qty-stepper__btn" data-cart-inc="${escapeHtml(item.foodId)}" aria-label="Increase quantity">+</button>
            </div>
            <span class="cart-item__price">${formatMoney(item.price * item.quantity)}</span>
            <button type="button" class="cart-item__remove" data-cart-remove="${escapeHtml(item.foodId)}" aria-label="Remove ${escapeHtml(item.name)}" title="Remove item">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                <path d="M10 11v6M14 11v6" />
                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
              </svg>
            </button>
          </div>
        </div>`
      )
      .join('');

    listEl.querySelectorAll('[data-cart-inc]').forEach((btn) => {
      btn.addEventListener('click', () => updateCartItemQuantity(btn.dataset.cartInc, 1));
    });
    listEl.querySelectorAll('[data-cart-dec]').forEach((btn) => {
      btn.addEventListener('click', () => updateCartItemQuantity(btn.dataset.cartDec, -1));
    });
    listEl.querySelectorAll('[data-cart-remove]').forEach((btn) => {
      btn.addEventListener('click', () => removeFromCart(btn.dataset.cartRemove));
    });
  }

  async function handleCheckoutSubmit(event) {
    event.preventDefault();

    if (!state.user) {
      openAuthModal('login', 'cart');
      return;
    }

    if (state.cart.length === 0) {
      showToast('Your cart is empty.', 'error');
      return;
    }

    const addressInput = document.getElementById('delivery-address');
    const deliveryAddress = addressInput.value.trim();
    if (deliveryAddress.length < 10) {
      showToast('Please enter a full delivery address (at least 10 characters).', 'error');
      addressInput.focus();
      return;
    }

    const btn = document.getElementById('btn-place-order');
    btn.disabled = true;
    btn.textContent = 'Placing order...';

    try {
      const payload = {
        items: state.cart.map((item) => ({
          foodId: item.foodId,
          quantity: item.quantity
        })),
        deliveryAddress
      };
      const data = await apiRequest('/orders', {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      state.lastConfirmedOrder = data.order;
      state.cart = [];
      saveCart();
      addressInput.value = '';
      renderConfirmationView(data.order);
      showToast('Order placed successfully!', 'success');
      navigateTo('confirmation');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      renderCartView();
    }
  }

  function renderConfirmationView(order) {
    const container = document.getElementById('confirmation-content');
    if (!order) return;

    const itemSummary = order.items
      .map((item) => `${item.quantity}× ${escapeHtml(item.name)}`)
      .join(', ');

    container.innerHTML = `
      <div class="confirmation-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      </div>
      <h1>Order Confirmed!</h1>
      <p class="confirmation-card__lead">
        Thank you, ${escapeHtml(order.customerName)}. The kitchen has received your order and will begin preparing it shortly.
      </p>

      <div class="confirmation-summary">
        <div class="confirmation-summary__row">
          <span class="confirmation-summary__label">Order ID</span>
          <strong>${escapeHtml(order.orderId)}</strong>
        </div>
        <div class="confirmation-summary__row">
          <span class="confirmation-summary__label">Status</span>
          <span class="status-badge ${statusClass(order.status)}">${escapeHtml(order.status)}</span>
        </div>
        <div class="confirmation-summary__row">
          <span class="confirmation-summary__label">Items</span>
          <span>${itemSummary}</span>
        </div>
        <div class="confirmation-summary__row">
          <span class="confirmation-summary__label">Delivery Address</span>
          <span>${escapeHtml(order.deliveryAddress)}</span>
        </div>
        <div class="confirmation-summary__row">
          <span class="confirmation-summary__label">Total Amount</span>
          <strong>${formatMoney(order.totalAmount)}</strong>
        </div>
      </div>

      <div class="confirmation-actions">
        <button type="button" class="btn btn--primary" id="btn-confirm-track">Track My Orders</button>
        <button type="button" class="btn btn--outline" id="btn-confirm-home">Back to Menu</button>
      </div>
    `;

    document.getElementById('btn-confirm-track')?.addEventListener('click', () => navigateTo('orders'));
    document.getElementById('btn-confirm-home')?.addEventListener('click', () => navigateTo('home'));
  }

  // ---------------------------------------------------------------------------
  // My Orders View (Customer)
  // ---------------------------------------------------------------------------
  function buildTrackerHtml(status) {
    if (status === 'Cancelled') {
      return '<div class="cancelled-strip">This order has been cancelled.</div>';
    }
    const activeIndex = PROGRESS_STEPS.indexOf(status);
    return `
      <div class="tracker" aria-label="Order status progress">
        ${PROGRESS_STEPS.map((step, idx) => {
          const isDone = idx < activeIndex;
          const isCurrent = idx === activeIndex;
          return `
            <div class="tracker__step ${isDone ? 'is-done' : ''} ${isCurrent ? 'is-current' : ''}">
              <span class="tracker__dot">${isDone ? '✓' : ''}</span>
              <span class="tracker__label">${escapeHtml(step)}</span>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  async function loadAndRenderMyOrders() {
    const authGate = document.getElementById('orders-auth-gate');
    const emptyEl = document.getElementById('orders-empty');
    const listEl = document.getElementById('orders-list');

    if (!state.user) {
      authGate.hidden = false;
      emptyEl.hidden = true;
      listEl.innerHTML = '';
      return;
    }

    authGate.hidden = true;
    listEl.innerHTML = '<div class="empty-state"><p>Loading your orders...</p></div>';
    emptyEl.hidden = true;

    try {
      const data = await apiRequest('/orders');
      state.customerOrders = Array.isArray(data.orders) ? data.orders : [];

      if (state.customerOrders.length === 0) {
        listEl.innerHTML = '';
        emptyEl.hidden = false;
        return;
      }

      listEl.innerHTML = state.customerOrders
        .map(
          (order) => `
          <article class="order-card">
            <div class="order-card__top">
              <div>
                <div class="order-card__id">${escapeHtml(order.orderId)}</div>
                <div class="order-card__date">Placed ${escapeHtml(formatDate(order.createdAt))}</div>
              </div>
              <div class="order-card__right">
                <span class="status-badge ${statusClass(order.status)}">${escapeHtml(order.status)}</span>
                <span class="order-card__total">${formatMoney(order.totalAmount)}</span>
              </div>
            </div>

            ${buildTrackerHtml(order.status)}

            <div class="order-card__body">
              <div class="order-items-mini">
                ${order.items
                  .map(
                    (item) => `
                    <span class="order-item-chip">
                      <img src="${escapeHtml(safeImageUrl(item.image))}" alt="${escapeHtml(item.name)}" />
                      <span>${item.quantity}× ${escapeHtml(item.name)}</span>
                    </span>`
                  )
                  .join('')}
              </div>
              <div class="order-card__meta-grid">
                <div><strong>Delivery Address:</strong> ${escapeHtml(order.deliveryAddress)}</div>
                <div><strong>Last Updated:</strong> ${escapeHtml(formatDate(order.updatedAt || order.createdAt))}</div>
              </div>
            </div>
          </article>`
        )
        .join('');
    } catch (err) {
      listEl.innerHTML = '';
      showToast(err.message, 'error');
    }
  }

  // ---------------------------------------------------------------------------
  // Admin Dashboard
  // ---------------------------------------------------------------------------
  async function renderAdminView() {
    const loginScreen = document.getElementById('admin-login-screen');
    const content = document.getElementById('admin-dashboard-content');

    const isAdmin = Boolean(state.user && state.user.role === 'admin');
    loginScreen.hidden = isAdmin;
    content.hidden = !isAdmin;

    if (!isAdmin) return;
    await refreshAdminData();
  }

  async function refreshAdminData() {
    try {
      const [foodRes, ordersRes, customersRes] = await Promise.all([
        apiRequest('/food'),
        apiRequest('/orders'),
        apiRequest('/auth/customers')
      ]);

      state.foodItems = Array.isArray(foodRes.items) ? foodRes.items : [];
      state.adminOrders = Array.isArray(ordersRes.orders) ? ordersRes.orders : [];
      state.adminCustomers = Array.isArray(customersRes.customers) ? customersRes.customers : [];

      renderAdminKpis();
      renderAdminOrders();
      renderAdminFoodTable();
      renderAdminCustomersTable();
      renderCategories();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderAdminKpis() {
    const totalOrders = state.adminOrders.length;
    const pendingCount = state.adminOrders.filter((o) => o.status === 'Pending').length;
    const totalCustomers = state.adminCustomers.length;
    const totalFood = state.foodItems.length;
    const availableFood = state.foodItems.filter((f) => f.available !== false).length;
    const revenue = state.adminOrders
      .filter((o) => o.status !== 'Cancelled')
      .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);

    document.getElementById('kpi-total-orders').textContent = String(totalOrders);
    document.getElementById('kpi-pending-orders').textContent = `${pendingCount} pending`;
    document.getElementById('kpi-total-customers').textContent = String(totalCustomers);
    document.getElementById('kpi-total-food').textContent = String(totalFood);
    document.getElementById('kpi-available-food').textContent = `${availableFood} available`;
    document.getElementById('kpi-revenue').textContent = formatMoney(revenue);
  }

  function switchAdminTab(tab) {
    state.adminTab = tab;
    document.querySelectorAll('.admin-tab').forEach((btn) => {
      const active = btn.dataset.adminTab === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    ['orders', 'food', 'customers'].forEach((name) => {
      const panel = document.getElementById(`admin-panel-${name}`);
      panel.hidden = name !== tab;
      panel.classList.toggle('is-active', name === tab);
    });
  }

  function renderAdminOrders() {
    const container = document.getElementById('admin-orders-container');
    const orders =
      state.adminStatusFilter === 'All'
        ? state.adminOrders
        : state.adminOrders.filter((o) => o.status === state.adminStatusFilter);

    if (orders.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No orders found</h3>
          <p>${
            state.adminStatusFilter === 'All'
              ? 'Customer orders will appear here as soon as they are placed.'
              : `No orders currently have status "${escapeHtml(state.adminStatusFilter)}".`
          }</p>
        </div>
      `;
      return;
    }

    container.innerHTML = orders
      .map(
        (order) => `
        <article class="order-card">
          <div class="order-card__top">
            <div>
              <div class="order-card__id">${escapeHtml(order.orderId)}</div>
              <div class="order-card__date">${escapeHtml(formatDate(order.createdAt))}</div>
            </div>
            <div class="order-card__right">
              <span class="status-badge ${statusClass(order.status)}">${escapeHtml(order.status)}</span>
              <span class="order-card__total">${formatMoney(order.totalAmount)}</span>
              <select
                class="admin-status-select"
                data-order-status="${escapeHtml(order.orderId)}"
                aria-label="Update status for order ${escapeHtml(order.orderId)}"
              >
                ${ORDER_STATUSES.map(
                  (status) =>
                    `<option value="${escapeHtml(status)}" ${
                      order.status === status ? 'selected' : ''
                    }>${escapeHtml(status)}</option>`
                ).join('')}
              </select>
            </div>
          </div>

          <div class="order-card__body">
            <div class="order-items-mini">
              ${order.items
                .map(
                  (item) => `
                  <span class="order-item-chip">
                    <img src="${escapeHtml(safeImageUrl(item.image))}" alt="${escapeHtml(item.name)}" />
                    <span>${item.quantity}× ${escapeHtml(item.name)} (${formatMoney(item.lineTotal || item.price * item.quantity)})</span>
                  </span>`
                )
                .join('')}
            </div>

            <div class="order-card__meta-grid">
              <div><strong>Customer:</strong> ${escapeHtml(order.customerName || 'Customer')} (${escapeHtml(order.customerEmail || order.customerId)})</div>
              <div><strong>Delivery Address:</strong> ${escapeHtml(order.deliveryAddress)}</div>
            </div>
          </div>
        </article>`
      )
      .join('');

    container.querySelectorAll('[data-order-status]').forEach((select) => {
      select.addEventListener('change', (e) => {
        updateOrderStatus(select.dataset.orderStatus, e.target.value);
      });
    });
  }

  async function updateOrderStatus(orderId, status) {
    try {
      const data = await apiRequest(`/orders/${encodeURIComponent(orderId)}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status })
      });
      const idx = state.adminOrders.findIndex((o) => o.orderId === orderId);
      if (idx !== -1) state.adminOrders[idx] = data.order;
      renderAdminKpis();
      renderAdminOrders();
      showToast(`Order ${orderId} updated to "${status}".`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
      renderAdminOrders();
    }
  }

  function renderAdminFoodTable() {
    const tbody = document.getElementById('admin-food-tbody');
    const q = state.adminFoodSearch.trim().toLowerCase();
    const items = state.foodItems.filter((item) => {
      if (!q) return true;
      return (
        String(item.name).toLowerCase().includes(q) ||
        String(item.category).toLowerCase().includes(q) ||
        String(item.restaurant || '').toLowerCase().includes(q)
      );
    });

    if (items.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="5" style="text-align:center;color:var(--ink-500);padding:28px;">No food items match your search.</td></tr>';
      return;
    }

    tbody.innerHTML = items
      .map(
        (item) => `
        <tr>
          <td>
            <div class="table-dish">
              <img src="${escapeHtml(safeImageUrl(item.image))}" alt="${escapeHtml(item.name)}" />
              <div>
                <div class="table-dish__name">${escapeHtml(item.name)}</div>
                <div class="table-dish__sub">${escapeHtml(item.restaurant || 'BiteBox Kitchen')} · ${escapeHtml(item.foodId)}</div>
              </div>
            </div>
          </td>
          <td>${escapeHtml(item.category)}</td>
          <td><strong>${formatMoney(item.price)}</strong></td>
          <td>
            <span class="status-badge ${item.available !== false ? 'status-badge--delivered' : 'status-badge--cancelled'}">
              ${item.available !== false ? 'Available' : 'Sold Out'}
            </span>
          </td>
          <td class="text-right">
            <div class="table-actions">
              <button type="button" class="btn btn--outline btn--sm" data-edit-food="${escapeHtml(item.foodId)}">Edit</button>
              <button type="button" class="btn btn--danger-ghost btn--sm" data-delete-food="${escapeHtml(item.foodId)}">Delete</button>
            </div>
          </td>
        </tr>`
      )
      .join('');

    tbody.querySelectorAll('[data-edit-food]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.foodItems.find((f) => f.foodId === btn.dataset.editFood);
        if (item) openFoodModal(item);
      });
    });

    tbody.querySelectorAll('[data-delete-food]').forEach((btn) => {
      btn.addEventListener('click', () => openDeleteConfirm(btn.dataset.deleteFood));
    });
  }

  function renderAdminCustomersTable() {
    const tbody = document.getElementById('admin-customers-tbody');
    if (state.adminCustomers.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="5" style="text-align:center;color:var(--ink-500);padding:28px;">No registered customers yet.</td></tr>';
      return;
    }

    tbody.innerHTML = state.adminCustomers
      .map(
        (cust) => `
        <tr>
          <td><strong>${escapeHtml(cust.name)}</strong></td>
          <td>${escapeHtml(cust.email)}</td>
          <td>${escapeHtml(formatDate(cust.createdAt))}</td>
          <td>${cust.orderCount || 0}</td>
          <td class="text-right"><strong>${formatMoney(cust.totalSpent || 0)}</strong></td>
        </tr>`
      )
      .join('');
  }

  // ---------------------------------------------------------------------------
  // Add / Edit / Delete Food Modals
  // ---------------------------------------------------------------------------
  function openFoodModal(item = null) {
    const modal = document.getElementById('food-modal');
    const isEdit = Boolean(item);

    document.getElementById('food-modal-title').textContent = isEdit
      ? 'Edit Food Item'
      : 'Add New Food Item';
    document.getElementById('food-edit-id').value = isEdit ? item.foodId : '';
    document.getElementById('food-name').value = isEdit ? item.name : '';
    document.getElementById('food-restaurant').value = isEdit ? item.restaurant || '' : '';
    document.getElementById('food-category').value = isEdit ? item.category : '';
    document.getElementById('food-price').value = isEdit ? item.price : '';
    document.getElementById('food-prep-time').value = isEdit ? item.prepTime || '' : '20-25 min';
    document.getElementById('food-description').value = isEdit ? item.description : '';
    document.getElementById('food-image').value = isEdit
      ? item.image
      : 'src/images/margherita-pizza.jpg';
    document.getElementById('food-available').checked = isEdit ? item.available !== false : true;

    const presetSelect = document.getElementById('food-image-preset');
    presetSelect.value = Array.from(presetSelect.options).some(
      (opt) => opt.value === document.getElementById('food-image').value
    )
      ? document.getElementById('food-image').value
      : '';

    updateImagePreview();
    modal.hidden = false;
  }

  function closeFoodModal() {
    document.getElementById('food-modal').hidden = true;
  }

  function updateImagePreview() {
    const raw = document.getElementById('food-image').value.trim();
    document.getElementById('food-image-preview').src = safeImageUrl(raw);
  }

  async function handleSaveFood(event) {
    event.preventDefault();
    const editId = document.getElementById('food-edit-id').value.trim();
    const payload = {
      name: document.getElementById('food-name').value.trim(),
      restaurant: document.getElementById('food-restaurant').value.trim() || 'BiteBox Kitchen',
      category: document.getElementById('food-category').value.trim(),
      price: Number(document.getElementById('food-price').value),
      prepTime: document.getElementById('food-prep-time').value.trim() || '20-25 min',
      description: document.getElementById('food-description').value.trim(),
      image: document.getElementById('food-image').value.trim(),
      available: document.getElementById('food-available').checked
    };

    const btn = document.getElementById('btn-save-food');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
      if (editId) {
        await apiRequest(`/food/${encodeURIComponent(editId)}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        showToast('Food item updated successfully!', 'success');
      } else {
        await apiRequest('/food', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        showToast('New food item added to the menu!', 'success');
      }
      closeFoodModal();
      await refreshAdminData();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save Food Item';
    }
  }

  function openDeleteConfirm(foodId) {
    const item = state.foodItems.find((f) => f.foodId === foodId);
    if (!item) return;
    state.pendingDeleteFoodId = foodId;
    document.getElementById('confirm-modal-text').textContent =
      `Are you sure you want to permanently delete "${item.name}" from the menu?`;
    document.getElementById('confirm-modal').hidden = false;
  }

  function closeDeleteConfirm() {
    state.pendingDeleteFoodId = null;
    document.getElementById('confirm-modal').hidden = true;
  }

  async function confirmDeleteFood() {
    const foodId = state.pendingDeleteFoodId;
    if (!foodId) return;
    const btn = document.getElementById('btn-confirm-ok');
    btn.disabled = true;
    try {
      await apiRequest(`/food/${encodeURIComponent(foodId)}`, { method: 'DELETE' });
      closeDeleteConfirm();
      showToast('Food item deleted.', 'success');
      await refreshAdminData();
      syncCartWithMenu();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Event Binding & App Bootstrap
  // ---------------------------------------------------------------------------
  function bindEvents() {
    // View navigation links/buttons
    document.querySelectorAll('[data-view]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        navigateTo(el.dataset.view);
      });
    });

    // Mobile drawer toggle
    document.getElementById('mobile-menu-toggle').addEventListener('click', () => {
      const menu = document.getElementById('mobile-nav');
      const toggle = document.getElementById('mobile-menu-toggle');
      const willOpen = menu.hidden;
      menu.hidden = !willOpen;
      toggle.setAttribute('aria-expanded', String(willOpen));
    });

    // Search form & live filtering
    const searchInput = document.getElementById('food-search-input');
    searchInput.addEventListener('input', () => {
      state.searchQuery = searchInput.value;
      renderFoodGrid();
    });
    document.getElementById('hero-search-form').addEventListener('submit', (e) => {
      e.preventDefault();
      state.searchQuery = searchInput.value;
      renderFoodGrid();
      document.getElementById('menu-heading').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    document.getElementById('btn-clear-filters').addEventListener('click', clearFilters);
    document.getElementById('btn-empty-reset').addEventListener('click', clearFilters);

    // Cart & Checkout
    document.getElementById('btn-clear-cart').addEventListener('click', clearCart);
    document.getElementById('checkout-form').addEventListener('submit', handleCheckoutSubmit);
    document.getElementById('btn-checkout-signin').addEventListener('click', () =>
      openAuthModal('login', 'cart')
    );

    // My Orders
    document.getElementById('btn-orders-signin').addEventListener('click', () =>
      openAuthModal('login', 'orders')
    );
    document.getElementById('btn-refresh-orders').addEventListener('click', () => {
      loadAndRenderMyOrders();
      showToast('Order status refreshed.', 'info');
    });

    // Customer Auth Modal
    document.getElementById('btn-close-auth-modal').addEventListener('click', closeAuthModal);
    document.getElementById('auth-modal').addEventListener('click', (e) => {
      if (e.target.id === 'auth-modal') closeAuthModal();
    });
    document.getElementById('tab-login').addEventListener('click', () => switchAuthTab('login'));
    document.getElementById('tab-register').addEventListener('click', () => switchAuthTab('register'));
    document.getElementById('login-form').addEventListener('submit', handleLoginSubmit);
    document.getElementById('register-form').addEventListener('submit', handleRegisterSubmit);

    // Admin Login & Dashboard
    document.getElementById('admin-login-form').addEventListener('submit', handleAdminLoginSubmit);
    document.getElementById('btn-admin-refresh').addEventListener('click', () => {
      refreshAdminData();
      showToast('Dashboard refreshed.', 'info');
    });
    document.getElementById('btn-open-add-food').addEventListener('click', () => openFoodModal());
    document.querySelectorAll('.admin-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchAdminTab(btn.dataset.adminTab));
    });
    document.getElementById('admin-order-status-filter').addEventListener('change', (e) => {
      state.adminStatusFilter = e.target.value;
      renderAdminOrders();
    });
    document.getElementById('admin-food-search').addEventListener('input', (e) => {
      state.adminFoodSearch = e.target.value;
      renderAdminFoodTable();
    });

    // Food Modal
    document.getElementById('btn-close-food-modal').addEventListener('click', closeFoodModal);
    document.getElementById('btn-cancel-food-modal').addEventListener('click', closeFoodModal);
    document.getElementById('food-modal').addEventListener('click', (e) => {
      if (e.target.id === 'food-modal') closeFoodModal();
    });
    document.getElementById('food-image-preset').addEventListener('change', (e) => {
      if (e.target.value) {
        document.getElementById('food-image').value = e.target.value;
        updateImagePreview();
      }
    });
    document.getElementById('food-image').addEventListener('input', updateImagePreview);
    document.getElementById('food-form').addEventListener('submit', handleSaveFood);

    // Delete Confirm Modal
    document.getElementById('btn-confirm-cancel').addEventListener('click', closeDeleteConfirm);
    document.getElementById('confirm-modal').addEventListener('click', (e) => {
      if (e.target.id === 'confirm-modal') closeDeleteConfirm();
    });
    document.getElementById('btn-confirm-ok').addEventListener('click', confirmDeleteFood);

    // Keyboard Escape closes open modals
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeAuthModal();
        closeFoodModal();
        closeDeleteConfirm();
      }
    });
  }

  async function init() {
    bindEvents();
    updateCartBadge();
    await restoreSession();
    await fetchFoodItems();
  }

  init();
})();
