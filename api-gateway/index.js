const express = require('express');
const axios = require('axios');
const promClient = require('prom-client');
const cors = require('cors');

const app = express();

// Metrics - ADD HELP PARAMETER
const httpRequestDuration = new promClient.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.1, 0.5, 1, 2, 5]
});
promClient.register.registerMetric(httpRequestDuration);

// Middleware
app.use(cors());
app.use(express.json());

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = (Date.now() - start) / 1000;
    httpRequestDuration.labels(req.method, req.path, res.statusCode).observe(duration);
  });
  next();
});

// Service URLs
const SERVICES = {
  user: process.env.USER_SERVICE_URL || 'http://localhost:3001',
  restaurant: process.env.RESTAURANT_SERVICE_URL || 'http://localhost:3002',
  order: process.env.ORDER_SERVICE_URL || 'http://localhost:3003',
  notification: process.env.NOTIFICATION_SERVICE_URL || 'http://localhost:3004'
};

// Health
app.get('/health', (req, res) => {
  res.json({
    status: 'UP',
    service: 'api-gateway',
    timestamp: new Date().toISOString()
  });
});

// User Routes
app.post('/api/users/register', async (req, res) => {
  try {
    const response = await axios.post(`${SERVICES.user}/register`, req.body);
    res.json(response.data);
  } catch (error) {
    res.status(error.response?.status || 500).json({
      error: error.response?.data?.message || 'Registration failed'
    });
  }
});

app.post('/api/users/login', async (req, res) => {
  try {
    const response = await axios.post(`${SERVICES.user}/login`, req.body);
    res.json(response.data);
  } catch (error) {
    res.status(error.response?.status || 500).json({
      error: error.response?.data?.message || 'Login failed'
    });
  }
});

app.get('/api/users/:id', async (req, res) => {
  try {
    const response = await axios.get(`${SERVICES.user}/users/${req.params.id}`);
    res.json(response.data);
  } catch (error) {
    res.status(error.response?.status || 500).json({
      error: 'Failed to fetch user'
    });
  }
});

// Restaurant Routes
app.get('/api/restaurants', async (req, res) => {
  try {
    const response = await axios.get(`${SERVICES.restaurant}/restaurants`);
    res.json(response.data);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch restaurants' });
  }
});

app.get('/api/restaurants/:id/menu', async (req, res) => {
  try {
    const response = await axios.get(`${SERVICES.restaurant}/restaurants/${req.params.id}/menu`);
    res.json(response.data);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch menu' });
  }
});

// Order Routes
app.post('/api/orders', async (req, res) => {
  try {
    const response = await axios.post(`${SERVICES.order}/orders`, req.body);
    res.status(201).json(response.data);
  } catch (error) {
    res.status(error.response?.status || 500).json({
      error: 'Failed to create order'
    });
  }
});

app.get('/api/orders/:id', async (req, res) => {
  try {
    const response = await axios.get(`${SERVICES.order}/orders/${req.params.id}`);
    res.json(response.data);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch order' });
  }
});

// Metrics endpoint
app.get('/metrics', async (req, res) => {
  res.set('Content-Type', promClient.register.contentType);
  res.end(await promClient.register.metrics());
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: 'Route not found',
    path: req.path
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error('Error:', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// Server startup
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✅ API Gateway listening on port ${PORT}`);
  console.log('Services:', SERVICES);
});
