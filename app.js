const menu = document.querySelector('.menu-toggle');
const nav = document.querySelector('#site-nav');
menu?.addEventListener('click', () => {
  const open = menu.getAttribute('aria-expanded') !== 'true';
  menu.setAttribute('aria-expanded', String(open));
  nav.classList.toggle('open', open);
});
nav?.addEventListener('click', event => {
  if (event.target.closest('a')) {
    nav.classList.remove('open');
    menu.setAttribute('aria-expanded', 'false');
  }
});
const year = document.querySelector('#year');
if (year) year.textContent = new Date().getFullYear();
// A public, explicitly configured HTTPS endpoint is required for real submissions.
// The isolated local preview uses a distinct mode and never promises live delivery.
const config = window.Prime24IntakeConfig;
const previewMode = config?.mode === 'preview' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  && config.endpoint === '/api/inquiries';
let inquiryEndpoint = '';
try {
  if (previewMode) inquiryEndpoint = config.endpoint;
  else if (config?.mode === 'production' && new URL(config.endpoint).protocol === 'https:') inquiryEndpoint = config.endpoint;
} catch { /* Missing or invalid configuration intentionally preserves email fallback. */ }
const bookingUrl = '';
const form = document.querySelector('#inquiry-form');
const status = document.querySelector('#form-status');
const note = form?.querySelector('.contact-form-note');
const primaryButton = form?.querySelector('button[type="submit"]');
if (form) {
  form.querySelector('.compose-options').hidden = false;
  if (inquiryEndpoint && window.crypto?.randomUUID) {
    primaryButton.value = 'direct';
    primaryButton.textContent = previewMode ? 'Submit test inquiry' : 'Send inquiry';
    form.querySelector('.fallback-email').hidden = false;
    note.textContent = previewMode
      ? 'Local test only. Dummy entries are stored in a test queue, not emailed. Do not enter real customer information.'
      : 'Your inquiry is stored privately for Darnley to review and reply by email. Inactive inquiries are reviewed for removal after 90 days. Do not include passwords, account numbers, or client records. Email Darnley to request deletion.';
  } else {
    inquiryEndpoint = '';
  }
  if (bookingUrl) {
    const booking = form.querySelector('.booking-link');
    booking.href = bookingUrl;
    booking.hidden = false;
  }
}

let submitting = false;
let lastAttempt;
const reportedReceipts = new Set();
function showStatus(message, state = '') {
  status.textContent = message;
  status.dataset.state = state;
}
function formPayload() {
  const data = new FormData(form);
  return Object.fromEntries(['name', 'email', 'business', 'message', '_gotcha'].map(key => [key, String(data.get(key) || '').trim()]));
}
function validReceipt(result, response) {
  return response.ok && result?.ok === true && result.state === 'stored'
    && result.mode === (previewMode ? 'preview' : 'production')
    && /^P24-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(result.receipt_id)
    && typeof result.accepted_at === 'string' && !Number.isNaN(Date.parse(result.accepted_at));
}

form?.addEventListener('submit', async event => {
  event.preventDefault();
  if (submitting || !form.reportValidity()) return;
  const data = formPayload();
  if (data._gotcha) {
    showStatus('Unable to submit this form. Clear the website field or contact Darnley by email.', 'error');
    return;
  }
  if (!data.name || data.message.length < 20) {
    showStatus('Please enter your name and describe the workflow in at least 20 characters.', 'error');
    return;
  }
  const method = event.submitter?.value || (inquiryEndpoint ? 'direct' : 'mailto');
  if (method === 'direct' && inquiryEndpoint) {
    const fingerprint = JSON.stringify(data);
    if (!lastAttempt || lastAttempt.fingerprint !== fingerprint) {
      lastAttempt = { fingerprint, key: crypto.randomUUID() };
    }
    submitting = true;
    const controls = [...form.elements].filter(control => !control.disabled);
    controls.forEach(control => { control.disabled = true; });
    form.setAttribute('aria-busy', 'true');
    showStatus(previewMode ? 'Saving the test inquiry…' : 'Sending your inquiry…');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(inquiryEndpoint, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, idempotency_key: lastAttempt.key }),
        signal: controller.signal,
        credentials: 'omit',
        cache: 'no-store',
      });
      const result = await response.json();
      if (!validReceipt(result, response)) throw new Error('Inquiry receipt unconfirmed');
      form.reset();
      lastAttempt = undefined;
      showStatus(previewMode
        ? 'Test inquiry stored locally. Nothing was emailed. Reference: ' + result.receipt_id
        : 'Inquiry received for review. Darnley will reply by email. Reference: ' + result.receipt_id, 'success');
      if (!previewMode && !reportedReceipts.has(result.receipt_id)) {
        reportedReceipts.add(result.receipt_id);
        try { window.Prime24Analytics?.send('inquiry_received', { form_id: form.id }); } catch { /* Receipt already confirmed. */ }
      }
    } catch {
      showStatus('We could not confirm receipt. Your entries are still here. Retry to check the same request, or use an email option below.', 'error');
    } finally {
      clearTimeout(timer);
      controls.forEach(control => { control.disabled = false; });
      form.removeAttribute('aria-busy');
      submitting = false;
    }
    return;
  }
  const recipient = 'darnley.weekes@gmail.com';
  const subject = `Prime24AI workflow inquiry — ${data.name.replace(/[\r\n]/g, ' ')}`;
  const body = `Name: ${data.name}\nEmail: ${data.email}\nBusiness: ${data.business || 'Not provided'}\n\nWorkflow:\n${data.message}`;
  if (method === 'copy') {
    try {
      await navigator.clipboard.writeText(`To: ${recipient}\nSubject: ${subject}\n\n${body}`);
      showStatus('Message copied. Paste it into an email to ' + recipient + '.');
    } catch {
      showStatus('Clipboard access was unavailable. Choose an email option to open your draft.', 'error');
    }
    return;
  }
  const query = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  showStatus('Review and send your draft from your email provider. Nothing has been sent by this website.');
  window.location.href = method === 'gmail'
    ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(recipient)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    : `mailto:${recipient}?${query}`;
});

if (form && location.pathname === '/contact/' && location.hash === '#assessment') {
  const message = form.elements.namedItem('message');
  if (!message.value) message.value = 'I’d like a free workflow review and a demo. Please email me to arrange a time.\n\nMy follow-up challenge is ';
  message.scrollIntoView({block:'center'});
}
