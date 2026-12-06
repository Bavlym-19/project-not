# ESP32 Monitor

مراقبة حساس غاز + ألتراسونيك مع أرم عند مسافة 30 سم أو أقل.

- **السيرفر:** Node.js + Express
- **قاعدة البيانات:** PostgreSQL (Render)
- **الداشبورد:** `/` (تتحدث كل ثانيتين)

## API

| Method | Path | الوصف |
|---|---|---|
| POST | `/api/save_readings` | ESP32 يبعت `gas_value`, `distance_cm`, `alarm` + هيدر `x-api-key` |
| GET | `/api/latest` | آخر قراءة + حالة الأرم |
| GET | `/api/readings?limit=50` | آخر القراءات |
| GET | `/api/alarms?limit=20` | آخر الأرمات |
| GET | `/health` | فحص الصحة |

## Environment Variables

| الاسم | الافتراضي | الوصف |
|---|---|---|
| `DATABASE_URL` | — | رابط PostgreSQL (بيتضاف تلقائياً على Render) |
| `API_KEY` | — | مفتاح يحمي الـ POST (بيتولد تلقائياً على Render) |
| `ALARM_DISTANCE` | 30 | حد أرم المسافة بالسم |
| `GAS_THRESHOLD` | 2000 | حد أرم الغاز |
| `RETENTION_DAYS` | 7 | مدة الاحتفاظ بالقراءات |

## تشغيل محلي

```bash
npm install
export DATABASE_URL="postgres://user:pass@localhost:5432/esp32"
export API_KEY="test123"
npm start
```
