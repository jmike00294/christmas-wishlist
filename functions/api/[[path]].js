import { ensurePriceChecks } from "../daily-prices.js";
import { preview } from "../link-preview.js";
const json=(x,status=200)=>Response.json(x,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const eq=async(a,b)=>{if(!a||!b)return false;const enc=new TextEncoder();const x=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(a))),y=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(b)));let d=0;for(let i=0;i<x.length;i++)d|=x[i]^y[i];return d===0};
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const str=(x,max)=>typeof x==="string"?x.trim().slice(0,max):"";
function url(x,optional=false){if(optional&&!x)return null;try{const u=new URL(x);if(u.protocol==="https:"&&u.href.length<=2000)return u.href}catch{}fail("Please use an HTTPS product or image link.");}
function imageValue(x){if(!x)return null;if(typeof x==="string"&&x.length<=180000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(x))return x;return url(x,true)}
function gift(b){const name=str(b.name,160);if(!name)fail("Item name is required.");const price=b.price==null||b.price===""?null:Number(b.price);if(price!==null&&(!Number.isInteger(price)||price<0||price>100000000))fail("Invalid price.");return [name,url(b.product_url),imageValue(b.image_url),price,["Normal","Really want this","Nice to have"].includes(b.priority)?b.priority:"Normal",str(b.notes,1000)]}
export async function onRequest({request:r,env:e,params}){
try{
if(!e.DB||!e.ADMIN_KEY||!e.FAMILY_KEY||e.ADMIN_KEY===e.FAMILY_KEY)return json({error:"Website setup is incomplete."},503);
const p=(params.path||[]).join("/"),m=r.method,k=r.headers.get("Authorization")?.replace(/^Bearer /,"")||"";
const isAdmin=p.startsWith("admin/");if(!await eq(k,isAdmin?e.ADMIN_KEY:e.FAMILY_KEY))return json({error:"Invalid access key."},401);
const db=e.DB;
if(m==="GET"&&p==="admin/items"){await ensurePriceChecks(db);return json({items:(await db.prepare("SELECT g.*,pc.successful_at AS price_checked_at,pc.attempted_at AS price_attempted_at,pc.status AS price_check_status FROM gifts g LEFT JOIN price_checks pc ON pc.gift_id=g.id AND pc.product_url=g.product_url ORDER BY g.created_at DESC").all()).results})}
if(m==="GET"&&p==="admin/share")return json({key:e.FAMILY_KEY});
if(m==="GET"&&p==="items"){await ensurePriceChecks(db);return json({items:(await db.prepare("SELECT g.*, c.item_id IS NOT NULL AS purchased,c.buyer_name,pc.successful_at AS price_checked_at FROM gifts g LEFT JOIN claims c ON c.item_id=g.id LEFT JOIN price_checks pc ON pc.gift_id=g.id AND pc.product_url=g.product_url ORDER BY g.created_at DESC").all()).results})}
if(!["POST","PUT","DELETE"].includes(m))return json({error:"Not found"},404);
if(r.headers.get("Origin")!==new URL(r.url).origin)return json({error:"Origin not allowed"},403);
if(!r.headers.get("Content-Type")?.startsWith("application/json"))return json({error:"JSON required"},415);
const raw=await r.text();if(raw.length>(p==="admin/items"?200000:16000))return json({error:"Request too large"},413);
let b;try{b=JSON.parse(raw)}catch{return json({error:"Invalid JSON"},400)}if(!b||typeof b!=="object")fail("Invalid request");
if(p==="admin/preview"&&m==="POST")return json(await preview(b.product_url));
const id=str(b.id,80);
if(p==="admin/items"&&m==="POST"){await db.prepare("INSERT INTO gifts(id,name,product_url,image_url,price,priority,notes) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),...gift(b)).run();return json({ok:true})}
if(p==="admin/items"&&m==="PUT"){await db.prepare("UPDATE gifts SET name=?,product_url=?,image_url=?,price=?,priority=?,notes=? WHERE id=?").bind(...gift(b),id).run();return json({ok:true})}
if(p==="admin/items"&&m==="DELETE"){await db.batch([db.prepare("DELETE FROM claims WHERE item_id=?").bind(id),db.prepare("DELETE FROM gifts WHERE id=?").bind(id)]);return json({ok:true})}
if(p==="claim"&&m==="POST"){const receipt=crypto.randomUUID();const result=await db.prepare("INSERT INTO claims(item_id,buyer_name,receipt) SELECT id,?,? FROM gifts WHERE id=? ON CONFLICT(item_id) DO NOTHING").bind(str(b.name,80),receipt,id).run();if(!result.meta.changes)return json({error:"This gift is already claimed or unavailable."},409);return json({receipt})}
if(p==="undo"&&m==="POST"){const result=await db.prepare("DELETE FROM claims WHERE item_id=? AND receipt=?").bind(id,str(b.receipt,80)).run();if(!result.meta.changes)return json({error:"Only the original purchaser can undo this claim."},403);return json({ok:true})}
return json({error:"Not found"},404)
}catch(err){return json({error:err.status?err.message:"Something went wrong. Please try again."},err.status||500)}
}