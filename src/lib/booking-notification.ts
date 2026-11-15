/** Send a notification without including patient or clinical information. */
export async function sendBookingNotification() {
  const apiKey = import.meta.env.RESEND_API_KEY;
  const recipient = import.meta.env.BOOKING_NOTIFICATION_EMAIL;
  const sender = import.meta.env.BOOKING_NOTIFICATION_FROM;
  const siteUrl = import.meta.env.SITE_URL;
  if (!apiKey || !recipient || !sender || !siteUrl) {
    throw new Error('Booking notification is not configured');
  }

  const cmsUrl = new URL('/cms/bookings', siteUrl);
  if (!['http:', 'https:'].includes(cmsUrl.protocol)) throw new Error('Invalid SITE_URL');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: sender,
      to: [recipient],
      subject: 'Nouvelle demande de consultation',
      text: `Une nouvelle demande de consultation a été enregistrée. Connectez-vous au CMS pour la consulter : ${cmsUrl.href}`,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Booking notification provider returned HTTP ${response.status}`);
}
