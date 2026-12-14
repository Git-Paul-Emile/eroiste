/**
 * Envoie les données d'un formulaire de contact à la fonction serveur /api/contact.
 * Utilisé par Contact.tsx (accueil) et QuotePage.tsx (page devis).
 */

export interface ContactFormData {
  name: string
  email: string
  phone: string
  interest: string
  serviceType: string
  message: string
}

export type SendContactResult =
  | { ok: true }
  | { ok: false; fieldErrors?: Record<string, string>; message: string }

const GENERIC_ERROR = 'Your message could not be sent. Please try again or email us directly at parler@eroiste.com.'

export async function sendContactForm(
  data: ContactFormData,
  honeypot: string,
): Promise<SendContactResult> {
  try {
    const response = await fetch('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, website: honeypot }),
    })

    if (response.ok) return { ok: true }

    const payload = await response.json().catch(() => null)
    if (response.status === 422 && payload?.errors) {
      return { ok: false, fieldErrors: payload.errors, message: 'Please check the highlighted fields.' }
    }
    return { ok: false, message: GENERIC_ERROR }
  } catch {
    return { ok: false, message: GENERIC_ERROR }
  }
}
