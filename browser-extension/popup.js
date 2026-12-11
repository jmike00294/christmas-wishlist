import { metadataPrice, structuredPrice, usdCents } from "./price.js";
const b=document.querySelector('#capture'),status=document.querySelector('#status');
b.onclick=async()=>{b.disabled=true;status.textContent='Reading the open product page…';try{
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
 if(!tab||!tab.id||!/^https:\/\//.test(tab.url||''))throw Error('Open a public HTTPS product page first.');
 const [{result}]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>{
   const https=x=>{if(typeof x!=='string'||!x.trim())return '';try{const u=new URL(x,location.href);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}};
   const meta=k=>document.querySelector('meta[property="'+k+'"],meta[name="'+k+'"]')?.content||'';
   const product=document.querySelector('#landingImage,#imgBlkFront,[data-listing-image] img,[data-carousel-image] img,img[itemprop="image"]');
   let image=https(meta('og:image:secure_url')||meta('og:image')||meta('twitter:image')||product?.currentSrc||product?.src||'');
   if(!image){const imgs=Array.from(document.images).filter(i=>i.naturalWidth>=250&&i.naturalHeight>=250).sort((a,b)=>b.naturalWidth*b.naturalHeight-a.naturalWidth*a.naturalHeight);image=https(imgs[0]?.currentSrc||imgs[0]?.src||'')}
   const priceMeta={};
   for(const k of ["product:price:amount","product:price:currency","og:price:amount","og:price:currency","price","pricecurrency"]){
     const e=document.querySelector('meta[property="'+k+'"],meta[name="'+k+'"],meta[itemprop="'+k+'"],meta[itemprop="'+(k==="pricecurrency"?"priceCurrency":k)+'"]');
     if(e?.content)priceMeta[k]=e.content;
   }
   const jsonLd=Array.from(document.querySelectorAll('script[type="application/ld+json"]')).slice(0,15).map(x=>x.textContent.slice(0,100000));
   const visible=[];
   for(const sel of ['[data-buy-box-listing-price]','[data-testid="listing-price"]','#corePrice_feature_div .a-price .a-offscreen','#corePriceDisplay_desktop_feature_div .a-price .a-offscreen','[itemprop="price"]']){
     const e=document.querySelector(sel);if(e)visible.push((e.getAttribute('content')||e.innerText||e.textContent||'').trim().slice(0,160));
   }
   return {priceMeta,jsonLd,visible,name:(meta('og:title')||document.querySelector('h1')?.textContent||document.title).trim().slice(0,160),product_url:location.href.slice(0,2000),image_url:image.slice(0,2000)};
 }});
 if(!result?.product_url)throw Error('No product page found.');
 const meta=result.priceMeta||{};const currency=meta["product:price:currency"]||meta["og:price:currency"]||meta.pricecurrency;
 const visiblePrices=(result.visible||[]).map(s=>usdCents(s,currency)).filter(x=>x!==null);
 const structured=(result.jsonLd||[]).map(x=>{try{return structuredPrice(JSON.parse(x))}catch{return null}}).filter(x=>x!==null);
 const unique=a=>a.length&&a.every(v=>v===a[0])?a[0]:null;
 const price_cents=unique(visiblePrices)??metadataPrice(meta)??unique(structured);
 const captured={name:result.name,product_url:result.product_url,image_url:result.image_url,price_cents};
 await chrome.tabs.create({url:'https://christmas-wishlist.janspam002.workers.dev/admin/#import='+encodeURIComponent(JSON.stringify(captured))});
 status.textContent='Review your captured gift on the admin page. Sign in if prompted.';
}catch(e){status.textContent=e.message}finally{b.disabled=false}};