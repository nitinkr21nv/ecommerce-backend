# Copper — E-Commerce Backend API & Storefront

A full-stack e-commerce application powered by **Node.js**, **Express**, **MongoDB + Mongoose**, **bcryptjs**, **JWT**, and **Zod**, featuring a Flipkart-style customer storefront, 4-step checkout, order tracking, and the Copper Admin Dashboard.

## Live Demo

- **Live Storefront:** https://copper-ecommerce.onrender.com
- **Live Admin Dashboard:** https://copper-ecommerce.onrender.com/admin
- **API Health Check:** https://copper-ecommerce.onrender.com/api/health

> [!NOTE]
> Hosted on Render's free tier — the first request after inactivity may take ~30–50 seconds to wake up.

### Demo Credentials
| Role | Name | Email | Password |
| :--- | :--- | :--- | :--- |
| **Admin** | Shashwat | `shashwat@copper.store` | `Admin@123` |
| **Customer** | Priya Sharma | `priya@example.com` | `Customer@123` |

You can also register any new customer account directly via **Login / Sign Up → Create Account** (stored in MongoDB with bcrypt-hashed passwords).

## Local Setup

### Prerequisites
- **Node.js** v20+
- **MongoDB** running locally on `mongodb://127.0.0.1:27017` (or set `MONGO_URI` in `.env`)

```bash
npm install
npm start
```

Open `http://localhost:3000` in your browser.

## API Endpoints

### Authentication (`/api/auth`)
- `POST /api/auth/register` — Register customer account (`bcrypt` + JWT)
- `POST /api/auth/login` — Log in and obtain JWT Bearer token
- `GET /api/auth/me` / `PATCH /api/auth/me` — View or update profile
- `POST /api/auth/addresses` / `DELETE /api/auth/addresses/:addressId` — Manage saved delivery addresses
- `POST /api/auth/change-password` — Change password

### Products (`/api/products`)
- `GET /api/products` — List, search, filter by category, brand, rating & price range, sort & paginate
- `GET /api/products/categories` — List active categories
- `GET /api/products/:id` — Product details & reviews
- `POST /api/products` — Create product (**Admin**)
- `PUT` / `PATCH /api/products/:id` — Edit product (**Admin**)
- `DELETE /api/products/:id` — Delete product (**Admin**)

### Shopping Cart (`/api/cart`)
- `GET /api/cart` — View cart with server-calculated subtotal, discount, shipping & total
- `POST /api/cart` — Add product to cart
- `PATCH` / `PUT /api/cart/:productId` — Update quantity (`0` removes item)
- `DELETE /api/cart/:productId` — Remove item from cart
- `DELETE /api/cart` — Clear cart
- `POST /api/cart/coupon` / `DELETE /api/cart/coupon` — Apply or remove promo code (`COPPER10`, `WELCOME200`, `FREESHIP`)

### Orders (`/api/orders`)
- `POST /api/orders` — Place order from cart (verifies stock & atomically reduces inventory)
- `GET /api/orders/my-orders` — View own orders
- `GET /api/orders/:id` — View order details
- `PATCH /api/orders/:id/cancel` — Cancel `Pending` / `Processing` order & restore stock
- `GET /api/orders` — List all orders (**Admin**)
- `PATCH /api/orders/:id/status` — Update order status (`Pending`, `Processing`, `Shipped`, `Delivered`, `Cancelled`) (**Admin**)

### Reviews, Wishlist, Coupons & Admin
- `GET` / `POST /api/products/:productId/reviews`
- `GET /api/wishlist`, `POST` / `DELETE /api/wishlist/:productId`, `POST /api/wishlist/:productId/move-to-cart`
- `GET /api/coupons/active`, Admin `GET` / `POST /api/coupons`, `PATCH /api/coupons/:id`
- `GET /api/admin/dashboard`, `GET /api/admin/customers`, `GET /api/admin/inventory/alerts`, `PATCH /api/admin/inventory/:productId/restock`, `GET /api/admin/inventory/logs`

## Running Tests

```bash
npm test
```
