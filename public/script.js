const header = document.querySelector('header');
document.querySelector('.menu').onclick = () => header.classList.toggle('open');
document.querySelectorAll('nav a').forEach((a) => a.onclick = () => header.classList.remove('open'));

document.querySelector('#offer').onsubmit = async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  const success = form.querySelector('.success');
  const error = form.querySelector('.form-error');
  const data = new FormData(form);
  success.hidden = true;
  error.hidden = true;
  button.disabled = true;
  button.textContent = 'Sending…';

  try {
    const response = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address: [data.get('street'), data.get('city'), `${data.get('state')} ${data.get('zip')}`]
          .filter(Boolean).join(', '),
        listed: data.get('listed'),
        name: data.get('name'),
        phone: data.get('phone'),
        email: data.get('email'),
        informationalConsent: data.get('informationalConsent') === 'on',
        marketingConsent: data.get('marketingConsent') === 'on',
        website: data.get('website')
      })
    });
    if (!response.ok) throw new Error('Submission failed');
    form.reset();
    success.hidden = false;
  } catch {
    error.hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = 'Get my cash offer';
  }
};
