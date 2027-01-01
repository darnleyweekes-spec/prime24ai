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
// Activate only after the form destination and booking calendar are verified.
const inquiryEndpoint = '';
const bookingUrl = '';

const form = document.querySelector('#inquiry-form');
const status = document.querySelector('#form-status');
const note = form?.querySelector('.contact-form-note');
const primaryButton = form?.querySelector('button[type="submit"]');
if (form) {
  form.querySelector('.compose-options').hidden = false;
  if (inquiryEndpoint) {
    primaryButton.value = 'direct';
    primaryButton.textContent = 'Send inquiry';
    note.textContent = 'Darnley will review your inquiry and reply by email. Do not include passwords, account numbers, or client records.';
  }
  if (bookingUrl) {
    const booking = form.querySelector('.booking-link');
    booking.href = bookingUrl;
    booking.hidden = false;
  }
}

let submitting = false;
form?.addEventListener('submit', async event => {
  event.preventDefault();
  if (submitting || !form.reportValidity()) return;
  if (event.submitter?.value === 'direct') {
    submitting = true;
    primaryButton.disabled = true;
    status.textContent = 'Sending your inquiry…';
    try {
      const response = await fetch(inquiryEndpoint, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new FormData(form),
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json();
      if (!response.ok || result.ok !== true) throw new Error('Inquiry receipt unconfirmed');
      form.reset();
      status.textContent = 'Inquiry received. Darnley will reply to the email address you provided.';
      window.Prime24Analytics?.send('inquiry_received', { form_id: form.id });
    } catch {
      status.textContent = 'We could not confirm delivery. Your entries are still here. Retry or use an email option below.';
    } finally {
      primaryButton.disabled = false;
      submitting = false;
    }
    return;
  }
  const data = Object.fromEntries(new FormData(form));
  const recipient = 'darnley.weekes@gmail.com';
  const subject = `Prime24AI workflow inquiry — ${data.name}`;
  const body = `Name: ${data.name}\nEmail: ${data.email}\nBusiness: ${data.business || 'Not provided'}\n\nWorkflow:\n${data.message}`;
  const method = event.submitter?.value;
  if (method === 'copy') {
    try {
      await navigator.clipboard.writeText(`To: ${recipient}\nSubject: ${subject}\n\n${body}`);
      status.textContent = 'Message copied. Paste it into an email to ' + recipient + '.';
    } catch {
      status.textContent = 'Clipboard access was unavailable. Choose an email option to open your draft.';
    }
    return;
  }
  const query = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  status.textContent = 'Review your draft and send it from your email provider.';
  window.location.href = method === 'gmail'
    ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(recipient)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    : `mailto:${recipient}?${query}`;
});

if (form && location.pathname === '/contact/' && location.hash === '#assessment') {
  const message = form.elements.namedItem('message');
  if (!message.value) message.value = 'I’d like a free workflow review and a demo. Please email me to arrange a time.\n\nMy follow-up challenge is ';
  message.scrollIntoView({block:'center'});
}
