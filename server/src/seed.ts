import { getDb, q1 } from './db/index.js';
import { seedDemoData } from './services/demoData.js';
import { isLocalMode } from './config.js';

// Local mode only: creates demo@voiceblast.local with sample data (all flagged DEMO).
if (!isLocalMode) { console.error('Seeding creates a local demo user and only runs in local mode (SUPABASE_URL empty). Sign up in the app, then use Settings → Load demo data.'); process.exit(1); }
await getDb();
let u = await q1('select id from auth.users where email = $1', ['demo@voiceblast.local']);
if (!u) u = await q1(`insert into auth.users (email, raw_user_meta_data) values ('demo@voiceblast.local', '{"name":"Demo User"}') returning id`);
await q1(`update profiles set name = 'Demo User' where user_id = $1`, [u!.id]);
console.log(await seedDemoData(u!.id), '→ sign in locally with demo@voiceblast.local');
process.exit(0);
