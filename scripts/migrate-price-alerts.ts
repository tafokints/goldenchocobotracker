import { config } from 'dotenv';
config({ path: '.env.local' });
config();
import { neon } from '@neondatabase/serverless';

async function main() {
  const url = (
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    ''
  ).trim();
  if (!url) {
    throw new Error('DATABASE_URL is not configured');
  }

  const sql = neon(url);

  await sql`
    CREATE TABLE IF NOT EXISTS sealed_price_alerts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      channel text NOT NULL,
      destination text NOT NULL,
      rule_type text NOT NULL DEFAULT 'sku_target',
      product_slug text,
      target_price_cents integer,
      unsubscribe_token text NOT NULL UNIQUE,
      is_active boolean NOT NULL DEFAULT true,
      last_notified_at timestamptz,
      last_notified_price_cents integer,
      submitter_ip_hash text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS sealed_price_alerts_active_rule_idx
    ON sealed_price_alerts (is_active, rule_type, product_slug)
  `;

  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS sealed_price_alerts_dest_rule_idx
    ON sealed_price_alerts (channel, destination, rule_type, product_slug)
  `;

  console.log('sealed_price_alerts table & indexes verified.');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
