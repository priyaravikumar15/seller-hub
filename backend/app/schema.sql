-- Seller Hub database schema (PostgreSQL 13+). Safe to run many times.

CREATE TABLE IF NOT EXISTS sellers (
  id               SERIAL PRIMARY KEY,
  business_name    TEXT NOT NULL,
  shop_slug        TEXT NOT NULL UNIQUE,
  order_prefix     TEXT NOT NULL DEFAULT 'OR',
  logo_url         TEXT,
  whatsapp_number  TEXT,
  instagram_handle TEXT,
  upi_id           TEXT,
  address          TEXT,
  hashtags         TEXT NOT NULL DEFAULT '',
  bill_footer      TEXT NOT NULL DEFAULT 'Thank you for shopping with us!',
  demo_integrations BOOLEAN NOT NULL DEFAULT TRUE,
  order_seq        INT NOT NULL DEFAULT 1000,
  bill_seq         INT NOT NULL DEFAULT 100,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  seller_id     INT NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('owner','staff')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS integrations (
  id           SERIAL PRIMARY KEY,
  seller_id    INT NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('instagram','whatsapp')),
  account_id   TEXT,
  catalog_id   TEXT,
  access_token TEXT,
  connected    BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (seller_id, kind)
);

CREATE TABLE IF NOT EXISTS products (
  id                  SERIAL PRIMARY KEY,
  seller_id           INT NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  code                TEXT NOT NULL,
  name                TEXT NOT NULL,
  category            TEXT NOT NULL DEFAULT 'Other',
  description         TEXT NOT NULL DEFAULT '',
  cost_price          NUMERIC(10,2) NOT NULL DEFAULT 0,
  selling_price       NUMERIC(10,2) NOT NULL CHECK (selling_price >= 0),
  low_stock_threshold INT NOT NULL DEFAULT 5,
  photo_urls          TEXT[] NOT NULL DEFAULT '{}',
  is_live             BOOLEAN NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (seller_id, code)
);

CREATE TABLE IF NOT EXISTS locations (
  id        SERIAL PRIMARY KEY,
  seller_id INT NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  type      TEXT NOT NULL CHECK (type IN ('online','store','warehouse'))
);

CREATE TABLE IF NOT EXISTS stock_levels (
  id          SERIAL PRIMARY KEY,
  product_id  INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  location_id INT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  quantity    INT NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  reserved    INT NOT NULL DEFAULT 0 CHECK (reserved >= 0 AND reserved <= quantity),
  UNIQUE (product_id, location_id)
);

CREATE TABLE IF NOT EXISTS product_channels (
  id            SERIAL PRIMARY KEY,
  product_id    INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  channel       TEXT NOT NULL CHECK (channel IN ('shop','instagram','whatsapp_catalog')),
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','posting','live','failed','simulated')),
  external_id   TEXT,
  error_message TEXT,
  published_at  TIMESTAMPTZ,
  UNIQUE (product_id, channel)
);

CREATE TABLE IF NOT EXISTS customers (
  id                SERIAL PRIMARY KEY,
  seller_id         INT NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  phone             TEXT NOT NULL,
  address           TEXT NOT NULL DEFAULT '',
  city              TEXT NOT NULL DEFAULT '',
  pincode           TEXT NOT NULL DEFAULT '',
  source_first_seen TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (seller_id, phone)
);

CREATE TABLE IF NOT EXISTS events (
  id         SERIAL PRIMARY KEY,
  seller_id  INT NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  place      TEXT NOT NULL DEFAULT '',
  event_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ref_code   TEXT NOT NULL,
  qr_scans   INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (seller_id, ref_code)
);

CREATE TABLE IF NOT EXISTS orders (
  id             SERIAL PRIMARY KEY,
  seller_id      INT NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  order_number   TEXT NOT NULL,
  customer_id    INT REFERENCES customers(id) ON DELETE SET NULL,
  source         TEXT NOT NULL CHECK (source IN ('shop','instagram','whatsapp','phone','stall')),
  status         TEXT NOT NULL CHECK (status IN ('placed','confirmed','packed','shipped','out_for_delivery','delivered','cancelled','returned','declined')),
  subtotal       NUMERIC(10,2) NOT NULL DEFAULT 0,
  shipping_fee   NUMERIC(10,2) NOT NULL DEFAULT 0,
  total          NUMERIC(10,2) NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending','advance','paid')),
  payment_method TEXT CHECK (payment_method IN ('upi','cash','card')),
  advance_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  notes          TEXT NOT NULL DEFAULT '',
  event_id       INT REFERENCES events(id) ON DELETE SET NULL,
  location_id    INT REFERENCES locations(id) ON DELETE SET NULL,
  bill_sent      BOOLEAN NOT NULL DEFAULT FALSE,
  delivered_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (seller_id, order_number)
);

CREATE TABLE IF NOT EXISTS order_items (
  id           SERIAL PRIMARY KEY,
  order_id     INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id   INT REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  quantity     INT NOT NULL CHECK (quantity > 0),
  unit_price   NUMERIC(10,2) NOT NULL,
  unit_cost    NUMERIC(10,2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS shipments (
  id                SERIAL PRIMARY KEY,
  order_id          INT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  courier_name      TEXT NOT NULL,
  tracking_id       TEXT NOT NULL,
  tracking_url      TEXT,
  shipped_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  expected_delivery DATE,
  delivered_at      TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS order_events (
  id         SERIAL PRIMARY KEY,
  order_id   INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status     TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- change = change in AVAILABLE stock (quantity - reserved) at that location
CREATE TABLE IF NOT EXISTS stock_movements (
  id          SERIAL PRIMARY KEY,
  seller_id   INT NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  product_id  INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  location_id INT REFERENCES locations(id) ON DELETE SET NULL,
  change      INT NOT NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('received','order_reserved','order_cancelled','order_returned','stall_sale','transfer','bulk_upload','adjustment')),
  reference   TEXT NOT NULL DEFAULT '',
  created_by  INT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
  id           SERIAL PRIMARY KEY,
  seller_id    INT NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  type         TEXT NOT NULL CHECK (type IN ('new_order','low_stock','delivery_delay')),
  title        TEXT NOT NULL,
  body         TEXT NOT NULL DEFAULT '',
  reference_id INT,
  is_read      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_seller ON products(seller_id);
CREATE INDEX IF NOT EXISTS idx_orders_seller_status ON orders(seller_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_seller_created ON orders(seller_id, created_at);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_moves_seller ON stock_movements(seller_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notif_seller ON notifications(seller_id, is_read);
