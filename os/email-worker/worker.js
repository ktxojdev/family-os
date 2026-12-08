import PostalMime from 'postal-mime';

export default {
  async email(message, env) {
    const rawBuffer = await new Response(message.raw).arrayBuffer();
    const parser = new PostalMime();
    const parsed = await parser.parse(rawBuffer);

    const subject = parsed.subject || message.headers.get('subject') || 'School Newsletter';
    const from = parsed.from?.address || message.from || '';
    const textBody =
      parsed.text ||
      (parsed.html ? parsed.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '');

    if (!env.FAMILYOS_WEBHOOK_URL) {
      throw new Error('FAMILYOS_WEBHOOK_URL is not configured');
    }

    const res = await fetch(env.FAMILYOS_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(env.WEBHOOK_SECRET ? { 'X-FamilyOS-Secret': env.WEBHOOK_SECRET } : {}),
      },
      body: JSON.stringify({
        subject,
        from,
        to: message.to,
        text: textBody,
        autoApprove: true,
      }),
    });

    if (!res.ok) {
      throw new Error(`FamilyOS webhook returned ${res.status}`);
    }
  },
};
