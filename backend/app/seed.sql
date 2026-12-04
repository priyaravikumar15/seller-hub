-- Demo data for Cheapokart. Runs only when the database has no sellers.
-- Login: demo@cheapokart.in / demo1234  (staff: staff@cheapokart.in / demo1234)
DO $$
DECLARE
  sid INT; uid INT; l_on INT; l_st INT; ev INT;
  pids INT[] := '{}'; pid INT; cid INT; oid INT; i INT;
  pw TEXT := 'pbkdf2$200000$5c1f0a9e3b7d4c2a8e6f1b0d9a7c3e5f$4707796e11f2a118564923c8641b2496f14689ddf763832802707cb6feae2fa1';
  prod RECORD;
  ord RECORD;
  flow TEXT[] := ARRAY['placed','confirmed','packed','shipped','out_for_delivery','delivered'];
  k INT;
BEGIN
  IF EXISTS (SELECT 1 FROM sellers) THEN RETURN; END IF;

  INSERT INTO sellers (business_name, shop_slug, order_prefix, whatsapp_number, instagram_handle, upi_id, address, hashtags, order_seq, bill_seq)
  VALUES ('Cheapokart', 'cheapokart', 'CK', '9876543210', 'cheapokart', 'cheapokart@upi', 'Chennai, Tamil Nadu',
          '#cheapokart #jewellery #chennai #fashionjewellery', 1000, 100)
  RETURNING id INTO sid;

  INSERT INTO users (seller_id, name, email, password_hash, role) VALUES (sid, 'Cheapokart Owner', 'demo@cheapokart.in', pw, 'owner') RETURNING id INTO uid;
  INSERT INTO users (seller_id, name, email, password_hash, role) VALUES (sid, 'Stall Staff', 'staff@cheapokart.in', pw, 'staff');
  INSERT INTO locations (seller_id, name, type) VALUES (sid, 'Online stock', 'online') RETURNING id INTO l_on;
  INSERT INTO locations (seller_id, name, type) VALUES (sid, 'Store / stall stock', 'store') RETURNING id INTO l_st;
  INSERT INTO integrations (seller_id, kind) VALUES (sid, 'instagram'), (sid, 'whatsapp');

  FOR prod IN SELECT * FROM (VALUES
    ('KE01','Kundan drop earrings','Earrings',180,449,10,4),
    ('OJ02','Oxidised jhumkas','Earrings',95,249,22,10),
    ('TN03','Temple necklace set','Necklace',620,1499,4,2),
    ('AD04','AD stone ring','Rings',70,199,18,7),
    ('BG05','Glass bangles set of 12','Bangles',110,299,2,1),
    ('AT06','Anti-tarnish chain','Chains',150,399,12,6),
    ('PM07','Pearl mala','Necklace',260,699,6,3),
    ('AN09','Silver-look anklets','Anklets',140,349,3,1)
  ) AS t(code,name,cat,cost,price,q_on,q_st)
  LOOP
    INSERT INTO products (seller_id, code, name, category, description, cost_price, selling_price, is_live)
    VALUES (sid, prod.code, prod.name, prod.cat, 'Handpicked ' || lower(prod.cat) || ' from Cheapokart.', prod.cost, prod.price, TRUE)
    RETURNING id INTO pid;
    pids := pids || pid;
    INSERT INTO stock_levels (product_id, location_id, quantity) VALUES (pid, l_on, prod.q_on), (pid, l_st, prod.q_st);
    INSERT INTO stock_movements (seller_id, product_id, location_id, change, reason, reference, created_by, created_at)
    VALUES (sid, pid, l_on, prod.q_on, 'received', 'Opening stock', uid, now() - interval '20 days'),
           (sid, pid, l_st, prod.q_st, 'received', 'Opening stock', uid, now() - interval '20 days');
    INSERT INTO product_channels (product_id, channel, status, published_at) VALUES (pid, 'shop', 'live', now() - interval '20 days');
  END LOOP;

  -- Online orders: one per row. step = index in flow; 7 = cancelled
  FOR ord IN SELECT * FROM (VALUES
    ('Harini G','9841066677','instagram', 5, 1, 1, 0.1),
    ('Pooja T','9677077788','shop', 1, 1, 1, 0.4),
    ('Meena V','9952044455','whatsapp', 2, 3, 2, 1),
    ('Anitha K','9790033344','phone', 7, 1, 3, 2),
    ('Kavya R','9840011122','whatsapp', 3, 1, 4, 3),
    ('Divya M','9884022233','instagram', 1, 2, 5, 4),
    ('Lakshmi P','9003311223','instagram', 6, 1, 4, 6),
    ('Swathi B','9003055566','shop', 6, 1, 6, 9),
    ('Revathi N','9845512345','whatsapp', 4, 2, 7, 12),
    ('Janani L','9962011223','instagram', 2, 1, 6, 15)
  ) AS t(cname, phone, src, pidx, qty, step, days_ago)
  LOOP
    INSERT INTO customers (seller_id, name, phone, address, city, pincode, source_first_seen, created_at)
    VALUES (sid, ord.cname, ord.phone, '12, Sample Street', 'Chennai', '600040', ord.src, now() - make_interval(days => ord.days_ago::int))
    ON CONFLICT (seller_id, phone) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO cid;
    SELECT * INTO prod FROM products WHERE id = pids[ord.pidx];
    UPDATE sellers SET order_seq = order_seq + 1 WHERE id = sid RETURNING order_seq INTO i;
    INSERT INTO orders (seller_id, order_number, customer_id, source, status, subtotal, shipping_fee, total, payment_status, payment_method,
                        location_id, delivered_at, created_at)
    VALUES (sid, 'CK' || i, cid, ord.src,
            CASE WHEN ord.step = 7 THEN 'cancelled' ELSE flow[ord.step] END,
            prod.selling_price * ord.qty, 60, prod.selling_price * ord.qty + 60,
            CASE WHEN ord.step = 6 THEN 'paid' WHEN ord.step IN (3,4) THEN 'advance' ELSE 'pending' END,
            CASE WHEN ord.step >= 3 AND ord.step <= 6 THEN 'upi' ELSE NULL END,
            l_on,
            CASE WHEN ord.step = 6 THEN now() - make_interval(days => greatest(ord.days_ago::int - 4, 0)) END,
            now() - make_interval(hours => (ord.days_ago * 24)::int))
    RETURNING id INTO oid;
    UPDATE orders SET advance_amount = round(total / 2) WHERE id = oid AND payment_status = 'advance';
    INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, unit_cost)
    VALUES (oid, prod.id, prod.name, ord.qty, prod.selling_price, prod.cost_price);

    -- timeline events
    FOR k IN 1 .. CASE WHEN ord.step = 7 THEN 2 ELSE ord.step END LOOP
      INSERT INTO order_events (order_id, status, note, created_at)
      VALUES (oid, flow[k], '', now() - make_interval(hours => (ord.days_ago * 24)::int) + make_interval(hours => (k - 1) * 14));
    END LOOP;
    IF ord.step = 7 THEN
      INSERT INTO order_events (order_id, status, note, created_at) VALUES (oid, 'cancelled', 'Customer changed mind', now() - make_interval(days => ord.days_ago::int - 1));
    END IF;

    -- stock: confirmed/packed hold a reservation; shipped and later already left the shelf
    IF ord.step IN (2,3) THEN
      UPDATE stock_levels SET quantity = quantity + ord.qty, reserved = reserved + ord.qty WHERE product_id = prod.id AND location_id = l_on;
      INSERT INTO stock_movements (seller_id, product_id, location_id, change, reason, reference, created_by, created_at)
      VALUES (sid, prod.id, l_on, -ord.qty, 'order_reserved', 'CK' || i, uid, now() - make_interval(days => ord.days_ago::int));
    END IF;

    IF ord.step IN (4,5,6) THEN
      INSERT INTO shipments (order_id, courier_name, tracking_id, tracking_url, shipped_at, expected_delivery, delivered_at)
      VALUES (oid,
              (ARRAY['DTDC','Delhivery','India Post','Professional Couriers'])[1 + (i % 4)],
              'TRK' || (700000000 + i * 7919),
              NULL,
              now() - make_interval(days => greatest(ord.days_ago::int - 1, 0)),
              (now() - make_interval(days => ord.days_ago::int) + interval '4 days')::date,
              CASE WHEN ord.step = 6 THEN now() - make_interval(days => greatest(ord.days_ago::int - 4, 0)) END);
    END IF;
  END LOOP;

  -- One past stall event with three bills
  INSERT INTO events (seller_id, name, place, event_date, ref_code, qr_scans)
  VALUES (sid, 'Weekend Bazaar', 'Anna Nagar', current_date - 7, 'weekend-bazaar', 23) RETURNING id INTO ev;
  FOR ord IN SELECT * FROM (VALUES
    ('Keerthana J','9791122334', 2, 2, 'upi'),
    ('Nandhini S','9840099887', 1, 1, 'cash'),
    ('Aishwarya C','9884455667', 6, 1, 'upi')
  ) AS t(cname, phone, pidx, qty, pm)
  LOOP
    INSERT INTO customers (seller_id, name, phone, source_first_seen, created_at)
    VALUES (sid, ord.cname, ord.phone, 'stall', now() - interval '7 days') RETURNING id INTO cid;
    SELECT * INTO prod FROM products WHERE id = pids[ord.pidx];
    UPDATE sellers SET bill_seq = bill_seq + 1 WHERE id = sid RETURNING bill_seq INTO i;
    INSERT INTO orders (seller_id, order_number, customer_id, source, status, subtotal, total, payment_status, payment_method,
                        event_id, location_id, bill_sent, delivered_at, created_at)
    VALUES (sid, 'B' || i, cid, 'stall', 'delivered', prod.selling_price * ord.qty, prod.selling_price * ord.qty, 'paid', ord.pm,
            ev, l_st, TRUE, now() - interval '7 days', now() - interval '7 days')
    RETURNING id INTO oid;
    INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, unit_cost)
    VALUES (oid, prod.id, prod.name, ord.qty, prod.selling_price, prod.cost_price);
    INSERT INTO order_events (order_id, status, note, created_at) VALUES (oid, 'delivered', 'Stall bill', now() - interval '7 days');
    INSERT INTO stock_movements (seller_id, product_id, location_id, change, reason, reference, created_by, created_at)
    VALUES (sid, prod.id, l_st, -ord.qty, 'stall_sale', 'B' || i, uid, now() - interval '7 days');
  END LOOP;

  INSERT INTO notifications (seller_id, type, title, body, reference_id, created_at)
  SELECT sid, 'new_order', 'New order ' || o.order_number, c.name || ' via ' || o.source, o.id, o.created_at
  FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.seller_id = sid AND o.status = 'placed';
  INSERT INTO notifications (seller_id, type, title, body, reference_id)
  SELECT sid, 'low_stock', 'Low stock: ' || p.name, 'Only a few pieces left', p.id
  FROM products p WHERE p.seller_id = sid AND p.code IN ('BG05','AN09');
END $$;
