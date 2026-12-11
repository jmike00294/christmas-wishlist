// Only fetch known public shopping sites, never forward credentials or follow unchecked redirects.
const domains = ["amazon.com","amzn.to","a.co","walmart.com","target.com","bestbuy.com","etsy.com","ebay.com","lego.com","rei.com","backcountry.com","evo.com","neversummer.com","nidecker.com","montecwear.com","gladeoptics.com","burton.com","clew-snowboarding.com","apple.com","costco.com","homedepot.com","lowes.com","ikea.com","wayfair.com","chewy.com","petsmart.com","petco.com","barnesandnoble.com","dragonsteelbooks.com","bookshop.org","sephora.com","ulta.com","nordstrom.com","macys.com","nike.com","adidas.com","lululemon.com","shop.app","steampowered.com","gamestop.com","uncommongoods.com","kohls.com","dickssportinggoods.com","casabrews.com","jbl.com","zonli.com"];
function allowed(raw, base) {
  try {
    const u = new URL(raw, base);
    const host = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || u.port || u.username || u.password || u.href.length > 2000) return null;
    if (!domains.some(d => host === d || host.endsWith("." + d))) return null;
    u.hash = "";
    return u;
  } catch { return null; }
}
function imageURL(raw, base) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim(), base);
    return u.protocol === "https:" && !u.username && !u.password && u.href.length <= 2000 ? u.href : null;
  } catch { return null; }
}
export async function preview(raw) {
  let u = allowed(raw);
  const result=(image_url,message,reason,source)=>({image_url,message,reason,source});
  if(!u)return result(null,"Automatic previews are not supported for this store yet. Paste an image URL manually.","unsupported");
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),10000);
  let stage="fetch";
  try {
    let response;
    for(let i=0;i<4;i++){
      response=await fetch(u.href,{redirect:"manual",signal:abort.signal,headers:{Accept:"text/html,application/xhtml+xml","User-Agent":"WishlistPreview/1.1"}});
      if(![301,302,303,307,308].includes(response.status))break;
      const next=allowed(response.headers.get("location")||"",u.href);
      await response.body?.cancel();
      if(!next||i===3)return result(null,"The store redirected to an unsupported page. Paste an image URL manually.","redirect");
      u=next;
    }
    if(!response.ok){await response.body?.cancel();return result(null,"The retailer returned HTTP "+response.status+". It may block automatic previews. Paste an image URL manually.","retailer_http_"+response.status);}
    if(!/text\/html|application\/xhtml\+xml/i.test(response.headers.get("content-type")||"")){
      await response.body?.cancel();return result(null,"The retailer did not return an HTML product page.","not_html");
    }
    stage="parse";
    let best=null,rank=0,source="",ld="",ldTotal=0,structuredImage=null;
    function choose(raw,score,kind){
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
    const amazon=u.hostname==="amazon.com"||u.hostname.endsWith(".amazon.com");
    const rewriter=new HTMLRewriter()
      .on("meta",{element(e){
        const k=(e.getAttribute("property")||e.getAttribute("name")||e.getAttribute("itemprop")||"").toLowerCase();
        if(metaRanks[k])choose(e.getAttribute("content"),metaRanks[k],k);
      }})
      .on("link[rel='image_src']",{element(e){choose(e.getAttribute("href"),65,"image_src")}})
      .on('script[type="application/ld+json"]',{element(){ld=""},text(t){
        if(ld.length<80000&&ldTotal<120000)ld+=t.text;
        if(t.lastInTextNode&&ld){ldTotal+=ld.length;try{const v=productImage(JSON.parse(ld));if(v){structuredImage=v;choose(v,85,"Product JSON-LD")}}catch{}ld=""}
      }})
      .on("img",{element(e){
        const id=e.getAttribute("id")||"",itemprop=e.getAttribute("itemprop")||"";
        if(amazon&&["landingImage","imgBlkFront","main-image","ebooksImgBlkFront"].includes(id)){
          choose(e.getAttribute("data-old-hires"),100,"Amazon product image");
          choose(e.getAttribute("src"),97,"Amazon product image");
        }else if(itemprop==="image")choose(e.getAttribute("data-src")||e.getAttribute("src"),72,"Product image");
      }});
    const reader=rewriter.transform(response).body.getReader();let bytes=0;
    try{
      while(true){
        const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;
        if((best&&rank>=90)||bytes>=786432){await reader.cancel();break}
      }
    }catch(err){if(!best)throw err}
    finally{reader.releaseLock()}
    if(best)return result(best,"Thumbnail found ("+source+").","found",source);
    return result(null,"No product image was found in the retailer's initial HTML. Paste an image URL manually.","no_metadata");
  }catch(err){
    const reason=abort.signal.aborted?"timeout":stage+"_failed";
    console.warn("Wishlist thumbnail lookup",reason,err?.name||"Error");
    return result(null,reason==="timeout"?"The retailer took too long to respond. Try again or paste an image URL.":"Thumbnail lookup failed during "+stage+". Try again or paste an image URL.",reason);
  }finally{clearTimeout(timer)}
}
