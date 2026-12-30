# Learn & Grow — WhatsApp AI Agent API Documentation

Scoped server-to-server REST API + signed HMAC webhooks enabling the Learn & Grow WhatsApp AI Agent (`learn-grow-agent`) to read live website pricing/seats/batches/trial slots and create trial leads, pending manual-payment orders, student accounts, and verified enrolments.

---

## 1. Where to Create API Keys, Webhooks & Staging Keys

1. Log in as **Admin** on `https://learnandgrow.io/login`.
2. Open **Admin Panel → Agent API & Webhooks** (`/admin/agent-api`).
3. **API Keys tab** → click **New API Key**:
   - Choose **Live** (`lg_agt_live_...`) for production or **Staging** (`lg_agt_test_...`) for test runs.
   - Copy the generated Bearer token immediately (it is stored only as a SHA-256 hash and shown once).
   - You can **Enable/Pause**, **Rotate** (revokes old key immediately), or **Revoke** permanently at any time.
4. **Signed Webhooks tab** → click **Add Webhook**:
   - Register your Vercel callback HTTPS URL (e.g. `https://learn-grow-agent.vercel.app/api/website-webhook`).
   - Copy the one-time HMAC signing secret (`whsec_...`).
   - Use **Test Ping** to verify HMAC delivery immediately.
5. **Staging & Trial Slots tab**:
   - View & manually **Approve / Reject** any Staging test order (`isTest: true`) without sending live order emails or skewing live revenue, triggering real signed HMAC webhooks to your staging callback.
   - Add/remove real verified 1-on-1 trial slots returned by `GET /api/agent/trial-slots`.

---

## 2. Authentication, Scoping, Rate Limiting & Staging Mode

- **Canonical Base URL:** `https://learnandgrow.io/api/agent` *(compatibility alias `/api/v1/agent` is also active)*
- **Headers:**
  ```http
  Authorization: Bearer <AGENT_API_KEY>
  Content-Type: application/json
  Idempotency-Key: <deterministic-hash-or-uuid>
  ```
- **Scope isolation:** `lg_agt_*` keys ONLY work on `/api/agent/*` endpoints and are rejected on all `/api/admin/*`, `/api/orders`, and user routes. Agent keys have **no write access** outside `trial-bookings`, `orders`, `accounts`, and `enrolments`.
- **Rate limit:** `120` requests / minute per API key (returns `429 JSON` with `error: "rate_limit_exceeded"`).
- **Audit log:** Every request, response status, IP, latency, order ID, and webhook delivery is logged in **Admin → Agent API & Webhooks → Audit Log**.
- **Staging test access:**
  - Create a **Staging** API key (`lg_agt_test_...`) in `/admin/agent-api`.
  - Orders/trials created with a Staging key are marked `is_test: true` and `source: "whatsapp_agent_staging"`.
  - Staging keys support both `NEWYEAR200` (`৳200` off) and the staging-only test coupon `AGENTTEST100` (`৳100` off, rejected on live keys).

---

## 3. Hard Payment & Verification Rules (Server-Side Enforced)

- Client-submitted prices (`expected_amount_bdt`) are **ignored** for billing; the server computes authoritative prices from MongoDB:
  - **Python & AI for Teens (`python`):** **48 Hours** (`2 classes/week × 2 hrs/class`), `৳1,799` offer → **`৳1,599`** with `NEWYEAR200`
  - **Junior Robotics (`robotics`):** **64 Hours** (`2 classes/week × 2 hrs/class`), `৳2,099` offer → **`৳1,899`** with `NEWYEAR200`
  - **Robotics KIT Bundle (`bundle`):** `৳5,799` offer → **`৳5,599`** with `NEWYEAR200` (**Free Courier Delivery**)
  - **Next Batch Start Date:** `10 Jan 2027` (`2027-01-10`)
  - `NEWYEAR200` expires cleanly after **1 Jan 2027 (23:59:59 BDT)**.
- **Official bKash number:** `01917046911`. Passing `+8801706276447` (WhatsApp support line) as a bKash payment receiver returns `400 invalid_payment_receiver`.
- **Manual verification unchanged:** `POST /api/agent/orders` ALWAYS creates the order with `payment_status: "pending"` (`status: "payment_pending_manual_verification"`). Course access is granted ONLY after Riyad/team approves the order in Admin.

---

## 4. Endpoints

### 4.1 `GET /api/agent/courses`
Fetches live courses, prices, coupon validation (`?coupon=NEWYEAR200` optional), batch start date, confirmed class schedule, seats left, teacher, bundle details, and payment constants.

**Example Response (`200 OK`):**
```json
{
  "success": true,
  "courses": [
    {
      "id": "6ad95c8e813f81ffdf51f41d",
      "slug": "python",
      "webSlug": "python-programming-for-teens",
      "title": "Coding with Python & AI for Teens",
      "type": "live",
      "price": 2999,
      "offerPrice": 1799,
      "discountPercent": 40,
      "coupon": {
        "code": "NEWYEAR200",
        "isValid": true,
        "discountAmount": 200,
        "finalPrice": 1599,
        "validUntil": "2027-01-01T17:59:59.999Z",
        "reason": null
      },
      "duration": "10 Weeks",
      "durationWeeks": 10,
      "ageRange": "12-18",
      "batchStart": "10 Jan 2027",
      "classSchedule": { "confirmed": true, "text": "Fri & Sat • 8:00 PM – 9:00 PM" },
      "seatsLeft": 15,
      "maxBatchSize": 15,
      "teacher": { "id": "...", "name": "Md Jabed Hosen" },
      "url": "https://learnandgrow.io/courses/python-programming-for-teens/"
    }
  ],
  "bundle": {
    "id": "69ca5f34e9e96ed805294989",
    "slug": "bundle",
    "title": "কোর্স + রোবটিক্স কিট বান্ডেল",
    "price": 7499,
    "offerPrice": 5799,
    "coupon": {
      "code": "NEWYEAR200",
      "isValid": true,
      "discountAmount": 200,
      "finalPrice": 5599,
      "validUntil": "2027-01-01T17:59:59.999Z",
      "reason": null
    },
    "includesKit": true,
    "freeDelivery": true,
    "url": "https://learnandgrow.io/bundle/69ca5f34e9e96ed805294989/"
  },
  "paymentInfo": {
    "bkashNumber": "01917046911",
    "whatsappNumber": "+8801706276447",
    "whatsappIsPaymentNumber": false
  }
}
```

### 4.2 `GET /api/agent/batches`
Returns active (`upcoming` / `ongoing`) batches (`?courseSlug=python` optional).

### 4.3 `GET /api/agent/trial-slots`
Returns ONLY real confirmed trial slots configured in Admin (`?program=python|robotics` or `?course_id=<id>`). Returns `slots: []` when none are scheduled.

### 4.3b `GET /api/agent/faqs` (alias: `GET /api/agent/faq`)
Returns verified bilingual (`questionEn`/`questionBn`, `answerEn`/`answerBn`) FAQs aligned with the website (`?category=` or `?q=` optional).

### 4.3c `GET /api/agent/coupons` & `POST /api/agent/coupons/validate`
- `GET /api/agent/coupons`: lists active discount coupons (`NEWYEAR200`, `BIJOY300`, plus `AGENTTEST100` on Staging keys).
- `POST /api/agent/coupons/validate` (`{ "code": "NEWYEAR200", "course_key": "python" }`): validates coupon server-side and returns exact `discountAmount` and `finalAmount`.

### 4.3d `GET /api/agent/leads` & `POST /api/agent/leads`
- `GET /api/agent/leads`: fetches recent leads (`?phone=`, `?email=`, `?limit=`).
- `POST /api/agent/leads`: idempotently captures or updates a WhatsApp lead (`parent_name`, `phone`, `email`, `student_name`, `student_age`, `course_key`, `intent`, `stage`).

### 4.4 `POST /api/agent/trial-bookings`
Creates an idempotent trial booking lead (`status: "pending_schedule"` unless a verified `slot_id` is booked).

**Request:**
```json
{
  "parent_name": "Karim Uddin",
  "parent_phone": "01711223344",
  "email": "karim@example.com",
  "student_age": "13",
  "program": "python",
  "preferred_window": "Friday evening",
  "idempotency_key": "trial-8801711223344-python-20261230"
}
```
**Response (`201 Created`):**
```json
{
  "success": true,
  "id": "69f1...",
  "trial_id": "69f1...",
  "status": "pending_schedule",
  "db_status": "pending",
  "slot_id": null,
  "is_test": false,
  "duplicate": false
}
```

### 4.5 `POST /api/agent/orders`
Creates a manual-payment order in `payment_pending_manual_verification` status. Accepts both `whatsapp_agent` payload keys (`student_full_name`, `course_key`, `payment.trx_id`, `delivery`) and camelCase keys.

**Request (`bundle` example with delivery):**
```json
{
  "source": "whatsapp_agent",
  "channel_customer_id": "8801711223344",
  "student_full_name": "Arafat Rahman",
  "student_age": "12",
  "student_class": "Class 6",
  "parent_phone": "01711223344",
  "email": "parent@example.com",
  "course_key": "bundle",
  "coupon_code": "NEWYEAR200",
  "terms_accepted": true,
  "delivery": {
    "recipient_name": "Karim Uddin",
    "phone": "01711223344",
    "full_address": "House 12, Road 4, Dhanmondi",
    "city_district": "Dhaka",
    "postal_code": "1209"
  },
  "payment": {
    "method": "bkash",
    "bkash_number": "01917046911",
    "sender_number": "01711223344",
    "trx_id": "BLX9988776"
  },
  "idempotency_key": "ord-8801711223344-bundle-BLX9988776"
}
```
**Response (`201 Created`):**
```json
{
  "success": true,
  "id": "69f2...",
  "order_id": "69f2...",
  "enrolment_id": null,
  "status": "payment_pending_manual_verification",
  "payment_status": "pending",
  "enrolment_status": "payment_pending_manual_verification",
  "amount_bdt": 5599,
  "original_amount_bdt": 7499,
  "discount_amount_bdt": 200,
  "coupon_code": "NEWYEAR200",
  "free_delivery": true,
  "is_test": false,
  "duplicate": false
}
```
- **Duplicate handling:** Retrying the same `Idempotency-Key` returns `200 OK` with `duplicate: true` and the original `order_id`. Reusing a `TrxID` from another customer returns `409 Conflict` JSON with `existing_id`.

### 4.6 `GET /api/agent/orders/:id`
Returns current order verification status, computed BDT amount, TrxID, student details, and linked enrolment ID once approved.

### 4.7 `POST /api/agent/accounts`
Creates a student (or guardian) account if it does not already exist. Returns `temporary_password` **once** with `must_change_password: true`. Existing accounts are never reset (`created: false`).

**Request:**
```json
{
  "email": "parent@example.com",
  "name": "Arafat Rahman",
  "phone": "01711223344"
}
```
**Response (`201 Created` for new account):**
```json
{
  "success": true,
  "created": true,
  "id": "69f3...",
  "user_id": "69f3...",
  "email": "parent@example.com",
  "name": "Arafat Rahman",
  "role": "student",
  "temporary_password": "Lg...",
  "temp_password": "Lg...",
  "must_change_password": true,
  "login_url": "https://learnandgrow.io/login"
}
```

### 4.8 `POST /api/agent/enrolments` (alias: `POST /api/agent/access/grant`)
Enrols an account into the order's course/bundle and assigns a batch **ONLY when `order.paymentStatus === "approved"`**. Pending/rejected orders return `409 order_not_verified`.

**Request:**
```json
{
  "email": "parent@example.com",
  "course": "python",
  "order_id": "69f2..."
}
```

---

## 5. Signed Outbound Webhooks (`order.verified`, `order.rejected`)

When Riyad / team approves or rejects an order in Learn & Grow Admin, an HTTP POST is sent with:
- `X-LearnGrow-Event`: `order.verified` or `order.rejected`
- `X-LearnGrow-Timestamp`: Unix epoch seconds
- `X-LearnGrow-Delivery`: UUID delivery ID
- `X-LearnGrow-Signature`: `sha256=<hex_hmac_sha256(signingSecret, "${timestamp}.${rawBody}")>`

**Verification Example (Node.js):**
```js
const crypto = require('crypto');

function verifyWebhook(rawBody, headers, secret) {
  const ts = headers['x-learngrow-timestamp'];
  const sig = headers['x-learngrow-signature'];
  const expected = 'sha256=' + crypto
    .createHmac('sha256', secret)
    .update(`${ts}.${rawBody}`)
    .digest('hex');
  return sig && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
```
