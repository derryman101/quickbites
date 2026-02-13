const express = require('express');
const cors = require('cors');
const promClient = require('prom-client');
const pool = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

// ==================== METRICS ====================
const httpRequestDuration = new promClient.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests',
  labelNames: ['method', 'route', 'status_code']
});

const ordersCreated = new promClient.Counter({
  name: 'orders_created_total',
  help: 'Total orders created',
  labelNames: ['status']
});

promClient.register.registerMetric(httpRequestDuration);
promClient.register.registerMetric(ordersCreated);

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = (Date.now() - start) / 1000;
    httpRequestDuration.labels(req.method, req.path, res.statusCode).observe(duration);
  });
  next();
});

app.get('/health', (req, res) => {
  res.json({ status: 'UP', service: 'order-service' });
});

app.post('/orders', async (req, res) => {
  const client = await pool.connect();
  try {
    const { userId, restaurantId, items, deliveryAddress, totalAmount } = req.body;
    if (!userId || !restaurantId || !items || !deliveryAddress) {
      ordersCreated.labels('error').inc();
      return res.status(400).json({ error: 'Missing required fields' });
    }
    await client.query('BEGIN');
    const orderResult = await client.query(
      'INSERT INTO orders (user_id, restaurant_id, status, total_amount, delivery_address) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [userId, restaurantId, 'pending', totalAmount, deliveryAddress]
    );
    const order = orderResult.rows[0];
    for (const item of items) {
      await client.query(
        'INSERT INTO order_items (order_id, menu_item_id, quantity, price) VALUES ($1, $2, $3, $4)',
        [order.id, item.menuItemId, item.quantity, item.price]
      );
    }
    await client.query('COMMIT');
    ordersCreated.labels('success').inc();
    res.status(201).json({ message: 'Order created', order });
  } catch (error) {
    await client.query('ROLLBACK');
    ordersCreated.labels('error').inc();
    console.error('Order error:', error);
    res.status(500).json({ error: 'Failed to create order' });
  } finally {
    client.release();
  }
});

app.get('/orders/:id', async (req, res) => {
  try {
    const orderResult = await pool.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
    if (orderResult.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }
    const order = orderResult.rows[0];
    const itemsResult = await pool.query(
      'SELECT oi.*, m.name FROM order_items oi JOIN menu_items m ON oi.menu_item_id = m.id WHERE oi.order_id = $1',
      [req.params.id]
    );
    res.json({ ...order, items: itemsResult.rows });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: 'Failed to fetch order' });
  }
});

app.get('/users/:userId/orders', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC',
      [req.params.userId]
    );
    res.json({ count: result.rows.length, orders: result.rows });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

app.patch('/orders/:id/status', async (req, res) => {
  try {
    const { status } = req.body;
    const result = await pool.query(
      'UPDATE orders SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
      [status, req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }
    res.json({ message: 'Order status updated', order: result.rows[0] });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: 'Failed to update order' });
  }
});

app.get('/metrics', async (req, res) => {
  res.set('Content-Type', promClient.register.contentType);
  res.end(await promClient.register.metrics());
});

const PORT = process.env.PORT || 3003;
app.listen(PORT, () => {
  console.log(`✅ Order Service listening on port ${PORT}`);
});
