const pg = require('pg');

const pool = new pg.Pool({
  user: 'dol',
  password: '',
  host: 'localhost',
  port: 5432,
  database: 'quickbites_db'
});

pool.query('SELECT NOW()', (err, result) => {
  if (err) {
    console.error('❌ PostgreSQL Connection Failed:', err.message);
  } else {
    console.log('✅ Connected to PostgreSQL');
  }
});

module.exports = pool;
