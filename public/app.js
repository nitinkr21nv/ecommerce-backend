/* Copper E-Commerce Storefront & Admin Console */
const state = {
  token: localStorage.getItem('copper_token') || null,
  user: null,
  activeView: 'store', // store | product | cart | checkout | order-success | orders | wishlist | profile | dashboard | products | admin-orders | customers | coupons | inventory
  selectedProductId: null,
  selectedProductDetail: null,
  lastPlacedOrder: null,
  selectedAddressText: '',
  selectedPaymentMethod: 'UPI',
  pendingAfterAuth: null, // { action, id }
  products: [],
  categories: [],
  brands: [],
  pagination: { total: 0, page: 1, limit: 24, total_pages: 1 },
  filters: {
    search: '',
    category: 'all',
    brand: 'all',
    minRating: '',
    minPrice: '',
    maxPrice: '',
    sort: 'newest',
    inStock: false,
    page: 1,
  },
  cart: null,
  wishlistIds: new Set(),
  wishlistItems: [],
  couponsActive: [],
  myOrders: [],
  adminDashboard: null,
  adminOrders: [],
  adminOrderStatusFilter: 'All',
  adminOrderSearch: '',
  adminCustomers: [],
  adminCoupons: [],
  inventoryLogs: [],
};

const $ = (id) => document.getElementById(id);

function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatINR(num) {
  return '₹' + Number(num || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function discountPct(price, mrp) {
  if (!mrp || mrp <= price) return 0;
  return Math.round(((mrp - price) / mrp) * 100);
}

function toast(message, type = 'info') {
  const container = $('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const res = await fetch(path, { ...options, headers });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detailMsg = Array.isArray(json.details)
      ? json.details.map((d) => `${d.field}: ${d.message}`).join(', ')
      : '';
    throw new Error(detailMsg || json.message || `Request failed (${res.status})`);
  }
  return json;
}

function statusBadge(status) {
  const map = {
    Pending: 'badge-pending',
    Processing: 'badge-processing',
    Shipped: 'badge-shipped',
    Delivered: 'badge-delivered',
    Cancelled: 'badge-cancelled',
    Low: 'badge-low',
    'Out of Stock': 'badge-low',
    Medium: 'badge-medium',
    'In Stock': 'badge-ok',
  };
  return `<span class="badge ${map[status] || 'badge-ok'}">${esc(status)}</span>`;
}

function openModal(title, html) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = html;
  $('modalBackdrop').classList.remove('hidden');
}

function closeModal() {
  $('modalBackdrop').classList.add('hidden');
}

function isAdminView(view) {
  return ['dashboard', 'products', 'admin-orders', 'customers', 'coupons', 'inventory'].includes(view);
}

async function refreshSession() {
  if (!state.token) {
    state.user = null;
    state.cart = null;
    state.wishlistIds = new Set();
    state.wishlistItems = [];
    updateChrome();
    return;
  }

  try {
    const res = await api('/api/auth/me');
    state.user = res.data.user;
    if (!state.selectedAddressText) {
      state.selectedAddressText = getDefaultAddressText(state.user);
    }
    await Promise.all([loadCart(), loadWishlist()]);
  } catch {
    state.token = null;
    state.user = null;
    localStorage.removeItem('copper_token');
  }
  updateChrome();
}

function getDefaultAddressText(user) {
  if (!user) return '';
  if (user.saved_addresses && user.saved_addresses.length > 0) {
    const a = user.saved_addresses[0];
    return [a.full_name, a.line1, a.city, a.pincode].filter(Boolean).join(', ') + (a.phone ? ` (${a.phone})` : '');
  }
  return user.shipping_address || '';
}

async function loadProducts() {
  const params = new URLSearchParams();
  if (state.filters.search) params.set('search', state.filters.search);
  if (state.filters.category && state.filters.category !== 'all') {
    params.set('category', state.filters.category);
  }
  if (state.filters.brand && state.filters.brand !== 'all') {
    params.set('brand', state.filters.brand);
  }
  if (state.filters.minRating !== '') params.set('minRating', state.filters.minRating);
  if (state.filters.minPrice !== '') params.set('minPrice', state.filters.minPrice);
  if (state.filters.maxPrice !== '') params.set('maxPrice', state.filters.maxPrice);
  if (state.filters.inStock) params.set('inStock', 'true');
  params.set('sort', state.filters.sort);
  params.set('page', String(state.filters.page || 1));
  params.set('limit', state.activeView === 'products' ? '100' : '24');

  const res = await api(`/api/products?${params.toString()}`);
  state.products = res.data.products;
  state.categories = res.meta?.filters?.categories || [];
  state.brands = res.meta?.filters?.brands || [];
  state.pagination = res.meta?.pagination || { total: state.products.length, page: 1, limit: 24, total_pages: 1 };
}

async function loadCouponsActive() {
  const res = await api('/api/coupons/active');
  state.couponsActive = res.data.coupons || [];
}

async function loadCart() {
  if (!state.token) {
    state.cart = null;
    updateBadges();
    return;
  }
  const res = await api('/api/cart');
  state.cart = res.data.cart;
  updateBadges();
}

async function loadWishlist() {
  if (!state.token) {
    state.wishlistIds = new Set();
    state.wishlistItems = [];
    updateBadges();
    return;
  }
  const res = await api('/api/wishlist');
  state.wishlistItems = res.data.items;
  state.wishlistIds = new Set(res.data.items.map((i) => i.product_id));
  updateBadges();
}

function updateBadges() {
  $('navCartCount').textContent = state.cart ? state.cart.total_quantity : 0;
  $('navWishCount').textContent = state.wishlistIds.size;
  $('dropdownWishCount').textContent = state.wishlistIds.size;
}

function updateChrome() {
  const u = state.user;
  if (u) {
    const firstName = u.name.split(' ')[0];
    const initials = u.name
      .split(' ')
      .map((s) => s[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
    $('navUserAvatar').textContent = initials || 'U';
    $('navUserLabel').textContent = firstName;
    $('dropdownUserName').textContent = u.name;
    $('dropdownUserEmail').textContent = u.email;
    $('adminAvatar').textContent = initials || 'SH';
    $('adminUserName').textContent = u.name;
    if ($('adminTopAvatar')) $('adminTopAvatar').textContent = initials?.[0] || 'S';
    if ($('adminTopName')) $('adminTopName').textContent = u.name;

    if (u.role === 'admin') {
      $('btnOpenAdminPortal').textContent = 'Admin Dashboard';
      $('dropdownAdminBtn').classList.remove('hidden');
    } else {
      $('btnOpenAdminPortal').textContent = 'Admin Portal';
      $('dropdownAdminBtn').classList.add('hidden');
    }
  } else {
    $('navUserAvatar').textContent = 'G';
    $('navUserLabel').textContent = 'Login / Sign Up';
    $('dropdownUserName').textContent = 'Guest';
    $('dropdownUserEmail').textContent = 'Sign in to shop';
    $('btnOpenAdminPortal').textContent = 'Admin Portal';
    $('dropdownAdminBtn').classList.add('hidden');
  }
  updateBadges();
}

function renderCategoryStrip() {
  const cats = ['all', ...state.categories];
  $('categoryStrip').innerHTML = cats
    .map(
      (cat) => `
      <button class="cat-tab ${state.filters.category.toLowerCase() === cat.toLowerCase() ? 'active' : ''}"
              data-action="filter-cat" data-cat="${esc(cat)}">
        ${cat === 'all' ? 'All Products' : esc(cat)}
      </button>`
    )
    .join('');
}

function renderAdminSidebarNav() {
  const groups = [
    {
      label: 'Overview',
      items: [{ id: 'dashboard', label: 'Dashboard' }],
    },
    {
      label: 'Catalog',
      items: [
        { id: 'inventory', label: 'Inventory' },
        { id: 'products', label: 'Products' },
      ],
    },
    {
      label: 'Commerce',
      items: [
        { id: 'admin-orders', label: 'Orders', count: state.adminDashboard?.kpis?.pending_orders },
        { id: 'customers', label: 'Customers' },
      ],
    },
    {
      label: 'Promotions',
      items: [{ id: 'coupons', label: 'Coupons & Offers' }],
    },
  ];

  $('adminSidebarNav').innerHTML = groups
    .map(
      (g) => `
      <div>
        <div class="nav-group-label">${esc(g.label)}</div>
        ${g.items
          .map(
            (item) => `
          <button class="nav-item ${state.activeView === item.id ? 'active' : ''}" data-nav="${esc(item.id)}">
            <span>${esc(item.label)}</span>
            ${item.count !== undefined ? `<span class="nav-count">${esc(item.count)}</span>` : ''}
          </button>`
          )
          .join('')}
      </div>`
    )
    .join('');
}

async function navigate(view, opts = {}) {
  if (isAdminView(view) && state.user?.role !== 'admin') {
    toast('Admin access required', 'error');
    view = 'store';
  }

  state.activeView = view;
  $('accountDropdown').classList.add('hidden');
  $('adminSidebar').classList.remove('open');

  if (isAdminView(view)) {
    $('storeNavbar').classList.add('hidden');
    $('storeContent').classList.add('hidden');
    $('adminShell').classList.remove('hidden');
    renderAdminSidebarNav();
    const titles = {
      dashboard: 'Dashboard',
      products: 'Products & Inventory',
      'admin-orders': 'Manage Orders',
      customers: 'Customers',
      coupons: 'Coupons & Offers',
      inventory: 'Inventory Audit Logs',
    };
    $('adminBreadcrumb').innerHTML = `Home / <strong>${esc(titles[view] || view)}</strong>`;
  } else {
    $('adminShell').classList.add('hidden');
    $('storeNavbar').classList.remove('hidden');
    $('storeContent').classList.remove('hidden');
  }

  const target = isAdminView(view) ? $('adminContent') : $('storeContent');
  target.innerHTML = '<div class="card" style="text-align:center;padding:40px">Loading...</div>';

  try {
    if (view === 'store') {
      await Promise.all([loadProducts(), loadCouponsActive()]);
      renderCategoryStrip();
      renderStorefront();
    } else if (view === 'product') {
      const id = opts.productId || state.selectedProductId;
      state.selectedProductId = id;
      await renderProductDetailPage(id);
    } else if (view === 'cart') {
      await Promise.all([loadCart(), loadCouponsActive()]);
      renderCartPage();
    } else if (view === 'checkout') {
      if (!state.token) {
        state.pendingAfterAuth = { action: 'go-checkout' };
        openAuthModal('signin');
        await navigate('cart');
        return;
      }
      await loadCart();
      renderCheckoutPage();
    } else if (view === 'order-success') {
      renderOrderSuccessPage();
    } else if (view === 'orders') {
      await renderMyOrdersPage();
    } else if (view === 'wishlist') {
      await loadWishlist();
      renderWishlistPage();
    } else if (view === 'profile') {
      renderProfilePage();
    } else if (view === 'dashboard') {
      await renderAdminDashboard();
    } else if (view === 'products') {
      await loadProducts();
      renderAdminProducts();
    } else if (view === 'admin-orders') {
      await renderAdminOrders();
    } else if (view === 'customers') {
      await renderAdminCustomers();
    } else if (view === 'coupons') {
      await renderAdminCoupons();
    } else if (view === 'inventory') {
      await renderInventoryLogs();
    }
  } catch (err) {
    target.innerHTML = `<div class="card"><h3>Something went wrong</h3><p class="muted">${esc(err.message)}</p></div>`;
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------------- STOREFRONT ---------------- */
function renderStorefront() {
  const promoPills = state.couponsActive
    .map(
      (c) =>
        `<button class="promo-pill" data-action="apply-promo-chip" data-code="${esc(c.code)}" title="${esc(c.description)}">
          Use ${esc(c.code)}
        </button>`
    )
    .join('');

  const cartIds = new Set((state.cart?.items || []).map((i) => i.product_id));
  const isDefaultHome =
    !state.filters.search &&
    state.filters.category === 'all' &&
    state.filters.brand === 'all' &&
    state.filters.minPrice === '' &&
    state.filters.maxPrice === '' &&
    state.filters.minRating === '' &&
    state.filters.page === 1;

  const topDeals = isDefaultHome
    ? [...state.products]
        .sort((a, b) => discountPct(b.price, b.mrp) - discountPct(a.price, a.mrp))
        .slice(0, 6)
    : [];

  $('storeContent').innerHTML = `
    <section class="hero-banner">
      <div>
        <h1>Copper Big Tech & Electronics Store</h1>
        <p>${state.pagination.total}+ Genuine Gadgets · Mobiles, Laptops, Audio, Smartwatches & Desk Gear · Free delivery ₹999+</p>
      </div>
      <div class="promo-pills">${promoPills}</div>
    </section>

    ${
      topDeals.length > 0
        ? `<section class="card" style="margin-bottom:16px">
             <div class="card-header" style="margin-bottom:10px">
               <h2 class="card-title">Top Deals of the Day</h2>
               <span class="muted">Biggest instant discounts</span>
             </div>
             <div class="deals-strip">
               ${topDeals
                 .map((d) => {
                   const off = discountPct(d.price, d.mrp);
                   return `
                   <div class="deal-card" data-action="view-product" data-id="${esc(d.id)}">
                     <img src="${esc(d.image_url)}" alt="${esc(d.name)}" />
                     <div style="font-weight:700;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(d.name)}</div>
                     <div style="font-size:0.86rem;font-weight:800;color:var(--green)">${off > 0 ? `Min. ${off}% Off` : formatINR(d.price)}</div>
                     <div class="muted" style="font-size:0.76rem">${formatINR(d.price)}</div>
                   </div>`;
                 })
                 .join('')}
             </div>
           </section>`
        : ''
    }

    <div class="store-layout">
      <aside class="filter-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <strong style="font-size:0.95rem">Filters</strong>
          <button class="link-btn" id="btnClearFilters" style="font-size:0.78rem">Clear All</button>
        </div>

        <div class="filter-section">
          <h4>Category</h4>
          <div style="display:grid;gap:6px">
            ${['all', ...state.categories]
              .map(
                (cat) => `
              <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;cursor:pointer">
                <input type="radio" name="sideCat" value="${esc(cat)}"
                       ${state.filters.category.toLowerCase() === cat.toLowerCase() ? 'checked' : ''}
                       data-action="filter-cat-radio" />
                <span>${cat === 'all' ? 'All Categories' : esc(cat)}</span>
              </label>`
              )
              .join('')}
          </div>
        </div>

        <div class="filter-section">
          <h4>Brand</h4>
          <select id="filterBrand" style="width:100%">
            <option value="all">All Brands (${state.brands.length})</option>
            ${state.brands
              .map((b) => `<option value="${esc(b)}" ${state.filters.brand === b ? 'selected' : ''}>${esc(b)}</option>`)
              .join('')}
          </select>
        </div>

        <div class="filter-section">
          <h4>Price Range (₹)</h4>
          <div style="display:flex;gap:6px;margin-bottom:8px">
            <input type="number" class="input" id="filterMinPrice" placeholder="Min" style="width:50%" value="${esc(state.filters.minPrice)}" />
            <input type="number" class="input" id="filterMaxPrice" placeholder="Max" style="width:50%" value="${esc(state.filters.maxPrice)}" />
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">
            <button class="btn-ghost btn-sm" data-action="price-preset" data-min="" data-max="1000">Under ₹1K</button>
            <button class="btn-ghost btn-sm" data-action="price-preset" data-min="1000" data-max="10000">₹1K–₹10K</button>
            <button class="btn-ghost btn-sm" data-action="price-preset" data-min="10000" data-max="50000">₹10K–₹50K</button>
            <button class="btn-ghost btn-sm" data-action="price-preset" data-min="50000" data-max="">₹50K+</button>
          </div>
          <button class="btn-primary btn-sm full-width" id="btnApplyPriceFilter">Apply Price</button>
        </div>

        <div class="filter-section">
          <h4>Customer Ratings</h4>
          <div style="display:grid;gap:6px">
            <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;cursor:pointer">
              <input type="radio" name="sideRating" value="" ${state.filters.minRating === '' ? 'checked' : ''} data-action="filter-rating-radio" />
              <span>All Ratings</span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;cursor:pointer">
              <input type="radio" name="sideRating" value="4" ${state.filters.minRating === '4' ? 'checked' : ''} data-action="filter-rating-radio" />
              <span>4★ & above</span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;cursor:pointer">
              <input type="radio" name="sideRating" value="4.5" ${state.filters.minRating === '4.5' ? 'checked' : ''} data-action="filter-rating-radio" />
              <span>4.5★ & above</span>
            </label>
          </div>
        </div>

        <div class="filter-section">
          <h4>Availability</h4>
          <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;cursor:pointer">
            <input type="checkbox" id="filterInStock" ${state.filters.inStock ? 'checked' : ''} />
            <span>Exclude Out of Stock</span>
          </label>
        </div>
      </aside>

      <section>
        <div class="catalog-toolbar">
          <div>
            Showing <strong>${state.products.length}</strong> of <strong>${state.pagination.total}</strong> products
            ${state.filters.search ? `<span class="muted">for "${esc(state.filters.search)}"</span>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <span class="muted">Sort by:</span>
            <select id="filterSort">
              <option value="newest" ${state.filters.sort === 'newest' ? 'selected' : ''}>Newest Arrivals</option>
              <option value="price_asc" ${state.filters.sort === 'price_asc' ? 'selected' : ''}>Price -- Low to High</option>
              <option value="price_desc" ${state.filters.sort === 'price_desc' ? 'selected' : ''}>Price -- High to Low</option>
              <option value="rating" ${state.filters.sort === 'rating' ? 'selected' : ''}>Customer Rating</option>
            </select>
          </div>
        </div>

        <div class="product-grid">
          ${
            state.products.length === 0
              ? `<div class="card" style="grid-column:1/-1;text-align:center;padding:42px">
                   <h3>No matching products found</h3>
                   <p class="muted">Try clearing your filters or searching for another item.</p>
                 </div>`
              : state.products
                  .map((p) => {
                    const wished = state.wishlistIds.has(p.id);
                    const inCart = cartIds.has(p.id);
                    const out = p.stock <= 0;
                    const off = discountPct(p.price, p.mrp);
                    return `
                  <article class="product-card">
                    <div class="product-media" data-action="view-product" data-id="${esc(p.id)}">
                      <img src="${esc(p.image_url || 'https://images.unsplash.com/photo-1526738549149-8e07eca6c147?auto=format&fit=crop&w=800&q=80')}" alt="${esc(p.name)}" />
                      <button class="wish-btn ${wished ? 'saved' : ''}" data-action="toggle-wish" data-id="${esc(p.id)}" title="Wishlist">
                        ${wished ? '♥' : '♡'}
                      </button>
                    </div>
                    <div class="product-body">
                      <div class="brand-label">${esc(p.brand)} · ${esc(p.category)}</div>
                      <h3 class="product-title" data-action="view-product" data-id="${esc(p.id)}">${esc(p.name)}</h3>
                      <div style="display:flex;align-items:center;gap:8px">
                        <span class="rating-pill">${p.rating_avg || '4.5'} ★</span>
                        <span class="muted">(${p.review_count || 0})</span>
                        ${
                          out
                            ? '<span style="color:var(--red);font-size:0.75rem;font-weight:700">Out of Stock</span>'
                            : p.stock <= 5
                              ? `<span style="color:var(--copper);font-size:0.75rem;font-weight:700">Only ${p.stock} left</span>`
                              : ''
                        }
                      </div>
                      <div class="price-row">
                        <span class="price-now">${formatINR(p.price)}</span>
                        ${off > 0 ? `<span class="price-mrp">${formatINR(p.mrp)}</span><span class="price-off">${off}% off</span>` : ''}
                      </div>
                      <div class="card-cta-row">
                        ${
                          inCart
                            ? `<button class="btn-secondary btn-sm" data-nav="cart">Go to Cart →</button>`
                            : `<button class="btn-amber btn-sm" data-action="add-to-cart" data-id="${esc(p.id)}" ${out ? 'disabled' : ''}>Add to Cart</button>`
                        }
                        <button class="btn-primary btn-sm" data-action="buy-now" data-id="${esc(p.id)}" ${out ? 'disabled' : ''}>Buy Now</button>
                      </div>
                    </div>
                  </article>`;
                  })
                  .join('')
          }
        </div>

        ${
          state.pagination.total_pages > 1
            ? `<div class="card" style="margin-top:16px;display:flex;justify-content:center;align-items:center;gap:8px;flex-wrap:wrap">
                 <button class="btn-secondary btn-sm" data-action="goto-page" data-page="${state.pagination.page - 1}" ${state.pagination.page <= 1 ? 'disabled' : ''}>← Prev</button>
                 ${Array.from({ length: state.pagination.total_pages }, (_, idx) => idx + 1)
                   .map(
                     (pg) => `<button class="quick-pill ${pg === state.pagination.page ? 'quick-pill-solid' : ''}" data-action="goto-page" data-page="${pg}">Page ${pg}</button>`
                   )
                   .join('')}
                 <button class="btn-secondary btn-sm" data-action="goto-page" data-page="${state.pagination.page + 1}" ${state.pagination.page >= state.pagination.total_pages ? 'disabled' : ''}>Next →</button>
               </div>`
            : ''
        }
      </section>
    </div>
  `;
}

/* ---------------- PRODUCT DETAIL PAGE (FLIPKART STYLE) ---------------- */
async function renderProductDetailPage(productId) {
  const res = await api(`/api/products/${productId}`);
  const p = res.data.product;
  const reviews = res.data.reviews;
  state.selectedProductDetail = p;
  const wished = state.wishlistIds.has(p.id);
  const off = discountPct(p.price, p.mrp);
  const out = p.stock <= 0;

  $('storeContent').innerHTML = `
    <div style="margin-bottom:12px">
      <button class="btn-ghost btn-sm" data-nav="store">← Back to All Products</button>
    </div>

    <div class="pdp-grid">
      <div>
        <div class="pdp-image-box">
          <img src="${esc(p.image_url)}" alt="${esc(p.name)}" />
        </div>
        <div class="pdp-cta-row">
          <button class="btn-amber" data-action="add-to-cart" data-id="${esc(p.id)}" ${out ? 'disabled' : ''}>
            ADD TO CART
          </button>
          <button class="btn-primary btn-lg" data-action="buy-now" data-id="${esc(p.id)}" ${out ? 'disabled' : ''}>
            BUY NOW
          </button>
        </div>
      </div>

      <div style="display:grid;gap:14px;align-content:start">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
          <div>
            <div class="brand-label">${esc(p.brand)} · ${esc(p.category)} · ${esc(p.sku)}</div>
            <h1 style="margin:4px 0 6px;font-size:1.55rem">${esc(p.name)}</h1>
            <div style="display:flex;align-items:center;gap:10px">
              <span class="rating-pill">${p.rating_avg || '4.5'} ★</span>
              <span class="muted">${p.review_count} Ratings & Reviews</span>
              ${statusBadge(p.stock_status)}
            </div>
          </div>
          <button class="btn-secondary btn-sm" data-action="toggle-wish" data-id="${esc(p.id)}">
            ${wished ? '♥ Saved' : '♡ Wishlist'}
          </button>
        </div>

        <div class="price-row">
          <span style="font-size:1.8rem;font-weight:800">${formatINR(p.price)}</span>
          ${off > 0 ? `<span class="price-mrp" style="font-size:1rem">${formatINR(p.mrp)}</span><span class="price-off" style="font-size:0.95rem">${off}% off</span>` : ''}
        </div>

        <div class="card" style="background:var(--surface-muted);padding:12px 14px">
          <strong style="font-size:0.84rem">Available Offers</strong>
          <ul style="margin:6px 0 0;padding-left:18px;font-size:0.82rem;color:#374151">
            <li>Use code <strong>COPPER10</strong> for 10% instant discount (orders ₹499+)</li>
            <li>Use code <strong>WELCOME200</strong> for flat ₹200 off (orders ₹999+)</li>
            <li><strong>Free Delivery</strong> on orders ₹999 and above</li>
          </ul>
        </div>

        <div>
          <strong style="font-size:0.9rem">Description</strong>
          <p class="muted" style="margin-top:4px;font-size:0.9rem;color:#374151">${esc(p.description)}</p>
        </div>

        ${
          p.highlights && p.highlights.length
            ? `<div>
                 <strong style="font-size:0.9rem">Highlights</strong>
                 <ul style="margin:6px 0 0;padding-left:18px;font-size:0.86rem;color:#374151">
                   ${p.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}
                 </ul>
               </div>`
            : ''
        }

        <div class="muted" style="font-size:0.84rem">
          Stock available: <strong>${p.stock} units</strong> · Express 2-day delivery available
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:18px">
      <h3 class="card-title" style="margin-bottom:14px">Ratings & Reviews</h3>
      <div class="two-col-checkout">
        <div>
          ${
            reviews.length === 0
              ? '<p class="muted">No reviews yet. Be the first to review this product!</p>'
              : reviews
                  .map(
                    (r) => `
                <div style="padding:12px 0;border-bottom:1px solid #f1f3f7">
                  <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
                    <span class="rating-pill">${r.rating} ★</span>
                    <strong>${esc(r.title || 'Verified Review')}</strong>
                    ${r.verified_purchase ? '<span class="badge badge-delivered">Certified Buyer</span>' : ''}
                  </div>
                  <p style="margin:4px 0;font-size:0.88rem">${esc(r.comment)}</p>
                  <div class="muted" style="font-size:0.76rem">By ${esc(r.user_name)}</div>
                </div>`
                  )
                  .join('')
          }
        </div>

        <form id="reviewForm" data-product-id="${esc(p.id)}" class="form-grid" style="background:var(--surface-muted);padding:16px;border-radius:10px">
          <strong>Rate & Review this Product</strong>
          <div class="field">
            <label>Star Rating</label>
            <select name="rating">
              <option value="5">5 ★ - Excellent</option>
              <option value="4">4 ★ - Very Good</option>
              <option value="3">3 ★ - Good</option>
              <option value="2">2 ★ - Average</option>
              <option value="1">1 ★ - Poor</option>
            </select>
          </div>
          <div class="field"><label>Review Title</label><input name="title" placeholder="e.g. Value for money" /></div>
          <div class="field"><label>Your Review</label><textarea name="comment" rows="3" required placeholder="Share what you liked..."></textarea></div>
          <button type="submit" class="btn-primary">Submit Review</button>
        </form>
      </div>
    </div>
  `;
}

/* ---------------- FULL-PAGE CART (FLIPKART STYLE) ---------------- */
function renderCartPage() {
  if (!state.user) {
    $('storeContent').innerHTML = `
      <div class="card" style="max-width:520px;margin:40px auto;text-align:center;padding:38px">
        <h2>Missing Cart items?</h2>
        <p class="muted">Sign in to see the items you added previously and proceed to checkout.</p>
        <div style="margin-top:16px;display:flex;gap:10px;justify-content:center">
          <button class="btn-primary" id="btnCartOpenLogin">Sign In / Create Account</button>
          <button class="btn-secondary" data-nav="store">Shop Now</button>
        </div>
      </div>`;
    return;
  }

  const cart = state.cart;
  if (!cart || cart.items.length === 0) {
    $('storeContent').innerHTML = `
      <div class="card" style="max-width:520px;margin:40px auto;text-align:center;padding:42px">
        <h2>Your Copper Cart is empty!</h2>
        <p class="muted">Add items to it now to enjoy deals and fast checkout.</p>
        <button class="btn-primary" style="margin-top:16px" data-nav="store">Browse Products</button>
      </div>`;
    return;
  }

  const mrpTotal = cart.items.reduce((sum, i) => sum + (i.mrp || i.unit_price) * i.quantity, 0);
  const mrpSavings = Math.max(0, mrpTotal - cart.subtotal);
  const totalSavings = mrpSavings + cart.discount_amount;

  $('storeContent').innerHTML = `
    <div style="margin-bottom:12px"><button class="btn-ghost btn-sm" data-nav="store">← Continue Shopping</button></div>
    <div class="two-col-checkout">
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">My Cart (${cart.total_quantity} items)</h2>
          <button class="btn-ghost btn-sm" data-action="clear-cart">Clear Cart</button>
        </div>
        ${cart.items
          .map(
            (item) => `
          <div style="display:flex;gap:16px;padding:16px 0;border-bottom:1px solid #f1f3f7;flex-wrap:wrap">
            <img src="${esc(item.image_url)}" alt="${esc(item.name)}"
                 style="width:100px;height:100px;object-fit:cover;border-radius:10px;border:1px solid var(--border);cursor:pointer"
                 data-action="view-product" data-id="${esc(item.product_id)}" />
            <div style="flex:1;min-width:200px">
              <div class="brand-label">${esc(item.brand || 'Copper')} · ${esc(item.sku)}</div>
              <h3 style="margin:2px 0 6px;font-size:1rem;cursor:pointer" data-action="view-product" data-id="${esc(item.product_id)}">${esc(item.name)}</h3>
              <div class="price-row" style="margin-bottom:8px">
                <span class="price-now">${formatINR(item.line_total)}</span>
                <span class="muted">(${formatINR(item.unit_price)} × ${item.quantity})</span>
              </div>
              ${item.availability_warning ? `<div style="color:var(--red);font-size:0.8rem;margin-bottom:6px">${esc(item.availability_warning)}</div>` : ''}
              <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
                <div class="qty-control">
                  <button data-action="cart-qty" data-id="${esc(item.product_id)}" data-qty="${item.quantity - 1}">−</button>
                  <span>${item.quantity}</span>
                  <button data-action="cart-qty" data-id="${esc(item.product_id)}" data-qty="${item.quantity + 1}">+</button>
                </div>
                <button class="btn-ghost btn-sm" data-action="cart-remove" data-id="${esc(item.product_id)}">REMOVE</button>
              </div>
            </div>
          </div>`
          )
          .join('')}

        <div style="display:flex;justify-content:flex-end;margin-top:16px">
          <button class="btn-primary btn-lg" data-nav="checkout">PROCEED TO CHECKOUT →</button>
        </div>
      </div>

      <aside class="price-summary-card">
        <div style="font-size:0.78rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);margin-bottom:10px">Price Details</div>

        <div class="summary-line"><span>Price (${cart.total_quantity} items)</span><span>${formatINR(cart.subtotal)}</span></div>
        ${
          cart.discount_amount > 0
            ? `<div class="summary-line" style="color:var(--green)"><span>Coupon Discount (${esc(cart.coupon?.code)})</span><span>−${formatINR(cart.discount_amount)}</span></div>`
            : ''
        }
        <div class="summary-line">
          <span>Delivery Charges</span>
          <span>${cart.shipping_fee === 0 ? '<strong style="color:var(--green)">FREE</strong>' : formatINR(cart.shipping_fee)}</span>
        </div>
        <div class="summary-line summary-total"><span>Total Amount</span><span>${formatINR(cart.total_amount)}</span></div>

        ${
          totalSavings > 0
            ? `<div style="margin-top:10px;padding:8px 10px;background:var(--green-soft);color:var(--green);border-radius:8px;font-size:0.82rem;font-weight:700">
                 You will save ${formatINR(totalSavings)} on this order!
               </div>`
            : ''
        }

        <hr style="border:none;border-top:1px solid var(--border);margin:14px 0" />
        <form id="couponForm" style="display:flex;gap:8px;margin-bottom:8px">
          <input class="input" name="code" placeholder="Promo code (COPPER10)" style="flex:1" value="${esc(cart.coupon?.code || '')}" />
          <button type="submit" class="btn-secondary btn-sm">Apply</button>
          ${cart.coupon ? `<button type="button" class="btn-ghost btn-sm" data-action="remove-coupon">Clear</button>` : ''}
        </form>
        ${
          cart.coupon && !cart.coupon.valid && cart.coupon.reason
            ? `<div style="color:var(--red);font-size:0.78rem;margin-bottom:8px">${esc(cart.coupon.reason)}</div>`
            : ''
        }
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">
          ${state.couponsActive
            .map(
              (c) => `<button type="button" class="btn-ghost btn-sm" data-action="apply-promo-chip" data-code="${esc(c.code)}">${esc(c.code)}</button>`
            )
            .join('')}
        </div>

        <button class="btn-primary btn-lg full-width" data-nav="checkout">PLACE ORDER · ${formatINR(cart.total_amount)}</button>
      </aside>
    </div>
  `;
}

/* ---------------- FULL-PAGE FLIPKART CHECKOUT ---------------- */
function renderCheckoutPage() {
  const cart = state.cart;
  if (!cart || cart.items.length === 0) {
    $('storeContent').innerHTML = `
      <div class="card" style="max-width:520px;margin:40px auto;text-align:center;padding:38px">
        <h3>No items to checkout</h3>
        <button class="btn-primary" style="margin-top:12px" data-nav="store">Go to Store</button>
      </div>`;
    return;
  }

  const u = state.user;
  const savedAddresses = (u.saved_addresses || []).map((a) => ({
    id: a.id,
    label: a.label,
    text: [a.full_name, a.line1, a.city, a.pincode].filter(Boolean).join(', ') + (a.phone ? ` (${a.phone})` : ''),
  }));
  if (savedAddresses.length === 0 && u.shipping_address) {
    savedAddresses.push({ id: 'default', label: 'Default', text: u.shipping_address });
  }
  if (!state.selectedAddressText && savedAddresses.length > 0) {
    state.selectedAddressText = savedAddresses[0].text;
  }

  $('storeContent').innerHTML = `
    <div style="margin-bottom:12px"><button class="btn-ghost btn-sm" data-nav="cart">← Back to Cart</button></div>
    <div class="two-col-checkout">
      <div>
        <!-- Step 1: Account -->
        <div class="checkout-step">
          <div class="checkout-step-head"><span class="step-num">1</span> LOGIN & ACCOUNT ✓</div>
          <div class="checkout-step-body" style="display:flex;justify-content:space-between;align-items:center">
            <div><strong>${esc(u.name)}</strong> <span class="muted">(${esc(u.email)})</span></div>
            <button class="btn-ghost btn-sm" id="btnCheckoutSwitchUser">Change</button>
          </div>
        </div>

        <!-- Step 2: Delivery Address -->
        <div class="checkout-step">
          <div class="checkout-step-head"><span class="step-num">2</span> DELIVERY ADDRESS</div>
          <div class="checkout-step-body">
            ${
              savedAddresses.length > 0
                ? savedAddresses
                    .map(
                      (addr) => `
                  <label class="address-option ${state.selectedAddressText === addr.text ? 'selected' : ''}">
                    <input type="radio" name="selected_address" value="${esc(addr.text)}"
                           ${state.selectedAddressText === addr.text ? 'checked' : ''}
                           data-action="select-address" />
                    <div>
                      <strong>${esc(addr.label)}</strong>
                      <div class="muted" style="color:var(--text)">${esc(addr.text)}</div>
                    </div>
                  </label>`
                    )
                    .join('')
                : ''
            }

            <div class="field" style="margin-top:8px">
              <label>Or Enter / Edit Delivery Address for This Order</label>
              <input id="checkoutAddressInput" class="input" value="${esc(state.selectedAddressText)}"
                     placeholder="House No, Street, City, Pincode & Phone" />
            </div>

            <details style="margin-top:12px">
              <summary style="cursor:pointer;font-size:0.84rem;font-weight:700;color:var(--copper)">+ Save a New Address to Your Account</summary>
              <form id="saveAddressForm" class="form-grid" style="margin-top:10px;background:var(--surface-muted);padding:12px;border-radius:8px">
                <div class="form-row-2">
                  <div class="field"><label>Label</label><input name="label" value="Home" required /></div>
                  <div class="field"><label>Full Name</label><input name="full_name" value="${esc(u.name)}" required /></div>
                </div>
                <div class="form-row-2">
                  <div class="field"><label>Phone</label><input name="phone" value="${esc(u.phone || '')}" required placeholder="+91 98765..." /></div>
                  <div class="field"><label>Pincode</label><input name="pincode" required placeholder="560034" /></div>
                </div>
                <div class="form-row-2">
                  <div class="field"><label>Street / Area</label><input name="line1" required placeholder="42 MG Road, Koramangala" /></div>
                  <div class="field"><label>City</label><input name="city" required placeholder="Bengaluru" /></div>
                </div>
                <button type="submit" class="btn-secondary btn-sm">Save & Use This Address</button>
              </form>
            </details>
          </div>
        </div>

        <!-- Step 3: Order Summary -->
        <div class="checkout-step">
          <div class="checkout-step-head"><span class="step-num">3</span> ORDER SUMMARY (${cart.total_quantity} items)</div>
          <div class="checkout-step-body">
            ${cart.items
              .map(
                (i) => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid #f1f3f7">
                <div style="display:flex;gap:10px;align-items:center">
                  <img src="${esc(i.image_url)}" alt="${esc(i.name)}" style="width:46px;height:46px;border-radius:6px;object-fit:cover" />
                  <div>
                    <strong>${esc(i.name)}</strong>
                    <div class="muted">Qty: ${i.quantity} × ${formatINR(i.unit_price)}</div>
                  </div>
                </div>
                <strong>${formatINR(i.line_total)}</strong>
              </div>`
              )
              .join('')}
          </div>
        </div>

        <!-- Step 4: Payment Options -->
        <div class="checkout-step">
          <div class="checkout-step-head"><span class="step-num">4</span> PAYMENT OPTIONS</div>
          <div class="checkout-step-body">
            <form id="placeOrderFinalForm" class="form-grid">
              ${[
                { value: 'UPI', label: 'UPI (Google Pay / PhonePe / Paytm)', desc: 'Instant payment confirmation' },
                { value: 'Card', label: 'Credit / Debit / ATM Card', desc: 'Visa, Mastercard, RuPay' },
                { value: 'NetBanking', label: 'Net Banking', desc: 'All major Indian banks' },
                { value: 'COD', label: 'Cash on Delivery (COD)', desc: 'Pay at your doorstep' },
              ]
                .map(
                  (pm) => `
                <label class="address-option ${state.selectedPaymentMethod === pm.value ? 'selected' : ''}">
                  <input type="radio" name="payment_method" value="${pm.value}"
                         ${state.selectedPaymentMethod === pm.value ? 'checked' : ''}
                         data-action="select-payment" />
                  <div>
                    <strong>${pm.label}</strong>
                    <div class="muted">${pm.desc}</div>
                  </div>
                </label>`
                )
                .join('')}

              <div class="field">
                <label>Delivery Note (optional)</label>
                <input name="notes" placeholder="e.g. Call before arriving" />
              </div>

              <button type="submit" class="btn-primary btn-lg full-width" id="btnConfirmPlaceOrder">
                CONFIRM & PLACE ORDER · ${formatINR(cart.total_amount)}
              </button>
            </form>
          </div>
        </div>
      </div>

      <aside class="price-summary-card">
        <div style="font-size:0.78rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);margin-bottom:10px">Order Summary</div>
        <div class="summary-line"><span>Subtotal</span><span>${formatINR(cart.subtotal)}</span></div>
        ${
          cart.discount_amount > 0
            ? `<div class="summary-line" style="color:var(--green)"><span>Discount (${esc(cart.coupon?.code)})</span><span>−${formatINR(cart.discount_amount)}</span></div>`
            : ''
        }
        <div class="summary-line"><span>Delivery</span><span>${cart.shipping_fee === 0 ? '<strong style="color:var(--green)">FREE</strong>' : formatINR(cart.shipping_fee)}</span></div>
        <div class="summary-line summary-total"><span>Total Payable</span><span>${formatINR(cart.total_amount)}</span></div>
      </aside>
    </div>
  `;
}

function renderOrderSuccessPage() {
  const o = state.lastPlacedOrder;
  if (!o) {
    navigate('orders');
    return;
  }

  $('storeContent').innerHTML = `
    <div class="card" style="max-width:680px;margin:24px auto;padding:32px;text-align:center">
      <div style="width:60px;height:60px;border-radius:999px;background:var(--green-soft);color:var(--green);font-size:1.8rem;display:grid;place-items:center;margin:0 auto 14px">✓</div>
      <h1 style="margin:0 0 6px">Order Confirmed!</h1>
      <p class="muted">Thank you! Your order <strong>${esc(o.order_number)}</strong> has been placed and inventory has been reserved.</p>

      <div class="card" style="text-align:left;background:var(--surface-muted);margin:20px 0">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px">
          <span>Order Number: <strong>${esc(o.order_number)}</strong></span>
          <span>Total Paid: <strong>${formatINR(o.total_amount)}</strong> (${esc(o.payment_method)})</span>
        </div>
        <div class="muted" style="margin-bottom:10px">Delivering to: ${esc(o.shipping_address)}</div>
        ${o.items
          .map(
            (i) => `<div style="display:flex;justify-content:space-between;font-size:0.86rem;padding:4px 0">
              <span>${esc(i.product_name)} × ${i.quantity}</span>
              <strong>${formatINR(i.line_total)}</strong>
            </div>`
          )
          .join('')}
      </div>

      <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
        <button class="btn-primary" data-nav="orders">Track My Orders</button>
        <button class="btn-secondary" data-nav="store">Continue Shopping</button>
      </div>
    </div>
  `;
}

/* ---------------- MY ORDERS, WISHLIST & PROFILE ---------------- */
async function renderMyOrdersPage() {
  if (!state.user) {
    $('storeContent').innerHTML = `
      <div class="card" style="max-width:520px;margin:40px auto;text-align:center;padding:36px">
        <h3>Sign in to view your orders</h3>
        <button class="btn-primary" style="margin-top:12px" id="btnOrdersLogin">Sign In / Sign Up</button>
      </div>`;
    return;
  }

  const res = await api('/api/orders/my-orders');
  state.myOrders = res.data.orders;

  const steps = ['Pending', 'Processing', 'Shipped', 'Delivered'];

  $('storeContent').innerHTML = `
    <div class="hero-header">
      <div><h1>My Orders</h1><p class="muted">Track your deliveries, inspect receipts, or cancel pending orders.</p></div>
      <button class="btn-secondary" data-nav="store">Shop More</button>
    </div>
    ${
      state.myOrders.length === 0
        ? '<div class="card" style="text-align:center;padding:40px"><h3>No orders placed yet</h3><p class="muted">Your ordered items will appear here.</p></div>'
        : state.myOrders
            .map((o) => {
              const currentIdx = steps.indexOf(o.status);
              const isCancelled = o.status === 'Cancelled';
              return `
          <div class="card" style="margin-bottom:16px">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
              <div>
                <strong style="font-size:1.08rem">${esc(o.order_number)}</strong>
                <span class="muted" style="margin-left:8px">${new Date(o.created_at).toLocaleString('en-IN')} · ${esc(o.payment_method)} (${esc(o.payment_status)})</span>
              </div>
              <div style="display:flex;gap:10px;align-items:center">
                ${statusBadge(o.status)}
                <strong style="font-size:1.05rem">${formatINR(o.total_amount)}</strong>
                ${
                  ['Pending', 'Processing'].includes(o.status)
                    ? `<button class="btn-danger btn-sm" data-action="cancel-order" data-id="${esc(o.id)}">Cancel Order</button>`
                    : ''
                }
              </div>
            </div>

            <div class="order-tracker">
              ${
                isCancelled
                  ? `<div class="track-step cancelled" style="grid-column:1/-1">Order Cancelled · Inventory Restored</div>`
                  : steps
                      .map(
                        (st, idx) =>
                          `<div class="track-step ${idx <= currentIdx ? 'done' : ''}">${idx <= currentIdx ? '✓ ' : ''}${st}</div>`
                      )
                      .join('')
              }
            </div>

            <div class="table-wrap">
              <table>
                <thead><tr><th>Product</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead>
                <tbody>
                  ${o.items
                    .map(
                      (i) => `
                    <tr>
                      <td><strong>${esc(i.product_name)}</strong> <span class="muted">(${esc(i.product_sku)})</span></td>
                      <td>${i.quantity}</td>
                      <td>${formatINR(i.unit_price)}</td>
                      <td><strong>${formatINR(i.line_total)}</strong></td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
            <div class="muted" style="margin-top:10px;font-size:0.8rem">Delivery Address: ${esc(o.shipping_address)}</div>
          </div>`;
            })
            .join('')
    }
  `;
}

function renderWishlistPage() {
  if (!state.user) {
    $('storeContent').innerHTML = `
      <div class="card" style="max-width:520px;margin:40px auto;text-align:center;padding:36px">
        <h3>Sign in to view your wishlist</h3>
        <button class="btn-primary" style="margin-top:12px" id="btnWishLogin">Sign In</button>
      </div>`;
    return;
  }

  $('storeContent').innerHTML = `
    <div class="hero-header">
      <div><h1>My Wishlist</h1><p class="muted">Saved products ready to move into your cart.</p></div>
    </div>
    <div class="product-grid">
      ${
        state.wishlistItems.length === 0
          ? '<div class="card" style="grid-column:1/-1;text-align:center;padding:38px"><h3>Wishlist is empty</h3><p class="muted">Click ♡ on any product to save it for later.</p></div>'
          : state.wishlistItems
              .map(
                (p) => `
            <article class="product-card">
              <div class="product-media" data-action="view-product" data-id="${esc(p.product_id)}">
                <img src="${esc(p.image_url)}" alt="${esc(p.name)}" />
              </div>
              <div class="product-body">
                <div class="brand-label">${esc(p.category)}</div>
                <h3 class="product-title">${esc(p.name)}</h3>
                <div class="price-row"><span class="price-now">${formatINR(p.price)}</span></div>
                <div class="card-cta-row">
                  <button class="btn-primary btn-sm" data-action="move-wish-to-cart" data-id="${esc(p.product_id)}">Move to Cart</button>
                  <button class="btn-ghost btn-sm" data-action="toggle-wish" data-id="${esc(p.product_id)}">Remove</button>
                </div>
              </div>
            </article>`
              )
              .join('')
      }
    </div>
  `;
}

function renderProfilePage() {
  if (!state.user) {
    openAuthModal('signin');
    navigate('store');
    return;
  }
  const u = state.user;
  $('storeContent').innerHTML = `
    <div class="hero-header"><div><h1>My Profile & Saved Addresses</h1><p class="muted">Manage your MongoDB account details and delivery addresses.</p></div></div>
    <div class="two-col-checkout">
      <div class="card">
        <h3 class="card-title" style="margin-bottom:12px">Personal Information</h3>
        <form id="updateProfileForm" class="form-grid">
          <div class="field"><label>Full Name</label><input name="name" value="${esc(u.name)}" required /></div>
          <div class="field"><label>Email</label><input value="${esc(u.email)}" disabled /></div>
          <div class="field"><label>Phone</label><input name="phone" value="${esc(u.phone || '')}" /></div>
          <div class="field"><label>Default Shipping Address</label><textarea name="shipping_address" rows="2">${esc(u.shipping_address || '')}</textarea></div>
          <button type="submit" class="btn-primary">Save Profile</button>
        </form>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:12px">Saved Delivery Addresses</h3>
        ${
          (u.saved_addresses || []).length === 0
            ? '<p class="muted">No saved addresses yet.</p>'
            : u.saved_addresses
                .map(
                  (a) => `
              <div style="padding:10px;border:1px solid var(--border);border-radius:8px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center">
                <div>
                  <strong>${esc(a.label)}</strong> · ${esc(a.full_name)}
                  <div class="muted">${esc(a.line1)}, ${esc(a.city)} ${esc(a.pincode)} (${esc(a.phone)})</div>
                </div>
                <button class="btn-danger btn-sm" data-action="delete-address" data-id="${esc(a.id)}">Delete</button>
              </div>`
                )
                .join('')
        }
      </div>
    </div>
  `;
}

/* ---------------- ADMIN DASHBOARD (COPPER THEME) ---------------- */
async function renderAdminDashboard() {
  const res = await api('/api/admin/dashboard');
  state.adminDashboard = res.data;
  const { kpis, recent_orders, inventory_alerts, revenue_by_category } = res.data;
  renderAdminSidebarNav();

  $('adminContent').innerHTML = `
    <div class="hero-header card" style="padding:20px 22px;margin-bottom:18px">
      <div>
        <h1>👋 Good morning, ${esc(state.user.name)}!</h1>
        <p class="muted">${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
      </div>
      <button class="btn-primary" style="border-radius:999px;padding:11px 18px" id="btnQuickAddProduct">+ Quick Add Product →</button>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-top"><span>Total Revenue</span><span class="kpi-icon">₹</span></div>
        <div class="kpi-value">${formatINR(kpis.total_revenue)}</div>
        <div class="kpi-sub">Across non-cancelled orders</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span>Total Orders</span><span class="kpi-icon">▤</span></div>
        <div class="kpi-value">${kpis.total_orders}</div>
        <div class="kpi-sub">${kpis.delivered_orders} delivered · ${kpis.shipped_orders} shipped</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span>Active Products</span><span class="kpi-icon">◫</span></div>
        <div class="kpi-value">${kpis.active_products}</div>
        <div class="kpi-sub">${kpis.low_stock_count} low-stock alert(s)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span>Pending Orders</span><span class="kpi-icon">◷</span></div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-top:10px">
          <div class="kpi-value" style="margin-top:0">${kpis.pending_orders}</div>
          ${kpis.pending_orders > 0 ? `<span class="badge" style="background:var(--copper);color:#fff">${kpis.pending_orders} new</span>` : ''}
        </div>
        <div class="kpi-sub">${kpis.pending_orders > 0 ? 'Requires attention' : 'All caught up'}</div>
      </div>
    </div>

    <div class="card quick-actions">
      <div class="quick-actions-label">Quick Actions</div>
      <button class="quick-pill quick-pill-solid" id="btnDashAddProduct">+ Add Product</button>
      <button class="quick-pill" data-nav="admin-orders">Manage Orders</button>
      <button class="quick-pill" data-nav="inventory">Inventory & Logs</button>
      <button class="quick-pill" data-nav="coupons">Coupons & Promos</button>
      <button class="quick-pill" data-nav="customers">Customers</button>
    </div>

    <div class="dashboard-split">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Recent Orders</h3>
          <button class="link-btn" data-nav="admin-orders">View all</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Order</th><th>Customer</th><th>Product</th><th>Amount</th><th>Status (Change)</th></tr></thead>
            <tbody>
              ${recent_orders
                .map(
                  (o) => `
                <tr>
                  <td><button class="link-btn" style="padding:0;font-weight:700" data-action="view-admin-order" data-id="${esc(o.id)}">${esc(o.order_number)}</button></td>
                  <td>${esc(o.customer_name)}</td>
                  <td>${esc(o.primary_product)}${o.item_count > 1 ? ` +${o.item_count - 1}` : ''}</td>
                  <td><strong>${formatINR(o.total_amount)}</strong></td>
                  <td>
                    <select class="status-select" data-action="admin-order-status" data-id="${esc(o.id)}" ${['Delivered', 'Cancelled'].includes(o.status) ? 'disabled' : ''}>
                      ${['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled']
                        .map((s) => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${s}</option>`)
                        .join('')}
                    </select>
                  </td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Inventory Alerts</h3>
          <button class="link-btn" data-nav="products">Manage</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Product</th><th>SKU</th><th>Stock</th><th>Level</th><th></th></tr></thead>
            <tbody>
              ${
                inventory_alerts.length === 0
                  ? '<tr><td colspan="5" class="muted">All products are well-stocked!</td></tr>'
                  : inventory_alerts
                      .map(
                        (p) => `
                    <tr>
                      <td><strong>${esc(p.name)}</strong></td>
                      <td class="muted">${esc(p.sku)}</td>
                      <td>${p.stock} left</td>
                      <td>${statusBadge(p.level)}</td>
                      <td><button class="btn-secondary btn-sm" data-action="quick-restock" data-id="${esc(p.id)}" data-name="${esc(p.name)}">+10</button></td>
                    </tr>`
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:18px">
      <div class="card-header"><h3 class="card-title">Revenue by Category</h3></div>
      <div style="display:grid;gap:10px">
        ${revenue_by_category
          .map((c) => {
            const maxRev = Math.max(...revenue_by_category.map((x) => x.revenue), 1);
            const pct = Math.round((c.revenue / maxRev) * 100);
            return `
            <div>
              <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:4px">
                <strong>${esc(c.category)}</strong>
                <span>${formatINR(c.revenue)} (${c.units_sold} sold)</span>
              </div>
              <div style="height:8px;background:#f1f3f7;border-radius:999px;overflow:hidden">
                <div style="width:${pct}%;height:100%;background:var(--copper);border-radius:999px"></div>
              </div>
            </div>`;
          })
          .join('')}
      </div>
    </div>
  `;
}

function renderAdminProducts() {
  $('adminContent').innerHTML = `
    <div class="hero-header">
      <div><h1>Products & Inventory</h1><p class="muted">Create, edit, restock, or delete catalog items.</p></div>
      <button class="btn-primary" id="btnOpenNewProduct">+ Add Product</button>
    </div>
    <div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>SKU</th><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${state.products
              .map(
                (p) => `
              <tr>
                <td class="muted">${esc(p.sku)}</td>
                <td><strong>${esc(p.name)}</strong></td>
                <td>${esc(p.category)}</td>
                <td>${formatINR(p.price)}</td>
                <td>${p.stock}</td>
                <td>${statusBadge(p.stock_status)}</td>
                <td style="display:flex;gap:6px">
                  <button class="btn-secondary btn-sm" data-action="quick-restock" data-id="${esc(p.id)}" data-name="${esc(p.name)}">+10 Stock</button>
                  <button class="btn-secondary btn-sm" data-action="edit-product" data-id="${esc(p.id)}">Edit</button>
                  <button class="btn-danger btn-sm" data-action="delete-product" data-id="${esc(p.id)}" data-name="${esc(p.name)}">Delete</button>
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function openProductFormModal(product = null) {
  const isEdit = Boolean(product);
  openModal(
    isEdit ? `Edit ${product.name}` : 'Add New Product',
    `
    <form id="productForm" data-id="${product ? esc(product.id) : ''}" class="form-grid">
      <div class="form-row-2">
        <div class="field"><label>Product Name *</label><input name="name" required value="${esc(product?.name || '')}" /></div>
        <div class="field"><label>Category *</label><input name="category" required value="${esc(product?.category || '')}" /></div>
      </div>
      <div class="form-row-2">
        <div class="field"><label>Selling Price (₹) *</label><input name="price" type="number" step="0.01" min="0" required value="${product ? product.price : ''}" /></div>
        <div class="field"><label>MRP (₹)</label><input name="mrp" type="number" step="0.01" min="0" value="${product ? product.mrp : ''}" /></div>
      </div>
      <div class="form-row-2">
        <div class="field"><label>Stock Quantity *</label><input name="stock" type="number" min="0" required value="${product ? product.stock : 20}" /></div>
        <div class="field"><label>SKU (optional)</label><input name="sku" value="${esc(product?.sku || '')}" placeholder="Auto if empty" /></div>
      </div>
      <div class="field"><label>Image URL</label><input name="image_url" value="${esc(product?.image_url || '')}" placeholder="https://..." /></div>
      <div class="field"><label>Description *</label><textarea name="description" rows="3" required>${esc(product?.description || '')}</textarea></div>
      <button type="submit" class="btn-primary">${isEdit ? 'Save Changes' : 'Create Product'}</button>
    </form>`
  );
}

async function renderAdminOrders() {
  const params = new URLSearchParams({ limit: '50' });
  if (state.adminOrderStatusFilter && state.adminOrderStatusFilter !== 'All') {
    params.set('status', state.adminOrderStatusFilter);
  }
  if (state.adminOrderSearch) {
    params.set('search', state.adminOrderSearch);
  }
  const res = await api(`/api/orders?${params.toString()}`);
  state.adminOrders = res.data.orders;

  const statuses = ['All', 'Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
  const nextStepMap = { Pending: 'Processing', Processing: 'Shipped', Shipped: 'Delivered' };

  $('adminContent').innerHTML = `
    <div class="hero-header">
      <div><h1>Manage Orders</h1><p class="muted">Review customer orders, inspect delivery details, and update fulfillment statuses.</p></div>
    </div>

    <div class="card" style="margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        ${statuses
          .map(
            (st) => `
          <button class="quick-pill ${state.adminOrderStatusFilter === st ? 'quick-pill-solid' : ''}"
                  data-action="admin-order-filter" data-status="${st}">${st}</button>`
          )
          .join('')}
      </div>
      <form id="adminOrderSearchForm" style="display:flex;gap:8px">
        <input class="input" name="search" value="${esc(state.adminOrderSearch)}" placeholder="Search #1084 or customer..." />
        <button type="submit" class="btn-secondary btn-sm">Search</button>
      </form>
    </div>

    <div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Status</th><th>Update Status</th><th>Actions</th></tr></thead>
          <tbody>
            ${
              state.adminOrders.length === 0
                ? '<tr><td colspan="7" class="muted">No orders match your filter.</td></tr>'
                : state.adminOrders
                    .map((o) => {
                      const nextStep = nextStepMap[o.status];
                      return `
              <tr>
                <td><strong>${esc(o.order_number)}</strong><div class="muted" style="font-size:0.74rem">${new Date(o.created_at).toLocaleString('en-IN')}</div></td>
                <td>${esc(o.customer_name)}<div class="muted" style="font-size:0.74rem">${esc(o.customer_email)}</div></td>
                <td>${o.items.map((i) => `${esc(i.product_name)} ×${i.quantity}`).join(', ')}</td>
                <td><strong>${formatINR(o.total_amount)}</strong><div class="muted" style="font-size:0.72rem">${esc(o.payment_method)} · ${esc(o.payment_status)}</div></td>
                <td>${statusBadge(o.status)}</td>
                <td>
                  <select class="status-select" data-action="admin-order-status" data-id="${esc(o.id)}" ${['Delivered', 'Cancelled'].includes(o.status) ? 'disabled' : ''}>
                    ${['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled']
                      .map((s) => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${s}</option>`)
                      .join('')}
                  </select>
                </td>
                <td style="display:flex;gap:6px;flex-wrap:wrap">
                  ${nextStep ? `<button class="btn-primary btn-sm" data-action="admin-order-next" data-id="${esc(o.id)}" data-status="${nextStep}">→ ${nextStep}</button>` : ''}
                  <button class="btn-secondary btn-sm" data-action="view-admin-order" data-id="${esc(o.id)}">Details</button>
                </td>
              </tr>`;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function openAdminOrderDetailsModal(orderId) {
  try {
    const res = await api(`/api/orders/${orderId}`);
    const o = res.data.order;
    openModal(
      `Order ${o.order_number} Details`,
      `
      <div style="display:grid;gap:14px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
          <div>
            <strong>${esc(o.customer_name)}</strong> <span class="muted">(${esc(o.customer_email)})</span>
            <div class="muted">Deliver to: ${esc(o.shipping_address)}</div>
          </div>
          ${statusBadge(o.status)}
        </div>

        <div class="card" style="background:var(--surface-muted);padding:12px">
          ${o.items
            .map(
              (i) => `<div style="display:flex;justify-content:space-between;padding:4px 0;font-size:0.86rem">
                <span>${esc(i.product_name)} (${esc(i.product_sku)}) × ${i.quantity}</span>
                <strong>${formatINR(i.line_total)}</strong>
              </div>`
            )
            .join('')}
          <div style="border-top:1px solid var(--border);margin-top:8px;padding-top:8px;display:flex;justify-content:space-between;font-weight:800">
            <span>Total (${esc(o.payment_method)} · ${esc(o.payment_status)})</span>
            <span>${formatINR(o.total_amount)}</span>
          </div>
        </div>

        <div>
          <strong style="font-size:0.86rem">Status History</strong>
          <div style="display:grid;gap:6px;margin-top:8px">
            ${(o.status_history || [])
              .map(
                (h) => `<div style="font-size:0.82rem;padding:6px 10px;border:1px solid var(--border);border-radius:8px;display:flex;justify-content:space-between">
                  <span><strong>${esc(h.status)}</strong> — ${esc(h.note || '')}</span>
                  <span class="muted">${new Date(h.created_at).toLocaleString('en-IN')}</span>
                </div>`
              )
              .join('')}
          </div>
        </div>
      </div>`
    );
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function renderAdminCustomers() {
  const res = await api('/api/admin/customers');
  state.adminCustomers = res.data.customers;
  $('adminContent').innerHTML = `
    <div class="hero-header"><div><h1>Customers</h1><p class="muted">Registered MongoDB shoppers and lifetime spend.</p></div></div>
    <div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Orders</th><th>Total Spend</th><th>Last Order</th></tr></thead>
          <tbody>
            ${state.adminCustomers
              .map(
                (c) => `
              <tr>
                <td><strong>${esc(c.name)}</strong></td>
                <td>${esc(c.email)}</td>
                <td>${c.order_count}</td>
                <td><strong>${formatINR(c.total_spent)}</strong></td>
                <td class="muted">${c.last_order_at ? new Date(c.last_order_at).toLocaleDateString('en-IN') : '—'}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function renderAdminCoupons() {
  const res = await api('/api/coupons');
  state.adminCoupons = res.data.coupons;
  $('adminContent').innerHTML = `
    <div class="hero-header">
      <div><h1>Coupons & Promo Codes</h1><p class="muted">Manage active promotional discounts.</p></div>
      <button class="btn-primary" id="btnOpenNewCoupon">+ Create Coupon</button>
    </div>
    <div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>Code</th><th>Discount</th><th>Min Order</th><th>Used</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${state.adminCoupons
              .map(
                (c) => `
              <tr>
                <td><strong>${esc(c.code)}</strong><div class="muted" style="font-size:0.74rem">${esc(c.description)}</div></td>
                <td>${c.discount_type === 'percent' ? `${c.discount_value}%` : formatINR(c.discount_value)}</td>
                <td>${formatINR(c.min_order_amount)}</td>
                <td>${c.used_count}${c.usage_limit ? ` / ${c.usage_limit}` : ''}</td>
                <td>${c.is_active ? '<span class="badge badge-delivered">Active</span>' : '<span class="badge badge-cancelled">Inactive</span>'}</td>
                <td><button class="btn-secondary btn-sm" data-action="toggle-coupon" data-id="${esc(c.id)}" data-active="${c.is_active ? '1' : '0'}">${c.is_active ? 'Disable' : 'Enable'}</button></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function renderInventoryLogs() {
  const res = await api('/api/admin/inventory/logs');
  state.inventoryLogs = res.data.logs;
  $('adminContent').innerHTML = `
    <div class="hero-header"><div><h1>Inventory Audit Logs</h1><p class="muted">Stock deductions, cancellations, and manual restocks.</p></div></div>
    <div class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>Product</th><th>Change</th><th>Before → After</th><th>Reason</th><th>Actor</th><th>Time</th></tr></thead>
          <tbody>
            ${
              state.inventoryLogs.length === 0
                ? '<tr><td colspan="6" class="muted">No stock movements yet.</td></tr>'
                : state.inventoryLogs
                    .map(
                      (l) => `
                  <tr>
                    <td><strong>${esc(l.product_name)}</strong></td>
                    <td style="color:${l.change_amount >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:700">
                      ${l.change_amount >= 0 ? `+${l.change_amount}` : l.change_amount}
                    </td>
                    <td>${l.stock_before} → <strong>${l.stock_after}</strong></td>
                    <td>${esc(l.reason)}</td>
                    <td class="muted">${esc(l.actor_name || 'System')}</td>
                    <td class="muted">${new Date(l.created_at).toLocaleString('en-IN')}</td>
                  </tr>`
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/* ---------------- AUTH MODAL (REAL LOGIN + SIGNUP) ---------------- */
function openAuthModal(defaultTab = 'signin') {
  openModal(
    'Welcome to Copper',
    `
    <div class="auth-tabs">
      <button type="button" class="auth-tab ${defaultTab === 'signin' ? 'active' : ''}" data-auth-tab="signin">Sign In</button>
      <button type="button" class="auth-tab ${defaultTab === 'signup' ? 'active' : ''}" data-auth-tab="signup">Create Account</button>
    </div>

    <form id="loginForm" class="form-grid ${defaultTab === 'signin' ? '' : 'hidden'}">
      <div class="field"><label>Email Address</label><input name="email" type="email" required placeholder="you@example.com" /></div>
      <div class="field"><label>Password</label><input name="password" type="password" required placeholder="Enter password" /></div>
      <button type="submit" class="btn-primary btn-lg">Sign In</button>
      <div style="padding-top:10px;border-top:1px solid var(--border);display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <span class="muted" style="font-size:0.78rem">Quick Demo:</span>
        <button type="button" class="btn-ghost btn-sm" id="modalDemoCustomer">Priya (Customer)</button>
        <button type="button" class="btn-ghost btn-sm" id="modalDemoAdmin">Shashwat (Admin)</button>
      </div>
    </form>

    <form id="registerForm" class="form-grid ${defaultTab === 'signup' ? '' : 'hidden'}">
      <div class="form-row-2">
        <div class="field"><label>Full Name *</label><input name="name" required placeholder="Nitin Kumar" /></div>
        <div class="field"><label>Phone</label><input name="phone" placeholder="+91 98765 43210" /></div>
      </div>
      <div class="field"><label>Email Address *</label><input name="email" type="email" required placeholder="you@example.com" /></div>
      <div class="field"><label>Password (6+ chars) *</label><input name="password" type="password" minlength="6" required placeholder="Create strong password" /></div>
      <div class="field"><label>Delivery Address</label><input name="shipping_address" placeholder="House/Street, City, Pincode" /></div>
      <button type="submit" class="btn-primary btn-lg">Create Account & Continue</button>
    </form>
  `
  );
}

async function completePostAuthFlow() {
  const pending = state.pendingAfterAuth;
  state.pendingAfterAuth = null;
  if (!pending) return false;

  if (pending.action === 'add-to-cart') {
    const res = await api('/api/cart', {
      method: 'POST',
      body: JSON.stringify({ productId: pending.id, quantity: 1 }),
    });
    state.cart = res.data.cart;
    updateBadges();
    toast('Added to cart!', 'success');
    await navigate(state.activeView);
    return true;
  }
  if (pending.action === 'buy-now') {
    const res = await api('/api/cart', {
      method: 'POST',
      body: JSON.stringify({ productId: pending.id, quantity: 1 }),
    });
    state.cart = res.data.cart;
    updateBadges();
    await navigate('checkout');
    return true;
  }
  if (pending.action === 'go-checkout') {
    await navigate('checkout');
    return true;
  }
  if (pending.action === 'go-admin') {
    if (state.user?.role === 'admin') {
      await navigate('dashboard');
      return true;
    }
    return false;
  }
  return false;
}

async function loginWithCredentials(email, password) {
  try {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    state.token = res.data.token;
    localStorage.setItem('copper_token', state.token);
    await refreshSession();
    closeModal();
    toast(`Welcome back, ${res.data.user.name}!`, 'success');

    const handled = await completePostAuthFlow();
    if (!handled) {
      await navigate(res.data.user.role === 'admin' ? 'dashboard' : 'store');
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------------- EVENT DELEGATION ---------------- */
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#accountMenuWrap')) {
    $('accountDropdown').classList.add('hidden');
  }

  if (e.target.id === 'btnOpenAdminPortal') {
    if (state.user?.role === 'admin') {
      await navigate('dashboard');
    } else {
      state.pendingAfterAuth = { action: 'go-admin' };
      openAuthModal('signin');
      toast('Sign in with an Admin account (or click Shashwat (Admin))');
    }
    return;
  }

  if (e.target.id === 'btnAccountTrigger' || e.target.closest('#btnAccountTrigger')) {
    if (!state.user) {
      openAuthModal('signin');
    } else {
      $('accountDropdown').classList.toggle('hidden');
    }
    return;
  }

  if (e.target.dataset.authTab) {
    const tab = e.target.dataset.authTab;
    document.querySelectorAll('.auth-tab').forEach((b) => b.classList.toggle('active', b.dataset.authTab === tab));
    $('loginForm').classList.toggle('hidden', tab !== 'signin');
    $('registerForm').classList.toggle('hidden', tab !== 'signup');
    return;
  }

  const navBtn = e.target.closest('[data-nav]');
  if (navBtn) {
    await navigate(navBtn.dataset.nav);
    return;
  }

  const closeTarget = e.target.closest('[data-close]');
  if (closeTarget || e.target.id === 'modalBackdrop') {
    closeModal();
    return;
  }

  if (e.target.id === 'btnMobileAdminMenu') {
    $('adminSidebar').classList.toggle('open');
    return;
  }

  if (e.target.id === 'btnNavLogout' || e.target.id === 'btnAdminLogout') {
    state.token = null;
    localStorage.removeItem('copper_token');
    await refreshSession();
    toast('Signed out');
    await navigate('store');
    return;
  }

  if (
    e.target.id === 'btnCartOpenLogin' ||
    e.target.id === 'btnOrdersLogin' ||
    e.target.id === 'btnWishLogin' ||
    e.target.id === 'btnCheckoutSwitchUser'
  ) {
    openAuthModal('signin');
    return;
  }

  if (e.target.id === 'modalDemoCustomer') {
    await loginWithCredentials('priya@example.com', 'Customer@123');
    return;
  }
  if (e.target.id === 'modalDemoAdmin') {
    await loginWithCredentials('shashwat@copper.store', 'Admin@123');
    return;
  }

  if (e.target.id === 'btnQuickAddProduct' || e.target.id === 'btnDashAddProduct' || e.target.id === 'btnOpenNewProduct') {
    openProductFormModal();
    return;
  }

  if (e.target.id === 'btnOpenNewCoupon') {
    openModal(
      'Create Coupon',
      `<form id="createCouponForm" class="form-grid">
        <div class="form-row-2">
          <div class="field"><label>Code</label><input name="code" required placeholder="SAVE15" /></div>
          <div class="field"><label>Type</label><select name="discount_type"><option value="percent">Percent (%)</option><option value="flat">Flat (₹)</option></select></div>
        </div>
        <div class="form-row-2">
          <div class="field"><label>Value</label><input name="discount_value" type="number" required value="15" /></div>
          <div class="field"><label>Min Order (₹)</label><input name="min_order_amount" type="number" value="500" /></div>
        </div>
        <div class="field"><label>Description</label><input name="description" placeholder="15% off on orders ₹500+" /></div>
        <button type="submit" class="btn-primary">Create Coupon</button>
      </form>`
    );
    return;
  }

  if (e.target.id === 'btnApplyPriceFilter') {
    state.filters.minPrice = $('filterMinPrice').value;
    state.filters.maxPrice = $('filterMaxPrice').value;
    state.filters.page = 1;
    await loadProducts();
    renderStorefront();
    return;
  }

  if (e.target.id === 'btnClearFilters') {
    state.filters = {
      search: '',
      category: 'all',
      brand: 'all',
      minRating: '',
      minPrice: '',
      maxPrice: '',
      sort: 'newest',
      inStock: false,
      page: 1,
    };
    $('storeSearchInput').value = '';
    await loadProducts();
    renderCategoryStrip();
    renderStorefront();
    return;
  }

  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;

  const { action, id, cat, code, qty, name, active, min, max } = actionEl.dataset;

  try {
    if (action === 'filter-cat') {
      state.filters.category = cat;
      state.filters.page = 1;
      await loadProducts();
      renderCategoryStrip();
      renderStorefront();
    } else if (action === 'price-preset') {
      state.filters.minPrice = min;
      state.filters.maxPrice = max;
      state.filters.page = 1;
      await loadProducts();
      renderStorefront();
    } else if (action === 'goto-page') {
      state.filters.page = Number(actionEl.dataset.page) || 1;
      await loadProducts();
      renderStorefront();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (action === 'view-product') {
      await navigate('product', { productId: id });
    } else if (action === 'add-to-cart') {
      if (!state.token) {
        state.pendingAfterAuth = { action: 'add-to-cart', id };
        openAuthModal('signin');
        toast('Sign in to add items to your cart');
        return;
      }
      const res = await api('/api/cart', {
        method: 'POST',
        body: JSON.stringify({ productId: id, quantity: 1 }),
      });
      state.cart = res.data.cart;
      updateBadges();
      toast('Added to cart!', 'success');
      if (state.activeView === 'store') renderStorefront();
    } else if (action === 'buy-now') {
      if (!state.token) {
        state.pendingAfterAuth = { action: 'buy-now', id };
        openAuthModal('signin');
        toast('Sign in to proceed to checkout');
        return;
      }
      const res = await api('/api/cart', {
        method: 'POST',
        body: JSON.stringify({ productId: id, quantity: 1 }),
      });
      state.cart = res.data.cart;
      updateBadges();
      await navigate('checkout');
    } else if (action === 'cart-qty') {
      const res = await api(`/api/cart/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity: Number(qty) }),
      });
      state.cart = res.data.cart;
      updateBadges();
      renderCartPage();
    } else if (action === 'cart-remove') {
      const res = await api(`/api/cart/${id}`, { method: 'DELETE' });
      state.cart = res.data.cart;
      updateBadges();
      renderCartPage();
    } else if (action === 'clear-cart') {
      const res = await api('/api/cart', { method: 'DELETE' });
      state.cart = res.data.cart;
      updateBadges();
      renderCartPage();
    } else if (action === 'remove-coupon') {
      const res = await api('/api/cart/coupon', { method: 'DELETE' });
      state.cart = res.data.cart;
      renderCartPage();
      toast('Coupon removed');
    } else if (action === 'apply-promo-chip') {
      if (!state.token) {
        openAuthModal('signin');
        toast('Sign in and add items to apply promo codes');
        return;
      }
      const res = await api('/api/cart/coupon', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      state.cart = res.data.cart;
      toast(`Coupon ${code} applied!`, 'success');
      await navigate('cart');
    } else if (action === 'toggle-wish') {
      if (!state.token) {
        openAuthModal('signin');
        return;
      }
      const res = await api(`/api/wishlist/${id}`, { method: 'POST' });
      await loadWishlist();
      if (state.activeView === 'store') renderStorefront();
      else if (state.activeView === 'product') await renderProductDetailPage(state.selectedProductId);
      else if (state.activeView === 'wishlist') renderWishlistPage();
      toast(res.data.saved ? 'Saved to wishlist' : 'Removed from wishlist');
    } else if (action === 'move-wish-to-cart') {
      const res = await api(`/api/wishlist/${id}/move-to-cart`, { method: 'POST' });
      state.cart = res.data.cart;
      updateBadges();
      await loadWishlist();
      renderWishlistPage();
      toast('Moved to cart!', 'success');
    } else if (action === 'cancel-order') {
      const res = await api(`/api/orders/${id}/cancel`, { method: 'PATCH' });
      toast(res.message, 'success');
      await renderMyOrdersPage();
    } else if (action === 'delete-address') {
      const res = await api(`/api/auth/addresses/${id}`, { method: 'DELETE' });
      state.user = res.data.user;
      renderProfilePage();
      toast('Address removed');
    } else if (action === 'quick-restock') {
      const res = await api(`/api/admin/inventory/${id}/restock`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity: 10, reason: 'Quick restock (+10)' }),
      });
      toast(res.message, 'success');
      await navigate(state.activeView);
    } else if (action === 'edit-product') {
      const prod = state.products.find((p) => p.id === id);
      if (prod) openProductFormModal(prod);
    } else if (action === 'delete-product') {
      if (!confirm(`Delete "${name}"?`)) return;
      await api(`/api/products/${id}`, { method: 'DELETE' });
      toast(`Deleted "${name}"`);
      await navigate('products');
    } else if (action === 'toggle-coupon') {
      await api(`/api/coupons/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: active !== '1' }),
      });
      toast('Coupon updated');
      await renderAdminCoupons();
    } else if (action === 'admin-order-filter') {
      state.adminOrderStatusFilter = actionEl.dataset.status;
      await renderAdminOrders();
    } else if (action === 'admin-order-next') {
      const nextStatus = actionEl.dataset.status;
      const res = await api(`/api/orders/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      toast(res.message, 'success');
      await renderAdminOrders();
    } else if (action === 'view-admin-order') {
      await openAdminOrderDetailsModal(id);
    }
  } catch (err) {
    toast(err.message, 'error');
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.id === 'filterSort') {
    state.filters.sort = e.target.value;
    state.filters.page = 1;
    await loadProducts();
    renderStorefront();
    return;
  }

  if (e.target.id === 'filterBrand') {
    state.filters.brand = e.target.value;
    state.filters.page = 1;
    await loadProducts();
    renderStorefront();
    return;
  }

  if (e.target.id === 'filterInStock') {
    state.filters.inStock = e.target.checked;
    state.filters.page = 1;
    await loadProducts();
    renderStorefront();
    return;
  }

  if (e.target.dataset.action === 'filter-cat-radio') {
    state.filters.category = e.target.value;
    state.filters.page = 1;
    await loadProducts();
    renderCategoryStrip();
    renderStorefront();
    return;
  }

  if (e.target.dataset.action === 'filter-rating-radio') {
    state.filters.minRating = e.target.value;
    state.filters.page = 1;
    await loadProducts();
    renderStorefront();
    return;
  }

  if (e.target.dataset.action === 'select-address') {
    state.selectedAddressText = e.target.value;
    const input = $('checkoutAddressInput');
    if (input) input.value = e.target.value;
    renderCheckoutPage();
    return;
  }

  if (e.target.dataset.action === 'select-payment') {
    state.selectedPaymentMethod = e.target.value;
    renderCheckoutPage();
    return;
  }

  if (e.target.dataset.action === 'admin-order-status') {
    const orderId = e.target.dataset.id;
    const status = e.target.value;
    try {
      const res = await api(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      toast(res.message, 'success');
      await navigate(state.activeView === 'dashboard' ? 'dashboard' : 'admin-orders');
    } catch (err) {
      toast(err.message, 'error');
      await navigate(state.activeView === 'dashboard' ? 'dashboard' : 'admin-orders');
    }
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'checkoutAddressInput') {
    state.selectedAddressText = e.target.value;
  }
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;

  if (form.id === 'storeSearchForm') {
    state.filters.search = $('storeSearchInput').value.trim();
    state.filters.page = 1;
    await navigate('store');
    return;
  }

  if (form.id === 'adminOrderSearchForm') {
    state.adminOrderSearch = new FormData(form).get('search')?.toString().trim() || '';
    await renderAdminOrders();
    return;
  }

  const data = Object.fromEntries(new FormData(form).entries());

  try {
    if (form.id === 'loginForm') {
      await loginWithCredentials(data.email, data.password);
    } else if (form.id === 'registerForm') {
      const res = await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      state.token = res.data.token;
      localStorage.setItem('copper_token', state.token);
      await refreshSession();
      closeModal();
      toast(`Account created! Welcome to Copper, ${res.data.user.name}`, 'success');
      const handled = await completePostAuthFlow();
      if (!handled) await navigate('store');
    } else if (form.id === 'couponForm') {
      const res = await api('/api/cart/coupon', {
        method: 'POST',
        body: JSON.stringify({ code: data.code }),
      });
      state.cart = res.data.cart;
      renderCartPage();
      toast(res.message, 'success');
    } else if (form.id === 'saveAddressForm') {
      const res = await api('/api/auth/addresses', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      state.user = res.data.user;
      state.selectedAddressText = `${data.full_name}, ${data.line1}, ${data.city}, ${data.pincode} (${data.phone})`;
      toast('Delivery address saved!', 'success');
      renderCheckoutPage();
    } else if (form.id === 'placeOrderFinalForm') {
      const addrInput = $('checkoutAddressInput');
      const shippingAddress = addrInput ? addrInput.value.trim() : state.selectedAddressText;
      if (!shippingAddress || shippingAddress.length < 5) {
        toast('Please enter a valid delivery address', 'error');
        if (addrInput) addrInput.focus();
        return;
      }
      const btn = $('btnConfirmPlaceOrder');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Placing Order...';
      }
      const res = await api('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          shipping_address: shippingAddress,
          payment_method: state.selectedPaymentMethod || data.payment_method || 'UPI',
          notes: data.notes || '',
        }),
      });
      state.lastPlacedOrder = res.data.order;
      await loadCart();
      toast(res.message, 'success');
      await navigate('order-success');
    } else if (form.id === 'updateProfileForm') {
      const res = await api('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
      state.user = res.data.user;
      updateChrome();
      toast('Profile updated!', 'success');
    } else if (form.id === 'productForm') {
      const id = form.dataset.id;
      const payload = {
        name: data.name,
        category: data.category,
        price: Number(data.price),
        mrp: data.mrp ? Number(data.mrp) : Number(data.price),
        stock: Number(data.stock),
        image_url: data.image_url,
        description: data.description,
      };
      if (data.sku) payload.sku = data.sku;

      if (id) {
        await api(`/api/products/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        toast('Product updated', 'success');
      } else {
        await api('/api/products', { method: 'POST', body: JSON.stringify(payload) });
        toast('Product created', 'success');
      }
      closeModal();
      await navigate(state.activeView === 'dashboard' ? 'dashboard' : 'products');
    } else if (form.id === 'createCouponForm') {
      await api('/api/coupons', { method: 'POST', body: JSON.stringify(data) });
      closeModal();
      toast('Coupon created', 'success');
      await renderAdminCoupons();
    } else if (form.id === 'reviewForm') {
      if (!state.token) {
        openAuthModal('signin');
        return;
      }
      const productId = form.dataset.productId;
      await api(`/api/products/${productId}/reviews`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      toast('Review submitted!', 'success');
      await renderProductDetailPage(productId);
    }
  } catch (err) {
    toast(err.message, 'error');
    const btn = $('btnConfirmPlaceOrder');
    if (btn) {
      btn.disabled = false;
      btn.textContent = `CONFIRM & PLACE ORDER · ${formatINR(state.cart?.total_amount || 0)}`;
    }
  }
});

// Boot
(async function init() {
  await refreshSession();
  const wantsAdmin = window.location.pathname.startsWith('/admin');
  if (wantsAdmin) {
    if (state.user?.role === 'admin') {
      await navigate('dashboard');
    } else {
      await navigate('store');
      state.pendingAfterAuth = { action: 'go-admin' };
      openAuthModal('signin');
    }
    return;
  }
  await navigate(state.user?.role === 'admin' ? 'dashboard' : 'store');
})();
