# Email accounts on Cloudflare Workers
Before deploying this branch:
1. In Firebase create a dedicated project and web app. Enable Email/Password authentication, require 8+ characters and enable email enumeration protection. Use Firebase's default hosted verification and reset handlers. The web API key is public. Allow Identity Toolkit requests from the Worker and browser.
2. Keep DB and FAMILY_KEY unchanged. Set Worker variables FIREBASE_API_KEY (web API key) and LEGACY_OWNER_EMAIL (Jan's exact login email) BEFORE first login. ADMIN_KEY is retired. The first verified login binds the original list permanently to that Firebase UID. Keep this project and account.
3. Back up D1. For a fresh DB run schema.sql first. Run accounts.sql ONCE on the existing DB immediately before deploying worker.js and public/ together. Pause writes during rollout. Do not roll back to unscoped code after new accounts add gifts.
4. Test / and /admin/, verification, reset, sign out and two separate accounts. Check the original /#family-key link and a new family link privately. Anyone holding a family link can see claims. Sign-in is in memory only and expires after about an hour. Reload to sign in again.
