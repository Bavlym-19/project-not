const express = require('express');
const { Pool } = require('pg');
const path = require('path');

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ===== Config =====
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY || '';
const ALARM_DISTANCE = parseFloat(process.env.ALARM_DISTANCE || '30');
const GAS_THRESHOLD = parseInt(process.env.GAS_THRESHOLD || '2000', 10);
const RETENTION_DAYS = parseInt(process.env.RETENTION_DAYS || '7', 10);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // فعّل PG_SSL=true لو بتستخدم External Database URL من جهازك
  ssl: process.env.PG_SSL === 'true' ? { rejectUnauthorized: false } : false,
});

// ===== DB init =====
async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS readings (
      id SERIAL PRIMARY KEY,
      gas_value INTEGER NOT NULL,
      distance_cm REAL NOT NULL,
      alarm BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS alarms (
      id SERIAL PRIMARY KEY,
      type VARCHAR(50) NOT NULL,
      message VARCHAR(255) NOT NULL,
      value REAL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_readings_created ON readings (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_alarms_created ON alarms (created_at DESC);
  `);
}

// سجّل الأرم بدون تكرار (مرة كل 10 ثواني لكل نوع)
async function logAlarm(type, message, value) {
  const recent = await pool.query(
    `SELECT 1 FROM alarms WHERE type = $1 AND created_at > NOW() - INTERVAL '10 seconds' LIMIT 1`,
    [type]
  );
  if (recent.rowCount === 0) {
    await pool.query(
      'INSERT INTO alarms (type, message, value) VALUES ($1, $2, $3)',
      [type, message, value]
    );
  }
}

function checkKey(req, res, next) {
  if (!API_KEY) return next();
  const key = req.get('x-api-key') || (req.body && req.body.api_key);
  if (key !== API_KEY) {
    return res.status(401).json({ status: 'error', message: 'unauthorized' });
  }
  next();
}

// ===== Routes =====
app.get('/health', (req, res) => res.send('ok'));

// ESP32 بيبعت هنا
app.post(['/api/save_readings', '/api/save_readings.php'], checkKey, async (req, res) => {
  try {
    const gas = parseInt(req.body.gas_value, 10);
    let distance = parseFloat(req.body.distance_cm);

    if (Number.isNaN(gas)) {
      return res.status(400).json({ status: 'error', message: 'gas_value required' });
    }
    if (Number.isNaN(distance)) distance = -1;

    const distanceAlarm = distance >= 0 && distance <= ALARM_DISTANCE;
    const gasAlarm = gas > GAS_THRESHOLD;

    await pool.query(
      'INSERT INTO readings (gas_value, distance_cm, alarm) VALUES ($1, $2, $3)',
      [gas, distance, distanceAlarm]
    );

    if (distanceAlarm) {
      await logAlarm('distance', `Object too close: ${distance.toFixed(1)} cm`, distance);
    }
    if (gasAlarm) {
      await logAlarm('gas', `High gas reading: ${gas}`, gas);
    }

    res.json({ status: 'ok', alarm: distanceAlarm ? 1 : 0, gas_alarm: gasAlarm ? 1 : 0 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ status: 'error', message: 'server error' });
  }
});

// آخر قراءة
app.get('/api/latest', async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT id, gas_value, distance_cm, alarm, created_at,
              EXTRACT(EPOCH FROM (NOW() - created_at)) AS age_seconds
       FROM readings ORDER BY id DESC LIMIT 1`
    );
    const row = r.rows[0] || null;
    res.json({
      reading: row,
      distance_alarm: row ? row.distance_cm >= 0 && row.distance_cm <= ALARM_DISTANCE : false,
      gas_alarm: row ? row.gas_value > GAS_THRESHOLD : false,
      thresholds: { distance: ALARM_DISTANCE, gas: GAS_THRESHOLD },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'server error' });
  }
});

// آخر القراءات
app.get('/api/readings', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 500);
    const r = await pool.query(
      'SELECT id, gas_value, distance_cm, alarm, created_at FROM readings ORDER BY id DESC LIMIT $1',
      [limit]
    );
    res.json(r.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'server error' });
  }
});

// آخر الأرمات
app.get('/api/alarms', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 200);
    const r = await pool.query(
      'SELECT id, type, message, value, created_at FROM alarms ORDER BY id DESC LIMIT $1',
      [limit]
    );
    res.json(r.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'server error' });
  }
});

// ===== Start =====
initDb()
  .then(() => {
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

    // امسح القراءات القديمة كل ساعة عشان الداتابيز متمتلاش
    setInterval(() => {
      pool
        .query(`DELETE FROM readings WHERE created_at < NOW() - ($1 || ' days')::INTERVAL`, [String(RETENTION_DAYS)])
        .catch((e) => console.error('cleanup error', e));
    }, 60 * 60 * 1000);
  })
  .catch((err) => {
    console.error('DB init failed:', err);
    process.exit(1);
  });
