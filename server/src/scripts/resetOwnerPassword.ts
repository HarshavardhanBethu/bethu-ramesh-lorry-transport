import bcrypt from 'bcryptjs';
import { connectDb, closeDb, query } from '../db/index.js';

async function main() {
  const newPassword = process.argv[2];
  if (!newPassword || newPassword.length < 8) {
    console.error('Usage: npm --prefix server run reset-owner-password -- <NewPasswordMin8Chars>');
    process.exit(1);
  }
  await connectDb();
  const hash = await bcrypt.hash(newPassword, 12);
  const res = await query(
    `UPDATE users
     SET password_hash = $1, token_version = token_version + 1, updated_at = NOW()
     WHERE role = 'owner'
     RETURNING username, full_name`,
    [hash]
  );
  if (res.rowCount === 0) {
    console.error('No owner account exists yet. Register via the Sign Up page.');
  } else {
    console.log(`[Recovery] Password updated for owner "${res.rows[0].username}" (${res.rows[0].full_name}). Old sessions revoked.`);
  }
  await closeDb();
}

main().catch((err) => {
  console.error('[Recovery] Failed:', err);
  process.exit(1);
});
