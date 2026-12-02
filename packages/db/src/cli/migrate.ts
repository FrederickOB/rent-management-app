import { runMigrations } from '../migrate';
import { databaseUrlsFromEnv } from '../urls';

// DATABASE_OWNER_URL locally; a deployed migration task gives the parts instead (M12 decision 6).
const ownerUrl = databaseUrlsFromEnv(process.env).ownerUrl;
if (!ownerUrl) {
  console.error('DATABASE_OWNER_URL is not set. Copy .env.example to .env for local development.');
  process.exit(1);
}

await runMigrations(ownerUrl);
console.log('Database migrations applied.');
