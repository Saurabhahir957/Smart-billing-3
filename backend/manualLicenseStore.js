const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const LICENSE_PRICE_INR = 99;
const UTR_PATTERN = /^[A-Za-z0-9-]{6,64}$/;

class ManualLicenseStore {
  constructor(options = {}) {
    this.filePath = options.filePath || process.env.LICENSE_DB_FILE ||
      path.join(__dirname, 'data', 'licenses.db.json');
    this.now = options.now || (() => new Date());
    this.requests = new Map();
    this.licenses = new Map();
    this.usedReferences = new Set();
    this.activationChallenges = new Map();
    this.load();
  }

  load() {
    try {
      const data = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      for (const item of data.requests || []) this.requests.set(item.requestId, item);
      for (const item of data.licenses || []) this.licenses.set(item.licenseId, item);
      for (const ref of data.usedReferences || []) this.usedReferences.add(ref);
      for (const item of data.activationChallenges || []) this.activationChallenges.set(item.challenge, item);
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('License database could not be read.');
    }
  }

  persist() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tempPath = this.filePath + '.tmp';
    fs.writeFileSync(tempPath, JSON.stringify({
      requests: [...this.requests.values()],
      licenses: [...this.licenses.values()],
      usedReferences: [...this.usedReferences],
      activationChallenges: [...this.activationChallenges.values()],
    }, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, this.filePath);
  }

  createRequest() {
    const requestId = 'LIC-' + crypto.randomBytes(12).toString('hex').toUpperCase();
    const createdAt = this.now().toISOString();
    const record = {
      requestId,
      amount: LICENSE_PRICE_INR,
      currency: 'INR',
      status: 'PENDING',
      paymentReference: null,
      createdAt,
      submittedAt: null,
      approvedAt: null,
      licenseId: null,
    };
    this.requests.set(requestId, record);
    this.persist();
    return { requestId, amount: LICENSE_PRICE_INR, currency: 'INR', status: 'PENDING', createdAt };
  }

  submitReference(requestId, reference) {
    const record = this.requests.get(requestId);
    if (!record) return { statusCode: 404, body: { error: 'License request not found.' } };
    if (record.status !== 'PENDING' || record.paymentReference) {
      return { statusCode: 409, body: { error: 'Payment reference cannot be changed for this request.' } };
    }
    const cleanReference = String(reference || '').trim().toUpperCase();
    if (!UTR_PATTERN.test(cleanReference)) {
      return { statusCode: 400, body: { error: 'Enter a valid transaction reference.' } };
    }
    if (this.usedReferences.has(cleanReference) ||
        [...this.requests.values()].some(item => item.paymentReference === cleanReference)) {
      return { statusCode: 409, body: { error: 'This transaction reference has already been submitted.' } };
    }
    record.paymentReference = cleanReference;
    record.submittedAt = this.now().toISOString();
    this.persist();
    return { statusCode: 202, body: { requestId, status: 'PENDING', message: 'Reference received. Payment is not yet verified.' } };
  }

  approve(requestId, input = {}) {
    const record = this.requests.get(requestId);
    if (!record) return { statusCode: 404, body: { error: 'License request not found.' } };
    if (record.status !== 'PENDING' || !record.paymentReference) {
      return { statusCode: 409, body: { error: 'Only pending requests with a submitted reference can be reviewed.' } };
    }
    if (input.confirmedCredit !== true || Number(input.confirmedAmount) !== LICENSE_PRICE_INR) {
      return { statusCode: 400, body: { error: 'Manual confirmation of the exact ₹99 credit is required.' } };
    }
    if (this.usedReferences.has(record.paymentReference)) {
      return { statusCode: 409, body: { error: 'Transaction reference has already been used.' } };
    }

    const licenseId = 'SBP-LIFE-' + crypto.randomBytes(16).toString('hex').toUpperCase();
    const approvedAt = this.now().toISOString();
    const license = {
      licenseId,
      requestId,
      plan: 'LIFETIME',
      amount: LICENSE_PRICE_INR,
      currency: 'INR',
      status: 'APPROVED',
      devicePublicKey: null,
      activatedAt: null,
      createdAt: approvedAt,
    };
    record.status = 'APPROVED';
    record.approvedAt = approvedAt;
    record.licenseId = licenseId;
    this.licenses.set(licenseId, license);
    this.usedReferences.add(record.paymentReference);
    this.persist();
    return { statusCode: 201, body: { requestId, status: 'APPROVED', licenseKey: licenseId, plan: 'LIFETIME' } };
  }


  createActivationChallenge(licenseKey) {
    const license = this.licenses.get(String(licenseKey || ''));
    if (!license || license.status !== 'APPROVED') {
      return { statusCode: 404, body: { error: 'Approved license not found.' } };
    }
    if (license.devicePublicKey) {
      return { statusCode: 409, body: { error: 'This license is already activated on a device.' } };
    }
    const challenge = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(this.now().getTime() + 5 * 60 * 1000).toISOString();
    this.activationChallenges.set(challenge, {
      challenge, licenseId: license.licenseId, expiresAt, used: false,
    });
    this.persist();
    return { statusCode: 200, body: { challenge, expiresAt, algorithm: 'Ed25519' } };
  }

  activate(licenseKey, input = {}) {
    const license = this.licenses.get(String(licenseKey || ''));
    if (!license || license.status !== 'APPROVED') {
      return { statusCode: 404, body: { error: 'Approved license not found.' } };
    }
    if (license.devicePublicKey) {
      return { statusCode: 409, body: { error: 'This license is already activated on a device.' } };
    }
    const challengeRecord = this.activationChallenges.get(String(input.challenge || ''));
    if (!challengeRecord || challengeRecord.licenseId !== license.licenseId || challengeRecord.used) {
      return { statusCode: 400, body: { error: 'Activation challenge is invalid or already used.' } };
    }
    if (new Date(challengeRecord.expiresAt).getTime() <= this.now().getTime()) {
      return { statusCode: 410, body: { error: 'Activation challenge expired. Request a new one.' } };
    }

    try {
      const publicKey = crypto.createPublicKey(String(input.publicKey || ''));
      if (publicKey.asymmetricKeyType !== 'ed25519') {
        return { statusCode: 400, body: { error: 'An Ed25519 device public key is required.' } };
      }
      const signature = Buffer.from(String(input.signature || ''), 'base64');
      const valid = crypto.verify(null, Buffer.from(challengeRecord.challenge), publicKey, signature);
      if (!valid) return { statusCode: 401, body: { error: 'Device key proof is invalid.' } };

      challengeRecord.used = true;
      license.devicePublicKey = publicKey.export({ type: 'spki', format: 'pem' });
      license.activatedAt = this.now().toISOString();
      this.persist();
      return {
        statusCode: 200,
        body: { status: 'ACTIVE', plan: 'LIFETIME', activatedAt: license.activatedAt },
      };
    } catch {
      return { statusCode: 400, body: { error: 'Invalid device key or signature.' } };
    }
  }

  getRequestStatus(requestId) {
    const record = this.requests.get(requestId);
    if (!record) return { statusCode: 404, body: { error: 'License request not found.' } };
    return {
      statusCode: 200,
      body: {
        requestId: record.requestId,
        amount: record.amount,
        currency: record.currency,
        status: record.status,
        submittedAt: record.submittedAt,
        approvedAt: record.approvedAt,
        // License keys are delivered only in the protected approval response.
      },
    };
  }
}

module.exports = { ManualLicenseStore, LICENSE_PRICE_INR };
