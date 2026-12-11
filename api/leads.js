const { neon } = require('@neondatabase/serverless');

const sql = neon(process.env.DATABASE_URL);
const ADMIN_PIN = process.env.ADMIN_PIN || '187';

async function ensureTable() {
  await sql`CREATE TABLE IF NOT EXISTS leads (
    id BIGSERIAL PRIMARY KEY,
    property_address TEXT NOT NULL,
    currently_listed BOOLEAN NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    informational_consent BOOLEAN NOT NULL DEFAULT FALSE,
    marketing_consent BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'New',
    notes TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'Website',
    ip_address TEXT,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`ALTER TABLE leads ADD COLUMN IF NOT EXISTS follow_up_boss_status TEXT NOT NULL DEFAULT 'Pending'`;
  await sql`ALTER TABLE leads ADD COLUMN IF NOT EXISTS follow_up_boss_error TEXT`;
  await sql`ALTER TABLE leads ADD COLUMN IF NOT EXISTS follow_up_boss_synced_at TIMESTAMPTZ`;
}

function clean(value, max = 500) {
  return String(value || '').trim().slice(0, max);
}

function authorized(req) {
  return String(req.headers['x-admin-pin'] || '') === ADMIN_PIN;
}

function splitName(fullName) {
  const parts = fullName.trim().split(/\s+/);
  return { firstName: parts.shift() || fullName, lastName: parts.join(' ') };
}

async function sendToFollowUpBoss(lead) {
  if (!process.env.FOLLOW_UP_BOSS_API_KEY) throw new Error('Follow Up Boss API key is not configured.');
  const person = splitName(lead.name);
  const response = await fetch('https://api.followupboss.com/v1/events', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${process.env.FOLLOW_UP_BOSS_API_KEY}:`).toString('base64')}`,
      'Content-Type': 'application/json',
      'X-System': 'RainierViewHomeBuyersWebsite'
    },
    body: JSON.stringify({
      source: 'rainierhomebuyers.app',
      system: 'RainierViewHomeBuyersWebsite',
      type: 'Seller Inquiry',
      message: [
        `Property address: ${lead.address}`,
        `Currently listed with an agent: ${lead.listed ? 'Yes' : 'No'}`,
        `Informational text consent: ${lead.informationalConsent ? 'Yes' : 'No'}`,
        `Marketing text consent: ${lead.marketingConsent ? 'Yes' : 'No'}`
      ].join('\n'),
      sourceUrl: 'https://www.rainierhomebuyers.app/',
      person: {
        firstName: person.firstName,
        lastName: person.lastName,
        emails: lead.email ? [{ value: lead.email }] : [],
        phones: [{ value: lead.phone }]
      }
    })
  });
  const responseText = await response.text();
  if (!response.ok) throw new Error(`Follow Up Boss returned ${response.status}: ${responseText.slice(0, 350)}`);
}

module.exports = async function handler(req, res) {
  try {
    await ensureTable();

    if (req.method === 'POST') {
      const body = req.body || {};
      if (body.website) return res.status(200).json({ ok: true });

      const address = clean(body.address);
      const name = clean(body.name, 200);
      const phone = clean(body.phone, 100);
      const email = clean(body.email, 320);
      const listed = body.listed === 'Yes';
      if (!address || !name || !phone || !['Yes', 'No'].includes(body.listed)) {
        return res.status(400).json({ error: 'Required fields are missing.' });
      }

      const forwarded = clean(req.headers['x-forwarded-for'], 200).split(',')[0];
      const userAgent = clean(req.headers['user-agent'], 500);
      const rows = await sql`INSERT INTO leads (
        property_address, currently_listed, full_name, phone, email,
        informational_consent, marketing_consent, ip_address, user_agent
      ) VALUES (
        ${address}, ${listed}, ${name}, ${phone}, ${email || null},
        ${Boolean(body.informationalConsent)}, ${Boolean(body.marketingConsent)},
        ${forwarded || null}, ${userAgent || null}
      ) RETURNING id, created_at`;

      let followUpBossStatus = 'Synced';
      try {
        await sendToFollowUpBoss({
          address, listed, name, phone, email,
          informationalConsent: Boolean(body.informationalConsent),
          marketingConsent: Boolean(body.marketingConsent)
        });
        await sql`UPDATE leads SET follow_up_boss_status='Synced', follow_up_boss_error=NULL,
          follow_up_boss_synced_at=NOW(), updated_at=NOW() WHERE id=${rows[0].id}`;
      } catch (followUpBossError) {
        followUpBossStatus = 'Failed';
        const message = clean(followUpBossError.message, 1000);
        console.error('Follow Up Boss sync error:', message);
        await sql`UPDATE leads SET follow_up_boss_status='Failed', follow_up_boss_error=${message},
          updated_at=NOW() WHERE id=${rows[0].id}`;
      }
      return res.status(201).json({ ok: true, lead: rows[0], followUpBossStatus });
    }

    if (!authorized(req)) return res.status(401).json({ error: 'Invalid PIN.' });

    if (req.method === 'GET') {
      const leads = await sql`SELECT id, property_address, currently_listed, full_name,
        phone, email, informational_consent, marketing_consent, status, notes,
        source, follow_up_boss_status, follow_up_boss_error, follow_up_boss_synced_at,
        created_at, updated_at
        FROM leads ORDER BY created_at DESC LIMIT 1000`;
      return res.status(200).json({ leads });
    }

    if (req.method === 'PATCH') {
      const id = Number(req.body?.id);
      const status = clean(req.body?.status, 30);
      const notes = clean(req.body?.notes, 5000);
      if (!Number.isInteger(id) || !['New', 'Contacted', 'Appointment', 'Closed', 'Not Interested'].includes(status)) {
        return res.status(400).json({ error: 'Invalid update.' });
      }
      const rows = await sql`UPDATE leads SET status=${status}, notes=${notes},
        updated_at=NOW() WHERE id=${id} RETURNING id, status, notes, updated_at`;
      if (!rows.length) return res.status(404).json({ error: 'Lead not found.' });
      return res.status(200).json({ ok: true, lead: rows[0] });
    }

    res.setHeader('Allow', 'GET, POST, PATCH');
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (error) {
    console.error('Lead API error:', error);
    return res.status(500).json({ error: 'Server error.' });
  }
};
