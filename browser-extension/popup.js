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
   return {name:(meta('og:title')||document.querySelector('h1')?.textContent||document.title).trim().slice(0,160),product_url:location.href.slice(0,2000),image_url:image.slice(0,2000)};
 }});
 if(!result?.product_url)throw Error('No product page found.');
 await chrome.tabs.create({url:'https://christmas-wishlist.janspam002.workers.dev/admin/#import='+encodeURIComponent(JSON.stringify(result))});
 status.textContent='Review your captured gift on the admin page. Sign in if prompted.';
}catch(e){status.textContent=e.message}finally{b.disabled=false}};