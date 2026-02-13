const express = require('express');
const promClient = require('prom-client');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// ==================== METRICS ====================
const httpRequestDuration = new promClient.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests',
  labelNames: ['method', 'route', 'status_code']
});

const notificationsSent = new promClient.Counter({
  name: 'notifications_sent_total',
  help: 'Total notifications sent',
  labelNames: ['type', 'status']
});

promClient.register.registerMetric(httpRequestDuration);
promClient.register.registerMetric(notificationsSent);

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = (Date.now() - start) / 1000;
    httpRequestDuration.labels(req.method, req.path, res.statusCode).observe(duration);
  });
  next();
});

const notifications = new Map();
let counter = 1;

app.get('/health', (req, res) => {
  res.json({ status: 'UP', service: 'notification-service' });
});

app.post('/send', (req, res) => {
  try {
    const { userId, type, message, recipient } = req.body;
    if (!userId || !type || !message) {
      notificationsSent.labels(type || 'unknown', 'error').inc();
      return res.status(400).json({ error: 'Missing fields' });
    }
    const notifId = String(counter++);
    const notif = { 
      id: notifId, 
      userId, 
      type, 
      message, 
      recipient, 
      status: 'sent', 
      sentAt: new Date().toISOString() 
    };
    notifications.set(notifId, notif);
    notificationsSent.labels(type, 'success').inc();
    res.status(200).json({ message: 'Notification sent', notification: notif });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: 'Failed to send notification' });
  }
});

app.get('/notifications/:userId', (req, res) => {
  try {
    const userNotifs = Array.from(notifications.values()).filter(n => n.userId === req.params.userId);
    res.json({ count: userNotifs.length, notifications: userNotifs });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch notifications' });
  }
});

// ==================== METRICS ENDPOINT ====================
app.get('/metrics', async (req, res) => {
  res.set('Content-Type', promClient.register.contentType);
  res.end(await promClient.register.metrics());
});

const PORT = process.env.PORT || 3004;
app.listen(PORT, () => {
  console.log(`✅ Notification Service listening on port ${PORT}`);
});
