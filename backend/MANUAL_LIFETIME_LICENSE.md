# Manual ₹99 Lifetime License API

This flow has no payment-gateway integration and no admin web panel. UPI payment is made directly by the buyer to the merchant account configured by the operator. A submitted reference is **not** proof of payment.

## Deployment configuration

Set these environment variables on the backend host:

- `LICENSE_ADMIN_TOKEN`: a long random secret generated and stored in the hosting provider's secret manager. Never put it in the Android app, Git, screenshots, or chat.
- `LICENSE_DB_FILE`: persistent writable path for the JSON store. The default is `backend/data/licenses.db.json`; ephemeral hosting filesystems will lose records on restart/redeploy.

The existing JSON storage is suitable only for a single backend instance with persistent disk. It is not a production-grade multi-instance database. Do not accept live payments until durable storage, backups, HTTPS, monitoring, and deployment tests are in place.

## Customer endpoints

1. `POST /api/licenses/requests` — creates a ₹99 INR request with `PENDING` status.
2. `POST /api/licenses/requests/:requestId/reference` — JSON body: `{"paymentReference":"..."}`. It records a unique reference but never approves payment.
3. `GET /api/licenses/requests/:requestId` — returns request status. It does not disclose the license key.

All requests must use HTTPS in production.

## Owner-only manual approval (no admin panel)

After independently confirming the exact ₹99 credit in the authorized merchant bank/UPI account, the operator can call:

```sh
curl -X POST "$BACKEND_URL/api/licenses/requests/$REQUEST_ID/approve" \
  -H "Authorization: Bearer $LICENSE_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"confirmedCredit":true,"confirmedAmount":99}'
```

The response contains the lifetime license key. Deliver it to the buyer through a private channel. The approval token must be kept outside the APK and must never be shared with buyers.

## One-device activation protocol

1. Android app creates an Ed25519 key pair in Android Keystore; the private key must never leave the device.
2. `POST /api/licenses/activate/challenge` with `{"licenseKey":"..."}` obtains a short-lived challenge.
3. Android app signs the exact challenge bytes with its Keystore private key.
4. `POST /api/licenses/activate` with `{"licenseKey":"...","publicKey":"...","challenge":"...","signature":"..."}` binds the license to that public key.

The backend rejects expired/replayed challenges and any second device key. The current Expo app does not yet contain the native Android Keystore Ed25519 bridge or customer purchase screen, so this API is not yet integrated end-to-end. A device reset/phone change requires a separately authenticated recovery process; do not manually clear a device binding in production.

## Safety

- Never approve based on a screenshot, SMS, or buyer-provided UTR alone.
- Never collect UPI PIN, OTP, banking password, or card data.
- Use only a merchant account the operator is legally authorized to operate. Do not bypass provider age or identity checks.
