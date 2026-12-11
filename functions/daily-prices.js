import { preview } from "./link-preview.js";
export const ensurePriceChecks=db=>db.prepare(`CREATE TABLE IF NOT EXISTS price_checks (
  gift_id TEXT PRIMARY KEY REFERENCES gifts(id) ON DELETE CASCADE,
  product_url TEXT NOT NULL,
  attempted_at TEXT NOT NULL,
  successful_at TEXT,
  status TEXT NOT NULL
)`).run();

export async function refreshNextPrice(db,now=new Date()){
  await ensurePriceChecks(db);
  const day=now.toISOString().slice(0,10), stamp=now.toISOString();
  const gift=await db.prepare(`SELECT g.id,g.product_url,g.price
    FROM gifts g LEFT JOIN price_checks pc ON pc.gift_id=g.id AND pc.product_url=g.product_url
    WHERE pc.attempted_at IS NULL OR pc.attempted_at < ?
    ORDER BY pc.attempted_at ASC,g.created_at ASC,g.id ASC LIMIT 1`).bind(day).first();
  if(!gift)return {status:"idle"};
  // Mark the attempt before fetching, so a CPU-limited or failed lookup cannot starve the rest of the list.
  const mark=await db.prepare(`INSERT INTO price_checks(gift_id,product_url,attempted_at,status)
    SELECT id,product_url,?,'checking' FROM gifts WHERE id=? AND product_url=?
    ON CONFLICT(gift_id) DO UPDATE SET
      successful_at=CASE WHEN price_checks.product_url=excluded.product_url THEN price_checks.successful_at ELSE NULL END,
      product_url=excluded.product_url,attempted_at=excluded.attempted_at,status='checking'
    WHERE price_checks.product_url<>excluded.product_url OR price_checks.attempted_at < ?`)
    .bind(stamp,gift.id,gift.product_url,day).run();
  if(!mark.meta.changes)return {status:"skipped"};
  let result;try{result=await preview(gift.product_url,{priceOnly:true})}catch{result={reason:"lookup_failed"}}
  const price=result.price_cents;
  if(!Number.isInteger(price)||price<0||price>100000000){
    await db.prepare("UPDATE price_checks SET status=? WHERE gift_id=? AND product_url=? AND attempted_at=?")
      .bind("unavailable",gift.id,gift.product_url,stamp).run();
    return {status:"unavailable"};
  }
  // A concurrent edit of a price or link wins over an older scheduled result.
  const changed=await db.batch([
    db.prepare("UPDATE gifts SET price=? WHERE id=? AND product_url=? AND price IS ? AND EXISTS (SELECT 1 FROM price_checks WHERE gift_id=? AND attempted_at=? AND status='checking')").bind(price,gift.id,gift.product_url,gift.price,gift.id,stamp),
    db.prepare(`UPDATE price_checks SET status=CASE WHEN EXISTS(SELECT 1 FROM gifts WHERE id=? AND product_url=? AND price=?) THEN 'success' ELSE 'skipped' END,
      successful_at=CASE WHEN EXISTS(SELECT 1 FROM gifts WHERE id=? AND product_url=? AND price=?) THEN ? ELSE successful_at END
      WHERE gift_id=? AND product_url=? AND attempted_at=?`).bind(gift.id,gift.product_url,price,gift.id,gift.product_url,price,stamp,gift.id,gift.product_url,stamp)
  ]);
  return {status:changed[0].meta.changes?"success":"skipped"};
}
