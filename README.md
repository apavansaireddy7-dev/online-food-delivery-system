# BiteBox — Online Food Delivery System (Customer & Admin)

A clean, beginner-friendly full-stack **Online Food Delivery System** with separate **Customer** and **Admin** experiences. Built with pure **HTML5, CSS3, and Vanilla JavaScript** on the frontend and **Node.js + Express** on the backend, using a **DynamoDB-ready JSON data layer** so it works completely locally today and migrates cleanly to **AWS EC2, DynamoDB, IAM, and SNS** in Phase 2.

---

## Features

### Customer Website
- Branded navigation bar with live cart counter and responsive mobile menu.
- Modern hero banner featuring local food photography and instant search.
- Search food items by name, description, category, or restaurant.
- Interactive category filter pills (`All`, `Pizza`, `Burgers`, `Biryani`, `Pasta`, `Tacos`, `Noodles`, `Bowls`, `Desserts`).
- Attractive food cards with dish image, restaurant label, rating, prep time, price, and description.
- Add to Cart button that switches to an inline `− / +` quantity stepper.
- Dedicated Cart page with quantity controls, item removal, and automatic subtotal + delivery fee + total calculation.
- Customer registration and login modal powered by bcrypt + JWT.
- Delivery address checkout with server-side price recalculation.
- Order confirmation view displaying order ID, items, address, and total.
- **My Orders** page with live status tracking progress bar (`Pending` → `Confirmed` → `Preparing` → `Out for Delivery` → `Delivered`, plus `Cancelled`).

### Admin Dashboard
- Separate Admin Sign In view (protected with role-based authorization).
- Dashboard overview KPIs: **Total Orders**, **Total Customers**, **Total Food Items**, and **Gross Order Value**.
- **Manage Food**: Add new dishes (with bundled image selector and live preview), Edit existing dishes, toggle availability, and Delete items with confirmation dialog.
- **Orders**: View all customer orders, filter by status, inspect customer name/email/address, and update order status live.
- **Customers**: View registered customer details, join date, order count, and total spent.

---

## Technologies

| Layer | Technology |
| --- | --- |
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Backend | Node.js, Express.js, REST API |
| Authentication & Security | `bcryptjs` (bcrypt hashing), `jsonwebtoken` (JWT), `cors`, `dotenv` |
| Local Data (Phase 1) | JSON-based repository mirroring DynamoDB entities |
| Cloud Roadmap (Phase 2) | AWS EC2, AWS DynamoDB, AWS IAM, AWS SNS |

---

## Project Structure

```text
online-food-delivery-system/
│
├── frontend/
│   ├── index.html
│   ├── src/
│   │   ├── css/
│   │   │   └── style.css
│   │   ├── js/
│   │   │   └── app.js
│   │   └── images/
│   └── package.json
│
├── backend/
│   ├── server.js
│   ├── package.json
│   ├── .env.example
│   ├── routes/
│   │   ├── auth.js
│   │   ├── food.js
│   │   └── orders.js
│   └── data/
│       └── sample-food.json
│
└── README.md
```

---

## DynamoDB-Ready Data Model

During local development, the backend persists data in JSON files under `backend/data/` (seeded from `sample-food.json`). Runtime files (`food-store.json`, `users.json`, `orders.json`) are created automatically as you modify items, register users, or place orders.

### Users (`PK: userId`, `GSI: email`)
- `userId`
- `name`
- `email`
- `passwordHash` (bcrypt hash — never returned in API responses)
- `role` (`"customer"` | `"admin"`)
- `createdAt`

### Food (`PK: foodId`)
- `foodId`
- `name`
- `restaurant`
- `description`
- `price`
- `category`
- `image`
- `rating`
- `prepTime`
- `available`

### Orders (`PK: orderId`, `GSI: customerId`)
- `orderId`
- `customerId`
- `customerName`
- `customerEmail`
- `items` (array of `{ foodId, name, price, quantity, lineTotal, image, restaurant }`)
- `subtotal`
- `deliveryFee`
- `totalAmount` (always recomputed on the server)
- `deliveryAddress`
- `status` (`Pending` | `Confirmed` | `Preparing` | `Out for Delivery` | `Delivered` | `Cancelled`)
- `createdAt`
- `updatedAt`

---

## REST API Endpoints

### Authentication
| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Register a new customer account |
| `POST` | `/api/auth/login` | Public | Log in as customer or admin and receive a JWT |
| `GET` | `/api/auth/me` | Authenticated | Return current logged-in user profile |
| `GET` | `/api/auth/customers` | Admin only | List registered customers and order stats |

### Food Menu
| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/food` | Public | List food items (supports `?search=`, `?category=`, `?available=true`) |
| `GET` | `/api/food/:id` | Public | Get a single food item by `foodId` |
| `POST` | `/api/food` | Admin only | Create a new food item |
| `PUT` | `/api/food/:id` | Admin only | Update an existing food item |
| `DELETE` | `/api/food/:id` | Admin only | Delete a food item |

### Orders
| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/orders` | Authenticated | Place a new order (totals recomputed server-side) |
| `GET` | `/api/orders` | Authenticated | Customers see their own orders; Admins see all orders |
| `GET` | `/api/orders/:id` | Authenticated | View a single order (owner or Admin only) |
| `PUT` | `/api/orders/:id/status` | Admin only | Update order status |

### Health Check
| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | API status and storage mode info |

---

## Security Highlights

- Passwords are hashed using **bcrypt** (`bcryptjs`, 10 salt rounds). Plain-text passwords are never stored.
- Stateless **JWT authentication** with role-based middleware (`authenticate` and `requireAdmin`).
- Public registration strictly assigns `role: "customer"`.
- No hardcoded production admin credentials — dev admin bootstrap reads strictly from `backend/.env`.
- All request payloads, prices, image URLs, order quantities, and status transitions are validated on the backend.
- Order totals are always calculated on the server from authoritative menu prices.
- No secret keys are ever exposed in frontend code.
- Frontend escapes dynamic text (`escapeHtml`) and validates image URLs to prevent XSS.

---

## Local Setup & Testing Instructions

### Prerequisites
- **Node.js 18+** (Node 22 recommended) and `npm`

### 1. Install Node.js dependencies
From the repository root:

```bash
cd backend
npm install
```

*(The frontend uses pure HTML, CSS, and Vanilla JS with a built-in zero-dependency Node static server, so no `npm install` is required in `frontend/`.)*

### 2. Configure environment variables (including safe dev admin setup)
Inside `backend/`, copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Edit `backend/.env`:
- Generate a random `JWT_SECRET`:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```
- To enable automatic creation of a **development-only admin account**, set:
  ```env
  ADMIN_SETUP_ENABLED=true
  ADMIN_NAME=Kitchen Admin
  ADMIN_EMAIL=admin@bitebox.local
  ADMIN_PASSWORD=your-strong-local-password
  ```
  > Never commit `backend/.env` and disable `ADMIN_SETUP_ENABLED` in production.

### 3. Start the backend server
```bash
cd backend
npm start
```
The API runs at `http://localhost:5000` (health check: `http://localhost:5000/api/health`).

### 4. Open the frontend
In a second terminal:
```bash
cd frontend
npm start
```
Open `http://localhost:3000` in your browser. The built-in dev server serves the static frontend and automatically proxies `/api/*` requests to `http://127.0.0.1:5000` (configurable via `API_PROXY_TARGET`).

### 5. Create a customer account
1. Click **Sign In** in the top navigation bar.
2. Switch to the **Create Account** tab.
3. Enter your name, email, and a password (6+ characters), then click **Create Customer Account**.

### 6. Log in as admin
1. Click **Admin Dashboard** in the navigation bar (if signed in as a customer, click **Logout** first).
2. Enter the `ADMIN_EMAIL` and `ADMIN_PASSWORD` you configured in `backend/.env`.
3. Click **Sign In to Dashboard**.

### 7. Add food items (Admin)
1. In the Admin Dashboard, click **+ Add Food Item**.
2. Fill in the dish name, restaurant, category, price, description, and choose a bundled image (or enter an `http(s)` URL / `src/images/...` path).
3. Click **Save Food Item**. Return to **Menu** to confirm it appears live for customers.

### 8. Place a customer order
1. Sign in with your customer account on the **Menu** page.
2. Search or filter categories and click **+ Add to Cart** on one or more dishes.
3. Open **Cart**, adjust quantities with `−` / `+`, enter a delivery address, and click **Place Order**.
4. View the **Order Confirmation** screen and click **Track My Orders**.

### 9. Update order status from Admin Dashboard
1. Sign in to **Admin Dashboard** and stay on the **Orders** tab.
2. Use the status dropdown on the customer's order to move it through `Confirmed` → `Preparing` → `Out for Delivery` → `Delivered` (or `Cancelled`).
3. Switch back to **My Orders** as the customer and click **↻ Refresh Status** to see the live progress tracker update.

---

## Phase 2: AWS Integration Roadmap

The backend repository interface (`app.locals.store`) and notification hook (`app.locals.notifyOrderEvent`) in `backend/server.js` are structured so you can migrate without rewriting routes or frontend code:

1. **AWS EC2**: Host the Node.js/Express backend behind Nginx or a Load Balancer; serve `frontend/` via Nginx or S3 + CloudFront.
2. **AWS DynamoDB**: Replace the JSON repository methods in `backend/server.js` with `@aws-sdk/lib-dynamodb` (`GetCommand`, `PutCommand`, `ScanCommand`, `QueryCommand`, `UpdateCommand`, `DeleteCommand`) for the `Users`, `Food`, and `Orders` tables.
3. **AWS IAM**: Attach an IAM instance role to EC2 with least-privilege permissions for the three DynamoDB tables and `sns:Publish`. Never hardcode AWS access keys.
4. **AWS SNS**: Implement `PublishCommand` inside `app.locals.notifyOrderEvent` in `backend/server.js` to send order confirmation and status update notifications.
