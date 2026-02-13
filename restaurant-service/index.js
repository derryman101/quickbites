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

promClient.register.registerMetric(httpRequestDuration);

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = (Date.now() - start) / 1000;
    httpRequestDuration.labels(req.method, req.path, res.statusCode).observe(duration);
  });
  next();
});

app.get('/health', (req, res) => {
  res.json({ status: 'UP', service: 'restaurant-service' });
});

app.get('/restaurants', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, name, address, rating FROM restaurants ORDER BY rating DESC'
    );
    res.json({ count: result.rows.length, restaurants: result.rows });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: 'Failed to fetch restaurants' });
  }
});

app.get('/restaurants/:id', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, name, address, rating FROM restaurants WHERE id = $1',
      [req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: 'Failed to fetch restaurant' });
  }
});

app.get('/restaurants/:id/menu', async (req, res) => {
  try {
    const restaurantResult = await pool.query(
      'SELECT id, name FROM restaurants WHERE id = $1',
      [req.params.id]
    );
    if (restaurantResult.rows.length === 0) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }
    const menuResult = await pool.query(
      'SELECT id, name, price, description FROM menu_items WHERE restaurant_id = $1 ORDER BY name',
      [req.params.id]
    );
    res.json({
      restaurantId: req.params.id,
      restaurantName: restaurantResult.rows[0].name,
      menu: menuResult.rows
    });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: 'Failed to fetch menu' });
  }
});

app.get('/metrics', async (req, res) => {
  res.set('Content-Type', promClient.register.contentType);
  res.end(await promClient.register.metrics());
});

const PORT = process.env.PORT || 3002;
app.listen(PORT, () => {
  console.log(`✅ Restaurant Service listening on port ${PORT}`);
});
