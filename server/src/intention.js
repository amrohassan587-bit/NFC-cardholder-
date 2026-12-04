/**
 * Calls Paymob's Payment Intention API and builds the Unified Checkout URL.
 * The Secret Key stays on the server; only the client secret and public key
 * travel to the app.
 */
class PaymobError extends Error {
  constructor(message, status, details) {
    super(message)
    this.name = 'PaymobError'
    this.status = status
    this.details = details
  }
}

function buildIntentionPayload({ amountCents, reference, config, customer }) {
  const base = config.publicBaseUrl.replace(/\/+$/, '')
  return {
    amount: amountCents,
    currency: config.currency,
    payment_methods: [Number(config.integrationId)],
    items: [
      {
        name: 'NFC Cardholder payment',
        amount: amountCents,
        description: 'Wallet checkout',
        quantity: 1,
      },
    ],
    billing_data: {
      first_name: customer.firstName,
      last_name: customer.lastName,
      email: customer.email,
      phone_number: customer.phone,
      street: 'NA',
      building: 'NA',
      floor: 'NA',
      apartment: 'NA',
      city: 'Cairo',
      state: 'Cairo',
      postal_code: 'NA',
      country: 'EGY',
    },
    special_reference: reference,
    notification_url: `${base}/webhook/paymob`,
    redirection_url: `${base}/payment-result`,
  }
}

function buildCheckoutUrl(config, clientSecret) {
  const base = config.checkoutBase.replace(/\/+$/, '')
  return `${base}/?publicKey=${encodeURIComponent(config.publicKey)}&clientSecret=${encodeURIComponent(clientSecret)}`
}

async function createIntention({ amountCents, reference, config, customer, fetchImpl }) {
  const apiBase = config.apiBase.replace(/\/+$/, '')
  let response
  try {
    response = await fetchImpl(`${apiBase}/v1/intention/`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${config.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildIntentionPayload({ amountCents, reference, config, customer })),
    })
  } catch (error) {
    throw new PaymobError('Could not reach Paymob', 502, String(error && error.message ? error.message : error))
  }

  const text = await response.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }

  if (!response.ok) {
    const detail = data && typeof data === 'object' ? JSON.stringify(data).slice(0, 600) : text.slice(0, 600)
    throw new PaymobError(`Paymob rejected the intention (HTTP ${response.status})`, 502, detail)
  }

  if (!data || typeof data.client_secret !== 'string' || !data.client_secret) {
    throw new PaymobError('Paymob did not return a client secret', 502, text.slice(0, 300))
  }

  return {
    intentionId: data.id ?? null,
    clientSecret: data.client_secret,
    checkoutUrl: buildCheckoutUrl(config, data.client_secret),
  }
}

module.exports = { PaymobError, buildIntentionPayload, buildCheckoutUrl, createIntention }
