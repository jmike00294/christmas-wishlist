'use strict';
const app=document.querySelector('#app'),admin=document.body.dataset.admin==='true'||!location.hash.slice(1);
let key=admin?'':location.hash.slice(1),items=[],editing=null,filter='all',sort='new',busy=false;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const button=(text,fn,cls='')=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b};
const field=(label,name,type='text',value='')=>{const l=el('label',label),i=el('input');i.name=name;i.type=type;i.value=value??'';l.append(i);return l};
const safe=x=>{try{const u=new URL(x);return u.protocol==='https:'?u.href:null}catch{return null}};
const picture=x=>typeof x==='string'&&x.length<=180000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(x)?x:safe(x);
const notice=el('p','','muted');notice.setAttribute('role','status');
function msg(t,error=false){notice.textContent=t;notice.className=error?'error':'muted'}
async function api(path,method='GET',data){const r=await fetch('/api/'+path,{method,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})});let x;try{x=await r.json()}catch{throw Error('The wishlist API is unavailable (HTTP '+r.status+'). Check the Worker deployment and API routing.')}if(admin&&r.status===401&&key){key='';items=[];editing=null;login()}if(!r.ok)throw Error(x.error||'Request failed');return x}
async function run(fn){if(busy)return;busy=true;document.querySelectorAll('button').forEach(b=>b.disabled=true);msg('');try{await fn()}catch(e){msg(e.message,true)}finally{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false)}}
function quantityField(label,value,max=9999){
  const fieldNode=field(label,'quantity','number',value);
  Object.assign(fieldNode.lastChild,{min:1,max,step:1,required:true});
  return fieldNode;
}
function purchaseControls(c,g){
  if(g.purchased)c.classList.add('fulfilled');
  c.append(el('p',(g.purchased?'✓ Purchased · ':'')+g.remaining+' of '+g.quantity+' remaining',
    g.purchased?'status claimed':'status'));
  for(const buyer of g.buyers)c.append(el('p',(buyer.name||'Anonymous')+' bought '+buyer.quantity,'muted'));

  // Keep each purchase independently undoable, including pre-quantity receipts.
  const prefix='gift-receipt:'+g.id;
  for(let i=0;i<localReceiptCount();i++){
    const storageKey=localStorage.key(i);
    if(storageKey!==prefix&&!storageKey?.startsWith(prefix+':'))continue;
    const receipt=localStorage.getItem(storageKey);
    const count=storageKey===prefix?1:storageKey.split(':')[2];
    c.append(button('Undo my purchase ('+count+')',()=>run(async()=>{
      await api('undo','POST',{id:g.id,receipt});
      try{localStorage.removeItem(storageKey)}catch{}
      await load();
      msg('Purchase undone.');
    }),'secondary'));
  }
  if(g.purchased)return;
  const form=el('form');
  form.append(quantityField('Quantity purchased',1,g.remaining),field('Your name (optional)','name'),
    el('button','Mark as purchased'));
  form.elements.name.maxLength=80;
  form.onsubmit=e=>{
    e.preventDefault();
    const quantity=Number(form.elements.quantity.value);
    if(!confirm('Mark '+quantity+' × '+g.name+' as purchased?'))return;
    run(async()=>{
      let result;
      try{result=await api('claim','POST',{id:g.id,name:form.elements.name.value,quantity})}
      catch(error){await load();throw error}
      let saved=true;
      try{localStorage.setItem(prefix+':'+quantity+':'+result.receipt,result.receipt)}catch{saved=false}
      await load();
      msg(saved?'Purchase marked. Thank you!':'Purchase marked. Browser storage unavailable for undo.');
    });
  };
  c.append(form);
}
function localReceiptCount(){
  try{return localStorage.length}catch{return 0}
}
function card(g){const c=el('article',undefined,'gift'),placeholder=()=>el('div','♡','placeholder'),u=picture(g.image_url);if(u){const img=el('img');img.src=u;img.alt=g.name;img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>img.replaceWith(placeholder());c.append(img)}else c.append(placeholder());c.append(el('h3',g.name),el('p',g.price==null?'Price not listed':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(g.price/100),'price'));if(g.price_checked_at){const d=new Date(g.price_checked_at);if(!Number.isNaN(d.getTime()))c.append(el('p','Price checked '+d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}),'muted'))}if(admin&&g.price_check_status&&g.price_check_status!=='success')c.append(el('p',g.price_check_status==='unavailable'?'Latest automatic price check unavailable; saved price retained.':g.price_check_status==='checking'?'Automatic price check pending or interrupted; saved price retained.':'Latest check skipped; saved price retained.','muted'));if(admin)c.append(el('p','Quantity wanted: '+g.quantity,'status'));if(admin&&g.is_private)c.append(el('p','Private','status'));if(g.priority!=='Normal')c.append(el('p',g.priority,'status'));if(g.notes)c.append(el('p',g.notes));const link=safe(g.product_url);if(link){const a=el('a','View product ↗','button secondary');a.href=link;a.target='_blank';a.rel='noopener noreferrer';c.append(a)}return c}
let categories=[];
async function load(){
  const data=await api(admin?'admin/items':'items');
  items=data.items;
  categories=data.categories||[];
  render();
}

function categoryForm(){
  const panel=el('details'),form=el('form');
  panel.append(el('summary','+ Create category'),form);
  form.append(field('Category name','name'),el('button','Create category'));
  Object.assign(form.elements.name,{required:true,maxLength:80,placeholder:'Coffee cups or 3D filament'});
  form.onsubmit=e=>{
    e.preventDefault();
    run(async()=>{
      const {id}=await api('admin/categories','POST',{name:form.elements.name.value});
      editing=null;
      openCategory=id;
      await load();
      startItem(id);
      msg('Category created. Add your first item below.');
    });
  };
  return panel;
}

function startItem(id){
  if(editing){editing=null;render()}
  const form=app.querySelector('.item-editor form');
  form.elements.category_id.value=id;
  form.parentElement.open=true;
  form.elements.name.focus();
}

let openCategory=null;
const previewLimit=5;

function categoryCard(category,entries,open){
  const tile=el('article',undefined,'category-card');
  tile.onclick=e=>{if(!e.target.closest('a,button')&&!busy)open()};
  const title=button(category.name,open,'category-title');
  title.setAttribute('aria-label','Open category: '+category.name);
  tile.append(el('span','Category · '+entries.length+(entries.length===1?' item':' items'),'muted'),title);
  const list=el('ul',undefined,'quick-list');
  for(const {gift} of entries.slice(0,previewLimit)){
    const row=el('li'),url=safe(gift.product_url);
    const link=el(url?'a':'span',undefined,'quick-link');
    if(url){
      link.href=url;
      link.target='_blank';
      link.rel='noopener noreferrer';
    }
    const fallback=el('span','♡','quick-thumb');
    const src=picture(gift.image_url);
    if(src){
      const img=el('img',undefined,'quick-thumb');
      img.alt='';
      img.loading='lazy';
      img.referrerPolicy='no-referrer';
      img.onerror=()=>img.replaceWith(fallback);
      img.src=src;
      link.append(img);
    }else link.append(fallback);
    const name=el('span',gift.name,'quick-name');
    name.title=gift.name;
    const details=el('span',undefined,'quick-details');
    const price=gift.price==null?'Price not listed':new Intl.NumberFormat('en-US',{
      style:'currency',currency:'USD'
    }).format(gift.price/100)+' each';
    const quantity=admin?'Qty: '+gift.quantity:gift.remaining+' of '+gift.quantity+' left';
    details.append(name,el('span',price+' · '+quantity,'quick-meta'));
    link.append(details,el('span',url?'↗':''));
    row.append(link);
    if(!admin&&gift.purchased)row.className='quick-bought';
    list.append(row);
  }
  tile.append(list);
  if(!entries.length)tile.append(el('p','Open this category to add items.','muted'));
  const label=entries.length>previewLimit?'Show more ('+(entries.length-previewLimit)+')':'View category';
  tile.append(button(label,open,'secondary'));
  return tile;
}

function groupedCards(){
  const groups=new Map(),grid=el('div',undefined,'grid');
  function add(gift,card){
    const key=gift.category_id||'';
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push({gift,card});
  }
  function display(){
    const visible=categories.filter(c=>admin||groups.has(c.id));
    function draw(focus=false){
      grid.replaceChildren();
      const category=visible.find(c=>c.id===openCategory);
      if(!category){
        openCategory=null;
        for(const c of visible){
          const tile=categoryCard(c,groups.get(c.id)||[],()=>{
            openCategory=c.id;
            draw(true);
          });
          grid.append(tile);
        }
        for(const entry of groups.get('')||[])grid.append(entry.card);
        if(!grid.children.length)grid.append(el('p',admin?'Add your first item!':'No items to show.','muted'));
        return;
      }
      const entries=groups.get(category.id)||[];
      const header=el('div',undefined,'toolbar category-header');
      const back=button('← All items',()=>drawBack(),'secondary');
      function drawBack(){
        // Return focus to the card that opened this group.
        const id=openCategory;
        openCategory=null;
        draw();
        grid.children[visible.findIndex(c=>c.id===id)].querySelector('.category-title').focus();
      }
      header.append(back,el('h2',category.name+' ('+entries.length+')'));
      if(admin){
        header.append(button('+ Add item',()=>startItem(category.id)),
          button('Rename',()=>{
            const name=prompt('Category name',category.name);
            if(name!==null)run(async()=>{
              await api('admin/categories','PUT',{id:category.id,name});
              await load();
            });
          },'secondary'),
          button('Remove category',()=>{
            if(confirm('Remove this category? Its items will move to Uncategorized.'))run(async()=>{
              await api('admin/categories','DELETE',{id:category.id});
              await load();
            });
          },'danger'));
      }
      grid.append(header);
      for(const entry of entries)grid.append(entry.card);
      if(!entries.length)grid.append(el('p','Add your first item to this category.','muted'));
      if(focus)back.focus();
    }
    app.append(grid);
    draw();
  }
  return {add,display};
}

async function identity(action,body){
  const {apiKey}=await api('config');
  if(!apiKey)throw Error('Email sign-in has not been configured yet.');
  const response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:'+action+'?key='+encodeURIComponent(apiKey),{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  });
  const result=await response.json();
  if(!response.ok){
    if(body.requestType==='PASSWORD_RESET'&&result.error?.message==='EMAIL_NOT_FOUND')return;
    if(response.status===429||result.error?.message?.startsWith('TOO_MANY'))throw Error('Too many attempts. Please try later.');
    throw Error(action==='signInWithPassword'?'Check your email and password and try again.':action==='signUp'?'Could not create your list. Try signing in or resetting your password.':'Could not complete the request. Please try again later.');
  }
  return result;
}
function login(mode='signin',address=''){
  openCategory=null;
  msg('');
  const create=mode==='create',reset=mode==='reset';
  const panel=el('section'),form=el('form');
  panel.className='auth';
  app.className='welcome';
  const email=field('Email address','email','email',address);
  Object.assign(email.lastChild,{placeholder:'you@example.com',required:true,autocomplete:'email'});
  form.append(email);
  if(!reset){
    const pass=field(create?'Password (at least 8 characters)':'Password','password','password');
    Object.assign(pass.lastChild,{placeholder:create?'At least 8 characters':'Enter your password',required:true,autocomplete:create?'new-password':'current-password',minLength:create?8:1});
    form.append(pass);
  }
  form.append(el('button',reset?'Send reset link':create?'Create my list':'Sign in'));
  const change=next=>()=>login(next,form.elements.email.value);
  if(mode==='signin'){
    const forgot=button('Forgot password?',change('reset'),'text-link');
    form.lastChild.before(forgot);
    form.append(el('div','New to mywishlist?','divider'),button('Create a list',change('create'),'secondary'));
  }
  else form.append(button('Back to sign in',change('signin'),'secondary'));
  panel.append(el('h2',reset?'Reset your password':create?'Create a new list':'Welcome back'),el('p',reset?'Enter your email to get a reset link.':create?'Use your email to start a wishlist.':'Sign in to manage your wishlist.','muted'),notice,form);
  app.replaceChildren(document.querySelector("#intro").content.cloneNode(true),panel);
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{
      const email=form.elements.email.value.trim();
      if(reset){
        await identity('sendOobCode',{requestType:'PASSWORD_RESET',email});
        login('signin',email);
        return msg('If an account exists, check your email for a reset link.');
      }
      const {idToken}=await identity(create?'signUp':'signInWithPassword',{email,password:form.elements.password.value,returnSecureToken:true});
      const user=(await identity('lookup',{idToken})).users[0];
      if(!user.emailVerified){
        login('signin',email);
        await identity('sendOobCode',{requestType:'VERIFY_EMAIL',idToken});
        return msg('Check your inbox to verify your email, then sign in. Signing in again resends the link.');
      }
      key=idToken;
      try{await load()}catch(error){key='';throw error}
    });
  };
}
function select(options,value,change){const s=el('select');for(const [v,t] of options){const o=el('option',t);o.value=v;s.append(o)}s.value=value;s.onchange=()=>change(s.value);return s}
function attachPreview(f){
 const link=f.elements.product_url,image=f.elements.image_url,price=f.elements.price;
 const status=el('p','Paste a product link to find its thumbnail and USD price automatically.','muted');status.setAttribute('role','status');
 const thumb=el('img');thumb.hidden=true;thumb.alt='Product thumbnail preview';thumb.className='thumbnail-preview';thumb.referrerPolicy='no-referrer';
 let timer,version=0,pending=null,attempted='',autoImage='',autoPrice='',uploading=null;
 function draw(){const u=picture(image.value);image.type=u&&u.startsWith('data:')?'hidden':'url';thumb.hidden=!u;if(u)thumb.src=u;else thumb.removeAttribute('src')}
 thumb.onerror=()=>{thumb.hidden=true;status.textContent='Image could not be displayed. Paste or upload a product photo instead.'};
 image.addEventListener('input',()=>{autoImage='';draw()});
 price.addEventListener('input',()=>{autoPrice=''});
 async function readFile(file){
   if(!file||!/^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(file.type)||file.size>15000000)throw Error('Choose a PNG, JPEG, WebP, GIF, AVIF or BMP image under 15 MB.');
   const objectURL=URL.createObjectURL(file);
   try{
     const img=new Image();img.src=objectURL;await img.decode();if(!img.naturalWidth||!img.naturalHeight)throw Error('Image could not be decoded.');
     const canvas=document.createElement('canvas');let size=720;
     while(size>=240){
       const scale=Math.min(1,size/Math.max(img.naturalWidth,img.naturalHeight));canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
       const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
       for(const q of [.84,.68,.48]){const data=canvas.toDataURL('image/jpeg',q);if(data.length<=175000&&data.startsWith('data:image/jpeg;base64,/9j/'))return data}
       size=Math.floor(size*.75);
     }
     throw Error('Image could not be compressed. Try a smaller photo.');
   }finally{URL.revokeObjectURL(objectURL)}
 }
 function upload(file){
   clearTimeout(timer);const seq=++version;pending=null;autoImage='';status.textContent='Preparing your image…';
   const promise=(async()=>{try{const data=await readFile(file);if(seq!==version||!f.isConnected)return;image.value=data;draw();status.textContent='Image ready. It will be saved with this item.'}catch(e){if(seq===version)status.textContent=e.message}finally{if(uploading===promise)uploading=null}})();uploading=promise;return promise;
 }
 function lookup(force=false){
   clearTimeout(timer);
   const u=safe(link.value.trim());
   if(!u){if(force)status.textContent='Enter a valid HTTPS product link first.';return Promise.resolve()}
   if(!force&&image.value&&image.value!==autoImage&&price.value!=='')return Promise.resolve();
   if(pending&&pending.url===u)return pending.promise;if(!force&&attempted===u)return Promise.resolve();
   const seq=++version;attempted=u;status.textContent='Finding product thumbnail and price…';
   const promise=(async()=>{try{const x=await api('admin/preview','POST',{product_url:u});if(seq!==version||!f.isConnected||safe(link.value)!==u)return;if(x.image_url&&(!image.value||image.value===autoImage)){image.value=x.image_url;autoImage=x.image_url;draw()}if(Number.isInteger(x.price_cents)&&x.price_cents>=0&&x.price_cents<=100000000&&(!price.value||price.value===autoPrice)){price.value=(x.price_cents/100).toFixed(2);autoPrice=price.value}status.textContent=(x.image_url||Number.isInteger(x.price_cents))?x.message+' Check the price before saving.':'Automatic preview unavailable. Copy the product image or upload a photo below. ('+(x.reason||'no preview')+')'}catch(e){if(seq===version)status.textContent='Thumbnail lookup failed: '+e.message+'. Paste or upload an image instead.'}finally{if(pending?.seq===seq)pending=null}})();pending={url:u,seq,promise};return promise;
 }
 link.addEventListener('input',()=>{version++;pending=null;clearTimeout(timer);if(autoImage&&image.value===autoImage){image.value='';autoImage='';draw()}if(autoPrice&&price.value===autoPrice){price.value='';autoPrice=''}attempted='';timer=setTimeout(()=>lookup(),650)});
 link.addEventListener('change',()=>lookup());
 const controls=el('div',undefined,'toolbar'),file=el('input');file.type='file';file.accept='image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp';file.hidden=true;
 file.onchange=()=>{if(file.files[0])upload(file.files[0]);file.value=''};
 controls.append(button('Find thumbnail & price',()=>lookup(true),'secondary'),button('Upload photo',()=>file.click(),'secondary'),button('Clear image',()=>{version++;pending=null;autoImage='';attempted='';image.value='';draw();status.textContent='Image cleared.'},'secondary'));
 const drop=el('div','Paste (Ctrl+V) or drop a product image here.','image-drop');drop.tabIndex=0;drop.setAttribute('role','group');drop.setAttribute('aria-label','Paste or drop a product photo');
 function fromClipboard(e){const item=Array.from(e.clipboardData?.items||[]).find(x=>x.kind==='file'&&x.type.startsWith('image/'));if(item){e.preventDefault();upload(item.getAsFile())}}
 f.addEventListener('paste',fromClipboard);
 drop.ondragover=e=>{e.preventDefault();drop.classList.add('dragging')};drop.ondragleave=()=>drop.classList.remove('dragging');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('dragging');if(e.dataTransfer.files[0])upload(e.dataTransfer.files[0]);else status.textContent='For web images, right-click and choose Copy image, then paste here.'};
 image.parentElement.after(controls,file,status,drop,thumb);draw();
 return async()=>{clearTimeout(timer);if(uploading)await uploading;await lookup()};
}
function privacyField(g){
  const row=el('div',undefined,'privacy'),label=el('label'),box=el('input');
  box.type='checkbox';
  box.name='is_private';
  box.checked=Boolean(g.is_private);
  label.append(box,'Keep Private');
  const info=el('span','ⓘ','privacy-info');
  info.tabIndex=0;
  info.setAttribute('aria-describedby','privacy-tip');
  const tip=el('span','When checked this item will not be shown to friends and family','privacy-tip');
  tip.id='privacy-tip';
  tip.setAttribute('role','tooltip');
  row.append(label,info,tip);
  return row;
}
function addListTabs(){
  const mine=[...app.children].filter(node=>node!==notice);
  const nav=el('nav',undefined,'toolbar');
  nav.setAttribute('aria-label','Wish lists');
  const own=button('My wishlist',()=>{msg('');show(false)});
  const friends=button('Friends Wish Lists',()=>run(async()=>{
    const data=await api('admin/friends');
    show(true);
    display(data);
  }));
  nav.append(own,friends);
  function show(active){
    for(const tab of [own,friends]){
      const selected=active===(tab===friends);
      tab.className=selected?'':'secondary';
      tab.setAttribute('aria-pressed',String(selected));
    }
    app.replaceChildren(nav,notice,...(active?[]:mine));
  }
  function display({friends}){
    app.replaceChildren(nav,notice,el('h1','Friends Wish Lists'));
    const panel=el('details'),form=el('form');
    panel.append(el('summary','+ Add friend'),form);
    form.append(field("Friend’s wish list URL",'url'),field('Nickname (optional)','nickname'),el('button','Save wish list'));
    form.elements.url.inputMode='url';
    form.elements.url.placeholder=location.origin+'/#…';
    form.elements.nickname.maxLength=60;
    panel.ontoggle=()=>{if(panel.open)form.elements.url.focus()};
    form.onsubmit=e=>{
      e.preventDefault();
      run(async()=>{
        display(await api('admin/friends','POST',Object.fromEntries(new FormData(form))));
        msg('Wish list saved.');
      });
    };
    app.append(panel);
    if(!friends.length)app.append(el('p','Ask a friend to copy their share link, then add it here.','muted'));
    const grid=el('div',undefined,'grid');
    friends.forEach(({nickname,share},index)=>{
      const card=el('article',undefined,'gift');
      const name=nickname||'Wish list '+(index+1);
      const link=el('a','Open wish list ↗','button secondary');
      link.href='/#'+share;
      link.target='_blank';
      link.rel='noopener noreferrer';
      card.append(el('h3',name),link,button('Remove',()=>{
        if(confirm('Remove '+name+' from your saved lists?'))run(async()=>{
          display(await api('admin/friends','DELETE',{share}));
          msg('Wish list removed.');
        });
      },'danger'));
      grid.append(card);
    });
    app.append(grid);
  }
  show(false);
}
function render(){
  app.className='dashboard';
  app.replaceChildren(notice,el('h1',admin?'My wishlist':'Shared wishlist'));
  const groups=groupedCards();if(admin){const toolbar=el('div',undefined,'toolbar');toolbar.append(button('Copy share link',()=>run(async()=>{const x=await api('admin/share');const u=location.origin+'/#'+x.key;try{await navigator.clipboard.writeText(u);msg('Share link copied.')}catch{prompt('Copy your share link:',u)}})),button('Sign out',()=>{key='';items=[];editing=null;login()},'secondary'));app.append(toolbar);const s=el('details'),f=el('form'),g=items.find(x=>x.id===editing)||{};s.className='item-editor';
  s.open=Boolean(editing||(!items.length&&!categories.length));
  app.append(categoryForm());
  const label=el('label','Category');
  const picker=select([['','Uncategorized'],...categories.map(c=>[c.id,c.name])],g.category_id||'',()=>{});
  picker.name='category_id';
  label.append(picker);
  f.append(label);
s.append(el('summary',editing?'Edit item':'+ Add item'));f.append(field('Item name','name','text',g.name),field('Product link (HTTPS)','product_url','url',g.product_url),field('Price in dollars (optional)','price','number',g.price==null?'':(g.price/100).toFixed(2)),quantityField('Quantity wanted',g.quantity??1),field('Thumbnail image URL (optional)','image_url','url',g.image_url));const finishPreview=attachPreview(f);f.elements.name.required=true;f.elements.product_url.required=true;f.elements.price.min='0';f.elements.price.step='.01';const pl=el('label','Priority'),p=select([['Normal','Normal'],['Really want this','Really want this'],['Nice to have','Nice to have']],g.priority||'Normal',()=>{});p.name='priority';pl.append(p);f.append(pl,field('Notes, size or color (optional)','notes','text',g.notes),privacyField(g));f.append(el('button',editing?'Save changes':'Add item'));const another=el('button','Save and add another','secondary');
if(!editing)f.append(another);
if(editing)f.append(button('Cancel',()=>{editing=null;render()},'secondary'));f.onsubmit=e=>{e.preventDefault();run(async()=>{await finishPreview();const d=Object.fromEntries(new FormData(f));d.quantity=Number(d.quantity);d.price=d.price===''?null:Math.round(Number(d.price)*100);d.is_private=f.elements.is_private.checked;d.id=editing;await api('admin/items',editing?'PUT':'POST',d);editing=null;await load();if(e.submitter===another)startItem(d.category_id);msg('Item saved!')})};s.append(f);app.append(s,el('h2','Saved items ('+items.length+')'));for(const g of items){const c=card(g),t=el('div',undefined,'toolbar');t.append(button('Edit',()=>{editing=g.id;render();window.scrollTo(0,0)},'secondary'),button('Delete',()=>{if(confirm('Delete this item and any purchase record?'))run(async()=>{await api('admin/items','DELETE',{id:g.id});editing=null;await load();msg('Item deleted.')})},'danger'));c.append(t);groups.add(g,c)}}else{const n=items.filter(g=>g.purchased).length;app.append(el('p',items.length+(items.length===1?' item · ':' items · ')+n+' fully purchased · '+(items.length-n)+' available'));const t=el('div',undefined,'toolbar');const fs=select([['all','All items'],['available','Available'],['purchased','Purchased']],filter,v=>{filter=v;render()});fs.setAttribute('aria-label','Filter items');const ss=select([['new','Newest'],['low','Price: low to high'],['high','Price: high to low'],['priority','Priority']],sort,v=>{sort=v;render()});ss.setAttribute('aria-label','Sort items');t.append(fs,ss,button('Refresh',()=>run(load),'secondary'));app.append(t);let shown=items.filter(g=>filter==='all'||(filter==='purchased'?g.purchased:!g.purchased));if(sort==='low'||sort==='high')shown.sort((a,b)=>a.price==null?(b.price==null?0:1):b.price==null?-1:sort==='low'?a.price-b.price:b.price-a.price);if(sort==='priority'){const rank={'Really want this':0,Normal:1,'Nice to have':2};shown.sort((a,b)=>rank[a.priority]-rank[b.priority])}for(const g of shown){const c=card(g);purchaseControls(c,g);groups.add(g,c)}}groups.display();if(admin)addListTabs()}
if(admin)login();else if(!key){app.replaceChildren(el('section','Please open the complete family link shared by the wishlist owner.'))}else{app.replaceChildren(notice);run(load);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!busy)run(load)})}
