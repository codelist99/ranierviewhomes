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
}

function clean(value, max = 500) {
  return String(value || '').trim().slice(0, max);
}

function authorized(req) {
  return String(req.headers['x-admin-pin'] || '') === ADMIN_PIN;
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
      return res.status(201).json({ ok: true, lead: rows[0] });
    }

    if (!authorized(req)) return res.status(401).json({ error: 'Invalid PIN.' });

    if (req.method === 'GET') {
      const leads = await sql`SELECT id, property_address, currently_listed, full_name,
        phone, email, informational_consent, marketing_consent, status, notes,
        source, created_at, updated_at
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
