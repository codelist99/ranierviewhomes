let adminPin = sessionStorage.getItem('rvAdminPin') || '';
let allLeads = [];
const login = document.querySelector('#login');
const dashboard = document.querySelector('#dashboard');
const leadsEl = document.querySelector('#leads');
const empty = document.querySelector('#empty');

const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
}[char]));

const formatDate = (value) => new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Los_Angeles'
}).format(new Date(value));

async function api(method = 'GET', body) {
  const response = await fetch('/api/leads', {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': adminPin },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) throw new Error(response.status === 401 ? 'unauthorized' : 'request');
  return response.json();
}

function render() {
  const query = document.querySelector('#search').value.toLowerCase();
  const status = document.querySelector('#filter').value;
  const shown = allLeads.filter((lead) => {
    const text = [lead.full_name, lead.phone, lead.email, lead.property_address].join(' ').toLowerCase();
    return (!query || text.includes(query)) && (!status || lead.status === status);
  });
  document.querySelector('#summary').textContent = `${allLeads.length} total lead${allLeads.length === 1 ? '' : 's'} • ${allLeads.filter((lead) => lead.status === 'New').length} new`;
  empty.hidden = shown.length > 0;
  leadsEl.innerHTML = shown.map((lead) => `<article class="lead-card" data-id="${lead.id}">
    <div class="lead-head"><div><span class="badge ${lead.status.toLowerCase().replace(' ', '-')}">${escapeHtml(lead.status)}</span><h2>${escapeHtml(lead.full_name)}</h2><time>${formatDate(lead.created_at)}</time></div><strong>#${lead.id}</strong></div>
    <dl><div><dt>Phone</dt><dd><a href="tel:${escapeHtml(lead.phone)}">${escapeHtml(lead.phone)}</a></dd></div><div><dt>Email</dt><dd>${lead.email ? `<a href="mailto:${escapeHtml(lead.email)}">${escapeHtml(lead.email)}</a>` : '—'}</dd></div><div class="wide"><dt>Property</dt><dd>${escapeHtml(lead.property_address)}</dd></div><div><dt>Currently listed</dt><dd>${lead.currently_listed ? 'Yes' : 'No'}</dd></div><div><dt>Text consent</dt><dd>Info: ${lead.informational_consent ? 'Yes' : 'No'} • Marketing: ${lead.marketing_consent ? 'Yes' : 'No'}</dd></div><div><dt>Follow Up Boss</dt><dd><span class="fub ${lead.follow_up_boss_status.toLowerCase()}">${escapeHtml(lead.follow_up_boss_status)}</span></dd></div>${lead.follow_up_boss_error ? `<div class="wide"><dt>FUB delivery error</dt><dd class="delivery-error">${escapeHtml(lead.follow_up_boss_error)}</dd></div>` : ''}</dl>
    <div class="manage"><label>Status<select class="status">${['New','Contacted','Appointment','Closed','Not Interested'].map((item) => `<option${lead.status === item ? ' selected' : ''}>${item}</option>`).join('')}</select></label><label>Notes<textarea class="notes" placeholder="Add call notes, appointment details, or follow-up…">${escapeHtml(lead.notes)}</textarea></label><button class="save">Save Changes</button><span class="saved" hidden>Saved</span></div>
  </article>`).join('');
}

async function loadLeads() {
  const data = await api();
  allLeads = data.leads;
  login.hidden = true;
  dashboard.hidden = false;
  render();
}

document.querySelector('#loginForm').onsubmit = async (event) => {
  event.preventDefault();
  adminPin = document.querySelector('#pin').value;
  try { await loadLeads(); sessionStorage.setItem('rvAdminPin', adminPin); }
  catch { document.querySelector('#loginError').hidden = false; }
};
document.querySelector('#logout').onclick = () => { sessionStorage.removeItem('rvAdminPin'); location.reload(); };
document.querySelector('#refresh').onclick = () => loadLeads().catch(() => location.reload());
document.querySelector('#search').oninput = render;
document.querySelector('#filter').onchange = render;
leadsEl.onclick = async (event) => {
  if (!event.target.classList.contains('save')) return;
  const card = event.target.closest('.lead-card');
  event.target.disabled = true;
  try {
    const data = await api('PATCH', { id: Number(card.dataset.id), status: card.querySelector('.status').value, notes: card.querySelector('.notes').value });
    const lead = allLeads.find((item) => item.id === data.lead.id);
    Object.assign(lead, data.lead);
    card.querySelector('.saved').hidden = false;
    setTimeout(() => card.querySelector('.saved').hidden = true, 1800);
  } finally { event.target.disabled = false; }
};
if (adminPin) loadLeads().catch(() => { sessionStorage.removeItem('rvAdminPin'); });
