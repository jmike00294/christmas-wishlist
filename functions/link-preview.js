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
  if (!u) return {image_url:null, message:"Automatic previews are not supported for this store yet. You can paste an image URL manually."};
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 6500);
  try {
    let response;
    for (let i=0;i<4;i++) {
      response = await fetch(u.href, {redirect:"manual",signal:abort.signal,headers:{Accept:"text/html,application/xhtml+xml","User-Agent":"WishlistPreview/1.0"}});
      if (![301,302,303,307,308].includes(response.status)) break;
      const next = allowed(response.headers.get("location") || "", u.href);
      await response.body?.cancel();
      if (!next || i===3) return {image_url:null,message:"The store redirected to an unsupported page. Add an image URL manually."};
      u = next;
    }
    if (!response.ok || !/text\/html|application\/xhtml\+xml/i.test(response.headers.get("content-type")||"")) {
      await response.body?.cancel();
      return {image_url:null,message:"This retailer did not provide a readable preview. Add an image URL manually."};
    }
    const meta = new Map(); let ld = "", ldTotal=0; const structured=[];
    const rewriter = new HTMLRewriter()
      .on("meta", {element(e) {
        const k=(e.getAttribute("property")||e.getAttribute("name")||e.getAttribute("itemprop")||"").toLowerCase();
        const v=e.getAttribute("content"); if(v && !meta.has(k) && ["og:image:secure_url","og:image","twitter:image","twitter:image:src","image"].includes(k)) meta.set(k,v);
      }})
      .on("link", {element(e) {if ((e.getAttribute("rel")||"").toLowerCase()==="image_src" && !meta.has("image_src")) meta.set("image_src", e.getAttribute("href"));}})
      .on('script[type="application/ld+json"]', {element(e){ld="";e.onEndTag(()=>{if(ld && ldTotal<150000){try{structured.push(JSON.parse(ld))}catch{}ldTotal+=ld.length}ld=""})},text(t){if(ld.length<60000)ld+=t.text}});
    // Limit streamed HTML to roughly 1 MB; parsing stops early on oversized responses.
    const reader=rewriter.transform(response).body.getReader();let total=0;
    try {while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>1048576){await reader.cancel();break;}}} finally {reader.releaseLock();}
    function productImage(node,depth=0) {
      if(!node||depth>8||typeof node!=="object")return null;
      if(Array.isArray(node)){for(const x of node.slice(0,40)){const v=productImage(x,depth+1);if(v)return v}return null}
      if([node["@type"]].flat().some(t=>t==="Product"||t==="https://schema.org/Product")){
        for(const item of [node.image].flat()){const v=imageURL(typeof item==="object"&&item?item.url||item.contentUrl:item,u.href);if(v)return v}
      }
      return productImage(node["@graph"],depth+1)||productImage(node.mainEntity,depth+1);
    }
    const image = ["og:image:secure_url","og:image","twitter:image","twitter:image:src","image","image_src"].map(k=>imageURL(meta.get(k),u.href)).find(Boolean)||structured.map(x=>productImage(x)).find(Boolean)||null;
    return {image_url:image,message:image?"Thumbnail found.":"No embedded product image found. Add an image URL manually."};
  } catch {return {image_url:null,message:"Could not load the retailer preview. You can add an image URL manually."};}
  finally {clearTimeout(timer);}
}
