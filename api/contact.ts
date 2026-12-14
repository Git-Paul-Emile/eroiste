/**
 * Fonction serverless Vercel : POST /api/contact
 *
 * Reçoit les données du formulaire de contact, les valide côté serveur
 * puis envoie un e-mail à l'équipe via l'API REST de Resend.
 * La clé API reste uniquement côté serveur (variable RESEND_API_KEY).
 */

const RESEND_ENDPOINT = 'https://api.resend.com/emails'
const DEFAULT_TO = 'parler@eroiste.com'
const DEFAULT_FROM = 'Site Eroiste <parler@eroiste.com>'

const LIMITS = { name: 120, email: 254, phone: 40, message: 5000 } as const

const INTEREST_LABELS: Record<string, string> = {
  design: 'Design & Expérience Digitale',
  ingenierie: 'Ingénierie & Technologie',
  brand: 'Brand & Direction Artistique',
  strategie: 'Stratégie & Transformation Digitale',
  cybersecurite: 'Cybersécurité & Résilience Numérique',
  'nous-rejoindre': 'Nous rejoindre',
}

const SERVICE_LABELS: Record<string, string> = {
  ponctuelle: 'Ponctuelle',
  coutume: 'Coutume',
  autres: 'Autres',
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface ContactPayload {
  name: string
  email: string
  phone: string
  interest: string
  serviceType: string
  message: string
}

type ValidationResult =
  | { ok: true; data: ContactPayload }
  | { ok: false; errors: Record<string, string> }

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function validateContact(body: unknown): ValidationResult {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>

  const data: ContactPayload = {
    name: asTrimmedString(input.name),
    email: asTrimmedString(input.email),
    phone: asTrimmedString(input.phone),
    interest: asTrimmedString(input.interest),
    serviceType: asTrimmedString(input.serviceType),
    message: asTrimmedString(input.message),
  }

  const errors: Record<string, string> = {}

  if (!data.name) errors.name = 'Name is required'
  else if (data.name.length > LIMITS.name) errors.name = 'Name is too long'

  if (!data.email) errors.email = 'Email is required'
  else if (data.email.length > LIMITS.email || !EMAIL_REGEX.test(data.email)) {
    errors.email = 'Please enter a valid email'
  }

  if (!data.phone) errors.phone = 'Phone is required'
  else if (data.phone.length > LIMITS.phone) errors.phone = 'Phone is too long'

  if (!data.message) errors.message = 'Message is required'
  else if (data.message.length > LIMITS.message) errors.message = 'Message is too long'

  // Listes fermées : toute valeur inconnue est rejetée (pas d'injection de texte libre).
  if (data.interest && !(data.interest in INTEREST_LABELS)) errors.interest = 'Invalid value'
  if (data.serviceType && !(data.serviceType in SERVICE_LABELS)) errors.serviceType = 'Invalid value'

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, data }
}

/** Échappe les caractères HTML pour empêcher toute injection dans le corps de l'e-mail. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function buildEmail(data: ContactPayload) {
  const interest = INTEREST_LABELS[data.interest] ?? 'Non précisé'
  const serviceType = SERVICE_LABELS[data.serviceType] ?? 'Non précisé'
  // Les retours à la ligne sont retirés du sujet (protection contre l'injection d'en-têtes).
  const subject = `Nouveau message de ${data.name.replace(/[\r\n]+/g, ' ')} — eroiste.com`

  const rows: Array<[string, string]> = [
    ['Nom', data.name],
    ['E-mail', data.email],
    ['Téléphone', data.phone],
    ['Intéressé par', interest],
    ['Type de prestation', serviceType],
  ]

  const html = `
    <div style="font-family:Arial,sans-serif;font-size:15px;color:#191924;line-height:1.5">
      <h2 style="margin:0 0 16px">Nouveau message depuis le formulaire de contact</h2>
      <table cellpadding="6" style="border-collapse:collapse">
        ${rows
          .map(
            ([label, value]) =>
              `<tr><td style="font-weight:bold;vertical-align:top">${label}</td><td>${escapeHtml(value)}</td></tr>`,
          )
          .join('')}
      </table>
      <h3 style="margin:24px 0 8px">Message</h3>
      <p style="white-space:pre-wrap;margin:0">${escapeHtml(data.message)}</p>
    </div>`

  const text = [
    ...rows.map(([label, value]) => `${label} : ${value}`),
    '',
    'Message :',
    data.message,
  ].join('\n')

  return { subject, html, text }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

export async function POST(request: Request): Promise<Response> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    console.error('[contact] RESEND_API_KEY manquante')
    return json(500, { error: 'Email service is not configured' })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json(400, { error: 'Invalid JSON body' })
  }

  // Pot de miel anti-robots : champ invisible pour un humain.
  // S'il est rempli, on répond « succès » sans rien envoyer.
  const honeypot = (body as Record<string, unknown> | null)?.website
  if (typeof honeypot === 'string' && honeypot.trim() !== '') {
    return json(200, { ok: true })
  }

  const result = validateContact(body)
  if (!result.ok) {
    return json(422, { error: 'Validation failed', errors: result.errors })
  }

  const { subject, html, text } = buildEmail(result.data)

  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.CONTACT_FROM_EMAIL || DEFAULT_FROM,
        to: [process.env.CONTACT_TO_EMAIL || DEFAULT_TO],
        reply_to: result.data.email,
        subject,
        html,
        text,
      }),
    })

    if (!response.ok) {
      // On journalise le détail côté serveur, sans l'exposer au visiteur.
      const detail = await response.text()
      console.error(`[contact] Resend a répondu ${response.status} : ${detail}`)
      return json(502, { error: 'Email could not be sent' })
    }

    return json(200, { ok: true })
  } catch (error) {
    console.error('[contact] Appel Resend impossible :', error)
    return json(502, { error: 'Email could not be sent' })
  }
}
