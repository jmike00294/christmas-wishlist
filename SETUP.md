# Christmas Wishlist — existing Cloudflare Worker

The existing Worker is configured by wrangler.toml, using public/ for static assets, worker.js for API requests, and DB for the existing D1 database. GitHub stores code, not gifts or secret keys. Stay on the free plan; no paid domain is required.

1. In Cloudflare Workers & Pages > christmas-wishlist > Settings > Build, verify the linked GitHub repository is jmike00294/christmas-wishlist, branch main, root repository directory, deploy command npx wrangler deploy, no build command required. Deploy the latest commit.
2. In Storage & databases > D1 > christmas-wishlist > Console, execute the statements in schema.sql if not already initialized. They are safe to rerun.
3. In the Worker's production Variables and Secrets, set ADMIN_KEY and FAMILY_KEY to distinct, strong random URL-safe strings (at least 32 characters; use letters, numbers, hyphens and underscores). Do not commit or share these keys in chat. The configuration uses keep_vars to preserve dashboard variables; verify both keys remain present after deployment.
4. Open https://christmas-wishlist.janspam002.workers.dev/api/admin/items without credentials. Expected JSON: {"error":"Invalid access key."} with HTTP 401. "Website setup is incomplete." means a binding or key is missing or the keys are equal.
5. Open https://christmas-wishlist.janspam002.workers.dev/admin/ and sign in with ADMIN_KEY. Add a dummy gift, copy the family link, and open in a private window. Test claim, duplicate claim prevention, undo and deletion. The owner page intentionally hides purchase status.
6. The family link grants anyone holding it access to the list and purchaser names. Keep it private. Claims are self-reported. Only the browser with the receipt can undo a claim; a lost receipt requires removal in D1. Rotate FAMILY_KEY if leaked.

Manual prices and automatic thumbnails from public HTTPS product URLs are supported. The authenticated preview checks published metadata and product image elements; retailer blocks, dynamically rendered pages, or image hotlink protection may prevent a preview. In that case, right-click the product image in your browser, copy its image address, and paste it into the thumbnail field. No paid preview service is used. Free tiers are subject to limits. A successful code commit does not prove that the live deployment or database is operational.


If a store blocks automated previews (e.g. Etsy HTTP 403), use the admin form's image upload or clipboard paste. Photos are resized to small JPEG thumbnails and saved in the existing D1 image_url column; no new table or paid storage needed. Optional browser capture instructions: browser-extension/README.md.

Automatic price detection reads exact USD prices from product metadata when available. Price remains editable; foreign-currency or ambiguous price ranges are not automatically filled. Prices are captured when adding/editing, not continuously monitored. The optional browser capture extension can also read the price from the open store page.
