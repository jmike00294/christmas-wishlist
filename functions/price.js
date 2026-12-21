// USD only: never guess the currency or choose an arbitrary price in a range.
export function usdCents(amount,currency){
  const raw=String(amount??"").trim().replace(/\u00a0/g," ");
  const explicit=/^(?:US\$|USD\s*)/i.test(raw)||/\s*USD$/i.test(raw);
  const c=String(currency??"").trim().toUpperCase();
  if(c&&c!=="USD"||!c&&!explicit)return null;
  const s=raw.replace(/^(?:US\$|USD\s*|\$)\s*/i,"").replace(/\s*USD$/i,"").trim();
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(s))return null;
  const n=Math.round(Number(s.replace(/,/g,""))*100);
  return Number.isSafeInteger(n)&&n>=0&&n<=100000000?n:null;
}
export function structuredPrice(root){
  const products=[];
  function walk(n,depth=0){
    if(!n||typeof n!=="object"||depth>7||products.length>20)return;
    if(Array.isArray(n)){for(const x of n.slice(0,50))walk(x,depth+1);return}
    if([n["@type"]].flat().some(t=>t==="Product"||t==="https://schema.org/Product"))products.push(n);
    walk(n["@graph"],depth+1);walk(n.mainEntity,depth+1);
  }
  walk(root);if(products.length!==1)return null;
  const offers=[products[0].offers].flat().filter(Boolean);
  const prices=[];
  for(const o of offers){
    if(!o||typeof o!=="object")return null;
    let v=null;
    if(o.price!=null)v=usdCents(o.price,o.priceCurrency);
    else if(o.lowPrice!=null&&o.highPrice!=null){
      const lo=usdCents(o.lowPrice,o.priceCurrency),hi=usdCents(o.highPrice,o.priceCurrency);
      if(lo!==null&&lo===hi)v=lo;
    }
    if(v===null)return null;
    prices.push(v);
  }
  return prices.length&&prices.every(x=>x===prices[0])?prices[0]:null;
}
export function metadataPrice(meta){
  for(const [amount,currency] of [["product:price:amount","product:price:currency"],["og:price:amount","og:price:currency"],["price","pricecurrency"]]){
    const p=usdCents(meta[amount],meta[currency]);if(p!==null)return p;
  }
  return null;
}
