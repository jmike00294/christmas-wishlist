import { ensurePriceChecks } from "../daily-prices.js";
import { preview } from "../link-preview.js";
const json=(x,status=200)=>Response.json(x,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const eq=async(a,b)=>{if(!a||!b)return false;const enc=new TextEncoder();const x=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(a))),y=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(b)));let d=0;for(let i=0;i<x.length;i++)d|=x[i]^y[i];return d===0};
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const str=(x,max)=>typeof x==="string"?x.trim().slice(0,max):"";
function url(x,optional=false){if(optional&&!x)return null;try{const u=new URL(x);if(u.protocol==="https:"&&u.href.length<=2000)return u.href}catch{}fail("Please use an HTTPS product or image link.");}
function imageValue(x){if(!x)return null;if(typeof x==="string"&&x.length<=180000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(x))return x;return url(x,true)}
function gift(b){const name=str(b.name,160);if(!name)fail("Item name is required.");const price=b.price==null||b.price===""?null:Number(b.price);if(price!==null&&(!Number.isInteger(price)||price<0||price>100000000))fail("Invalid price.");return [name,url(b.product_url),imageValue(b.image_url),price,["Normal","Really want this","Nice to have"].includes(b.priority)?b.priority:"Normal",str(b.notes,1000)]}
async function ensurePrivacy(db){
  const exists=async()=> (await db.prepare("PRAGMA table_info(gifts)").all()).results.some(column=>column.name==="is_private");
  if(await exists())return;
  try{
    await db.prepare("ALTER TABLE gifts ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0").run();
  }catch(error){
    // Another request may have added the column concurrently.
    if(!await exists())throw error;
  }
}
async function sharedOwner(db,key,familyKey){
  if(await eq(key,familyKey))return "legacy";
  if(!key)return null;
  return (await db.prepare("SELECT owner FROM list_accounts WHERE share=? AND owner!='legacy'").bind(key).first())?.owner;
}

async function friends(db,owner,request,body,familyKey){
  const method=request.method;
  await db.prepare(`CREATE TABLE IF NOT EXISTS saved_lists(
    owner TEXT NOT NULL, share TEXT NOT NULL, nickname TEXT NOT NULL,
    PRIMARY KEY(owner,share))`).run();
  if(method==="POST"){
    const invalid="Not a valid wish list";
    let link;
    try{link=new URL(body.url)}catch{fail(invalid)}
    if(link.origin!==new URL(request.url).origin || link.pathname!=="/" ||
       link.username || link.password || link.search || !link.hash)fail(invalid);
    const key=link.hash.slice(1);
    const target=await sharedOwner(db,key,familyKey);
    if(!target || target===owner)fail(invalid);
    const result=await db.prepare("INSERT OR IGNORE INTO saved_lists(owner,share,nickname) VALUES(?,?,?)")
      .bind(owner,key,str(body.nickname,60)).run();
    if(!result.meta.changes)fail("This wish list is already saved.",409);
  }else if(method==="DELETE"){
    await db.prepare("DELETE FROM saved_lists WHERE owner=? AND share=?").bind(owner,body.share).run();
  }else if(method!=="GET")fail("Method not allowed",405);
  const rows=await db.prepare("SELECT share,nickname FROM saved_lists WHERE owner=? ORDER BY rowid").bind(owner).all();
  return json({friends:rows.results});
}
export async function onRequest({request:r,env:e,params}){
try{
if(!e.DB||!e.FAMILY_KEY||e.ADMIN_KEY===e.FAMILY_KEY)return json({error:"Website setup is incomplete."},503);
const p=(params.path||[]).join("/"),m=r.method,k=r.headers.get("Authorization")?.replace(/^Bearer /,"")||"";
const db=e.DB;
if(p==="config") return json({apiKey:e.FIREBASE_API_KEY});
let owner="legacy", share=e.FAMILY_KEY;
if(p.startsWith("admin/")){
  if(!k || !e.FIREBASE_API_KEY) return json({error:"Please sign in."},401);
  const check=await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(e.FIREBASE_API_KEY),{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({idToken:k})
  });
  const user=check.ok && (await check.json()).users?.[0];
  if(!user?.emailVerified || !user.localId || !user.email) return json({error:"Please sign in again with a verified email."},401);
  const uid=user.localId;
  const initial=user.email.toLowerCase()===e.LEGACY_OWNER_EMAIL?.trim().toLowerCase();
  await db.prepare("INSERT OR IGNORE INTO list_accounts(uid,owner,share) VALUES(?,?,?)")
    .bind(uid,initial?"legacy":crypto.randomUUID(),initial?e.FAMILY_KEY:crypto.randomUUID()).run();
  const account=await db.prepare("SELECT owner,share FROM list_accounts WHERE uid=?").bind(uid).first();
  if(!account)return json({error:"Contact the site owner to restore access."},403);
  owner=account.owner;
  share=owner==="legacy"?e.FAMILY_KEY:account.share;
}else{
  owner=await sharedOwner(db,k,e.FAMILY_KEY);
  if(!owner)return json({error:"Invalid access key."},401);
}
if(p==="admin/friends"&&m==="GET")return await friends(db,owner,r,null,e.FAMILY_KEY);
if(["admin/items","items","claim","undo"].includes(p))await ensurePrivacy(db);
if(m==="GET"&&p==="admin/items"){await ensurePriceChecks(db);return json({items:(await db.prepare("SELECT g.is_private,g.id,g.name,g.product_url,g.image_url,g.price,g.priority,g.notes,g.created_at,pc.successful_at AS price_checked_at,pc.attempted_at AS price_attempted_at,pc.status AS price_check_status FROM gifts g LEFT JOIN price_checks pc ON pc.gift_id=g.id AND pc.product_url=g.product_url WHERE g.owner=? ORDER BY g.created_at DESC").bind(owner).all()).results})}
if(m==="GET"&&p==="admin/share")return json({key:share});
if(m==="GET"&&p==="items"){await ensurePriceChecks(db);return json({items:(await db.prepare("SELECT g.id,g.name,g.product_url,g.image_url,g.price,g.priority,g.notes,g.created_at, c.item_id IS NOT NULL AS purchased,c.buyer_name,pc.successful_at AS price_checked_at FROM gifts g LEFT JOIN claims c ON c.item_id=g.id LEFT JOIN price_checks pc ON pc.gift_id=g.id AND pc.product_url=g.product_url WHERE g.owner=? AND g.is_private=0 ORDER BY g.created_at DESC").bind(owner).all()).results})}
if(!["POST","PUT","DELETE"].includes(m))return json({error:"Not found"},404);
if(r.headers.get("Origin")!==new URL(r.url).origin)return json({error:"Origin not allowed"},403);
if(!r.headers.get("Content-Type")?.startsWith("application/json"))return json({error:"JSON required"},415);
const raw=await r.text();if(raw.length>(p==="admin/items"?200000:16000))return json({error:"Request too large"},413);
let b;try{b=JSON.parse(raw)}catch{return json({error:"Invalid JSON"},400)}if(!b||typeof b!=="object")fail("Invalid request");
if(p==="admin/friends")return await friends(db,owner,r,b,e.FAMILY_KEY);
if(p==="admin/preview"&&m==="POST")return json(await preview(b.product_url));
const id=str(b.id,80);
if(p==="admin/items"&&m==="POST"){await db.prepare("INSERT INTO gifts(owner,id,name,product_url,image_url,price,priority,notes,is_private) VALUES(?,?,?,?,?,?,?,?,?)").bind(owner,crypto.randomUUID(),...gift(b),b.is_private===true?1:0).run();return json({ok:true})}
if(p==="admin/items"&&m==="PUT"){await db.prepare("UPDATE gifts SET name=?,product_url=?,image_url=?,price=?,priority=?,notes=?,is_private=COALESCE(?,is_private) WHERE id=? AND owner=?").bind(...gift(b),typeof b.is_private==='boolean'?Number(b.is_private):null,id,owner).run();return json({ok:true})}
if(p==="admin/items"&&m==="DELETE"){await db.batch([db.prepare("DELETE FROM claims WHERE item_id IN (SELECT id FROM gifts WHERE id=? AND owner=?)").bind(id,owner),db.prepare("DELETE FROM gifts WHERE id=? AND owner=?").bind(id,owner)]);return json({ok:true})}
if(p==="claim"&&m==="POST"){const receipt=crypto.randomUUID();const result=await db.prepare("INSERT INTO claims(item_id,buyer_name,receipt) SELECT id,?,? FROM gifts WHERE id=? AND owner=? AND is_private=0 ON CONFLICT(item_id) DO NOTHING").bind(str(b.name,80),receipt,id,owner).run();if(!result.meta.changes)return json({error:"This gift is already claimed or unavailable."},409);return json({receipt})}
if(p==="undo"&&m==="POST"){const result=await db.prepare("DELETE FROM claims WHERE item_id=? AND receipt=? AND item_id IN (SELECT id FROM gifts WHERE owner=? AND is_private=0)").bind(id,str(b.receipt,80),owner).run();if(!result.meta.changes)return json({error:"Only the original purchaser can undo this claim."},403);return json({ok:true})}
return json({error:"Not found"},404)
}catch(err){return json({error:err.status?err.message:"Something went wrong. Please try again."},err.status||500)}
}
