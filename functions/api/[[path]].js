import { ensurePriceChecks } from "../daily-prices.js";
import { preview } from "../link-preview.js";
const json=(x,status=200)=>Response.json(x,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const eq=async(a,b)=>{if(!a||!b)return false;const enc=new TextEncoder();const x=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(a))),y=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(b)));let d=0;for(let i=0;i<x.length;i++)d|=x[i]^y[i];return d===0};
const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,"0")).join("");
const secret=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const str=(x,max)=>typeof x==="string"?x.trim().slice(0,max):"";
function personName(x){if(typeof x!=="string")fail("Please enter a name.");const name=x.trim();if(!name||name.length>80||/[\u0000-\u001f\u007f]/.test(name))fail("Name must be between 1 and 80 characters.");return name}
function url(x,optional=false){if(optional&&!x)return null;try{const u=new URL(x);if(u.protocol==="https:"&&u.href.length<=2000)return u.href}catch{}fail("Please use an HTTPS product or image link.");}
function imageValue(x){if(!x)return null;if(typeof x==="string"&&x.length<=180000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(x))return x;return url(x,true)}
function gift(b){const name=str(b.name,160);if(!name)fail("Item name is required.");const price=b.price==null||b.price===""?null:Number(b.price);if(price!==null&&(!Number.isInteger(price)||price<0||price>100000000))fail("Invalid price.");return [name,url(b.product_url),imageValue(b.image_url),price,["Normal","Really want this","Nice to have"].includes(b.priority)?b.priority:"Normal",str(b.notes,1000)]}
export async function onRequest({request:r,env:e,params}){
try{
if(!e.DB||!e.ADMIN_KEY||!e.FAMILY_KEY||e.ADMIN_KEY===e.FAMILY_KEY)return json({error:"Website setup is incomplete."},503);
const p=(params.path||[]).join("/"),m=r.method,k=r.headers.get("Authorization")?.replace(/^Bearer /,"")||"",db=e.DB;
const isAdmin=p.startsWith("admin/"),isPerson=p.startsWith("person/"),creatingPerson=p==="people"&&m==="POST";let person=null;
if(!creatingPerson&&isPerson){const digest=await hash(k);person=await db.prepare("SELECT id,name,CASE WHEN edit_key_hash=? THEN 1 ELSE 0 END AS can_edit FROM people WHERE edit_key_hash=? OR share_key_hash=? LIMIT 1").bind(digest,digest,digest).first();if(!person)return json({error:"Invalid access key."},401)}
else if(!creatingPerson&&!await eq(k,isAdmin?e.ADMIN_KEY:e.FAMILY_KEY))return json({error:"Invalid access key."},401);
if(m==="GET"&&p==="admin/items"){await ensurePriceChecks(db);return json({items:(await db.prepare("SELECT g.*,pc.successful_at AS price_checked_at,pc.attempted_at AS price_attempted_at,pc.status AS price_check_status FROM gifts g LEFT JOIN price_checks pc ON pc.gift_id=g.id AND pc.product_url=g.product_url WHERE g.person_id IS NULL ORDER BY g.created_at DESC").all()).results})}
if(m==="GET"&&p==="admin/share")return json({key:e.FAMILY_KEY});
if(m==="GET"&&p==="items"){await ensurePriceChecks(db);return json({items:(await db.prepare("SELECT g.*, c.item_id IS NOT NULL AS purchased,c.buyer_name,pc.successful_at AS price_checked_at FROM gifts g LEFT JOIN claims c ON c.item_id=g.id LEFT JOIN price_checks pc ON pc.gift_id=g.id AND pc.product_url=g.product_url WHERE g.person_id IS NULL ORDER BY g.created_at DESC").all()).results})}
if(m==="GET"&&p==="person/items"){await ensurePriceChecks(db);const rows=person.can_edit?await db.prepare("SELECT g.*,pc.successful_at AS price_checked_at,pc.attempted_at AS price_attempted_at,pc.status AS price_check_status FROM gifts g LEFT JOIN price_checks pc ON pc.gift_id=g.id AND pc.product_url=g.product_url WHERE g.person_id=? ORDER BY g.created_at DESC").bind(person.id).all():await db.prepare("SELECT g.*,c.item_id IS NOT NULL AS purchased,c.buyer_name,pc.successful_at AS price_checked_at FROM gifts g LEFT JOIN claims c ON c.item_id=g.id LEFT JOIN price_checks pc ON pc.gift_id=g.id AND pc.product_url=g.product_url WHERE g.person_id=? ORDER BY g.created_at DESC").bind(person.id).all();return json({items:rows.results,role:person.can_edit?"edit":"view"})}
if(!["POST","PUT","DELETE"].includes(m))return json({error:"Not found"},404);
if(r.headers.get("Origin")!==new URL(r.url).origin)return json({error:"Origin not allowed"},403);
if(!r.headers.get("Content-Type")?.startsWith("application/json"))return json({error:"JSON required"},415);
const raw=await r.text();if(raw.length>(p==="admin/items"||p==="person/items"?200000:16000))return json({error:"Request too large"},413);
let b;try{b=JSON.parse(raw)}catch{return json({error:"Invalid JSON"},400)}if(!b||typeof b!=="object"||Array.isArray(b))fail("Invalid request");
if(creatingPerson){const name=personName(b.name),id=crypto.randomUUID(),editKey=secret(),shareKey=secret();await db.prepare("INSERT INTO people(id,name,edit_key_hash,share_key_hash) VALUES(?,?,?,?)").bind(id,name,await hash(editKey),await hash(shareKey)).run();return json({edit_key:editKey,share_key:shareKey})}
if(p==="admin/preview"&&m==="POST")return json(await preview(b.product_url));
if(p==="person/preview"&&m==="POST"){if(!person.can_edit)return json({error:"Only the list owner can edit this list."},403);return json(await preview(b.product_url))}
const id=str(b.id,80);
if(p==="admin/items"&&m==="POST"){await db.prepare("INSERT INTO gifts(id,name,product_url,image_url,price,priority,notes) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),...gift(b)).run();return json({ok:true})}
if(p==="admin/items"&&m==="PUT"){await db.prepare("UPDATE gifts SET name=?,product_url=?,image_url=?,price=?,priority=?,notes=? WHERE id=? AND person_id IS NULL").bind(...gift(b),id).run();return json({ok:true})}
if(p==="admin/items"&&m==="DELETE"){await db.batch([db.prepare("DELETE FROM claims WHERE item_id=? AND item_id IN (SELECT id FROM gifts WHERE id=? AND person_id IS NULL)").bind(id,id),db.prepare("DELETE FROM gifts WHERE id=? AND person_id IS NULL").bind(id)]);return json({ok:true})}
if(p==="person/items"){
if(!person.can_edit)return json({error:"Only the list owner can edit this list."},403);
if(m==="POST"){await db.prepare("INSERT INTO gifts(id,person_id,name,product_url,image_url,price,priority,notes) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),person.id,...gift(b)).run();return json({ok:true})}
if(m==="PUT"){await db.prepare("UPDATE gifts SET name=?,product_url=?,image_url=?,price=?,priority=?,notes=? WHERE id=? AND person_id=?").bind(...gift(b),id,person.id).run();return json({ok:true})}
if(m==="DELETE"){await db.batch([db.prepare("DELETE FROM claims WHERE item_id=? AND item_id IN (SELECT id FROM gifts WHERE id=? AND person_id=?)").bind(id,id,person.id),db.prepare("DELETE FROM gifts WHERE id=? AND person_id=?").bind(id,person.id)]);return json({ok:true})}
}
if(p==="claim"&&m==="POST"){const receipt=crypto.randomUUID();const result=await db.prepare("INSERT INTO claims(item_id,buyer_name,receipt) SELECT id,?,? FROM gifts WHERE id=? AND person_id IS NULL ON CONFLICT(item_id) DO NOTHING").bind(str(b.name,80),receipt,id).run();if(!result.meta.changes)return json({error:"This gift is already claimed or unavailable."},409);return json({receipt})}
if(p==="undo"&&m==="POST"){const result=await db.prepare("DELETE FROM claims WHERE item_id=? AND receipt=? AND EXISTS (SELECT 1 FROM gifts WHERE gifts.id=claims.item_id AND gifts.person_id IS NULL)").bind(id,str(b.receipt,80)).run();if(!result.meta.changes)return json({error:"Only the original purchaser can undo this claim."},403);return json({ok:true})}
if(p==="person/claim"&&m==="POST"){if(person.can_edit)return json({error:"Use the family link to purchase gifts."},403);const receipt=crypto.randomUUID();const result=await db.prepare("INSERT INTO claims(item_id,buyer_name,receipt) SELECT id,?,? FROM gifts WHERE id=? AND person_id=? ON CONFLICT(item_id) DO NOTHING").bind(str(b.name,80),receipt,id,person.id).run();if(!result.meta.changes)return json({error:"This gift is already claimed or unavailable."},409);return json({receipt})}
if(p==="person/undo"&&m==="POST"){if(person.can_edit)return json({error:"Use the family link to purchase gifts."},403);const result=await db.prepare("DELETE FROM claims WHERE item_id=? AND receipt=? AND EXISTS (SELECT 1 FROM gifts WHERE gifts.id=claims.item_id AND gifts.person_id=?)").bind(id,str(b.receipt,80),person.id).run();if(!result.meta.changes)return json({error:"Only the original purchaser can undo this claim."},403);return json({ok:true})}
return json({error:"Not found"},404)
}catch(err){return json({error:err.status?err.message:"Something went wrong. Please try again."},err.status||500)}
}