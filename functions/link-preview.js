import { metadataPrice, structuredPrice } from "../browser-extension/price.js";
// Authenticated preview only. Global fetch uses public Internet routing (see wrangler.toml).
// Reject IP literals, local names, credentials, unusual ports and self-host requests.
function allowed(raw, base) {
  if(typeof raw!=="string" || !raw.trim())return null;
  try {
    const u = new URL(raw, base);
    const host = u.hostname.toLowerCase().replace(/\.$/,"");
    if(u.protocol!=="https:" || u.port || u.username || u.password || u.href.length>2000)return null;
    if(!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(host))return null;
    if(/(?:^|\.)(localhost|local|internal|lan|home|test|invalid|example|onion|arpa|corp|alt|localdomain)$/.test(host))return null;
    if(/(?:^|\.)janspam002\.workers\.dev$/.test(host))return null;
    u.hostname=host;u.hash="";
    return u;
  }catch{return null;}
}
function imageURL(raw, base) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const u = allowed(raw.trim(), base);
    return u ? u.href : null;
  } catch { return null; }
}
export async function preview(raw, {priceOnly=false}={}) {
  let u = allowed(raw);
  const result=(image_url,message,reason,source,price_cents=null)=>({image_url,message,reason,source,price_cents});
  if(!u)return result(null,"Enter a public HTTPS product link. Local or private addresses are not supported.","unsupported");
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),10000);
  let stage="fetch";
  try {
    let response;
    for(let i=0;i<4;i++){
      response=await fetch(u.href,{redirect:"manual",signal:abort.signal,headers:{Accept:"text/html,application/xhtml+xml","User-Agent":"WishlistPreview/1.1"}});
      if(![301,302,303,307,308].includes(response.status))break;
      const next=allowed(response.headers.get("location")||"",u.href);
      await response.body?.cancel();
      if(!next||i===3)return result(null,"The store redirected to a non-public or unsupported URL. Paste an image URL manually.","redirect");
      u=next;
    }
    if(!response.ok){await response.body?.cancel();return result(null,"The retailer returned HTTP "+response.status+". It may block automatic previews. Paste an image URL manually.","retailer_http_"+response.status);}
    if(!/text\/html|application\/xhtml\+xml/i.test(response.headers.get("content-type")||"")){
      await response.body?.cancel();return result(null,"The retailer did not return an HTML product page.","not_html");
    }
    stage="parse";
    let best=null,rank=0,source="",ld="",ldTotal=0,structuredImage=null,priceMeta=Object.create(null),structuredPrices=[];
    function choose(raw,score,kind){
      if(priceOnly)return;
      const v=imageURL(raw,u.href);
      if(v&&score>rank){best=v;rank=score;source=kind;}
    }
    function productImage(node,depth=0){
      if(!node||depth>7||typeof node!=="object")return null;
      if(Array.isArray(node)){for(const x of node.slice(0,30)){const v=productImage(x,depth+1);if(v)return v}return null}
      if([node["@type"]].flat().some(t=>t==="Product"||t==="https://schema.org/Product")){
        for(const item of [node.image].flat()){const v=imageURL(typeof item==="object"&&item?item.url||item.contentUrl:item,u.href);if(v)return v}
      }
      return productImage(node["@graph"],depth+1)||productImage(node.mainEntity,depth+1);
    }
    const metaRanks={"og:image:secure_url":95,"og:image":90,"twitter:image":80,"twitter:image:src":80,"image":70};
    const amazon=/(^|\.)amazon\.(com|ca|co\.uk|de|fr|it|es|co\.jp|com\.au|in|nl|se|pl|com\.mx|com\.br|sg|ae|sa|com\.be|ie)$/.test(u.hostname);
    const rewriter=new HTMLRewriter()
      .on("meta",{element(e){
        for(const attr of ["property","name","itemprop"]){const k=(e.getAttribute(attr)||"").toLowerCase();if(Object.hasOwn(metaRanks,k))choose(e.getAttribute("content"),metaRanks[k],k);if(["product:price:amount","product:price:currency","og:price:amount","og:price:currency","price","pricecurrency"].includes(k)&&!Object.hasOwn(priceMeta,k))priceMeta[k]=e.getAttribute("content"); }
      }})
      .on("link[rel='image_src']",{element(e){choose(e.getAttribute("href"),65,"image_src")}})
      .on('script[type="application/ld+json"]',{element(){ld=""},text(t){
        if(ld.length<80000&&ldTotal<120000)ld+=t.text;
        if(t.lastInTextNode&&ld){ldTotal+=ld.length;try{const parsed=JSON.parse(ld);const p=structuredPrice(parsed);if(p!==null)structuredPrices.push(p);const v=priceOnly?null:productImage(parsed);if(v){structuredImage=v;choose(v,85,"Product JSON-LD")}}catch{}ld=""}
      }})
      .on("img",{element(e){
        const id=e.getAttribute("id")||"",itemprop=e.getAttribute("itemprop")||"";
        if(amazon&&["landingImage","imgBlkFront","main-image","ebooksImgBlkFront"].includes(id)){
          choose(e.getAttribute("data-old-hires"),100,"Amazon product image");
          choose(e.getAttribute("src"),97,"Amazon product image");
        }else if(itemprop==="image")choose(e.getAttribute("data-src")||e.getAttribute("src"),72,"Product image");
        else if(/(?:^|[\s_-])(?:product[-_ ]?(?:main[-_ ]?)?image|main[-_ ]?product[-_ ]?image|product[-_ ]?hero)(?:$|[\s_-])/i.test(id+" "+(e.getAttribute("class")||"")))choose(e.getAttribute("data-src")||e.getAttribute("src"),50,"Product image element");
      }});
    const reader=rewriter.transform(response).body.getReader();let bytes=0;
    try{
      while(true){
        const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;
        if((priceOnly&&metadataPrice(priceMeta)!==null)||bytes>=(priceOnly?393216:1048576)){await reader.cancel();break}
      }
    }catch(err){if(!best&&metadataPrice(priceMeta)===null&&!structuredPrices.length)throw err}
    finally{reader.releaseLock()}
    const price=metadataPrice(priceMeta)??(structuredPrices.length&&structuredPrices.every(p=>p===structuredPrices[0])?structuredPrices[0]:null);
    if(best||price!==null)return result(best,[best?"Thumbnail found ("+source+").":"No thumbnail found.",price!==null?"USD price found.":"No exact USD price found."].join(" "),"found",source,price);
    return result(null,"No product image or exact USD price was found in the retailer’s initial HTML.","no_metadata");
  }catch(err){
    const reason=abort.signal.aborted?"timeout":stage+"_failed";
    console.warn("Wishlist thumbnail lookup",reason,err?.name||"Error");
    return result(null,reason==="timeout"?"The retailer took too long to respond. Try again or paste an image URL.":"Thumbnail lookup failed during "+stage+". Try again or paste an image URL.",reason);
  }finally{clearTimeout(timer)}
}
