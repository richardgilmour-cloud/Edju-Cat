import {normalizeClaimCode,giftLink,receiptProof,entryRoute} from './claim-links.mjs?v=2';
const config=window.EDJU_PAYMENTS,$=id=>document.getElementById(id);
const money=value=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(value/100);
const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
const notice=(id,text,error=false)=>{$(id).textContent=text;$(id).classList.toggle('error',error);};
const getStored=key=>{try{return sessionStorage.getItem(key);}catch{return null;}};
const store=(key,value)=>{try{value===null?sessionStorage.removeItem(key):sessionStorage.setItem(key,value);}catch{}};
const params=new URLSearchParams(location.hash.slice(1));
if(/^[a-f0-9]{64}$/.test(params.get('review')||'')){store('edjucat-checkout-review',params.get('review'));history.replaceState(null,'',location.pathname+location.search);}
const reviewToken=getStored('edjucat-checkout-review')||'';
let products=null,catalogue=null,purchase=null,proof=null,claimCode=null,user=null,token=null,preview=null,expiryTimer=null,pendingPurchase=null,selectedProduct=null;
const art={'title-ancient-egypt':'/ancient-egypt-thumbnail-v2.jpg','title-ocean-compass':'/ocean-compass-thumbnail-v2.jpg','title-jurassic-rescue':'/jurassic-rescue-thumbnail.png','title-congo-quest':'/content-cards/congo-quest.webp'};
async function api(action,data={}){
 const response=await fetch(config.endpoint,{method:'POST',headers:{'content-type':'application/json',apikey:config.publishableKey,...(reviewToken?{'x-edju-review':reviewToken}:{}),...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify({action,...data})});
 const result=await response.json();if(!response.ok)throw Error(result.error||'Please try again.');return result;
}
function show(view,hash){
 for(const section of document.querySelectorAll('.view'))section.hidden=section.id!==view+'-view';
 document.body.dataset.view=view;
 if(hash!==undefined)history.replaceState(null,'',location.pathname+location.search+hash);
 window.scrollTo({top:0,behavior:'instant'});
}
async function busy(button,work,statusId){
 if(button.disabled)return;const label=button.textContent;button.disabled=true;button.textContent='Please wait…';
 try{await work();}catch(error){notice(statusId,error.message,true);}finally{button.textContent=label;button.disabled=false;if(button.id==='confirm-button')updateConfirm();if(button.id==='checkout-button')updateCheckout();}
}
async function loadCatalogue(){if(!catalogue){catalogue=await api('catalog');if(catalogue.environment!=='live')throw Error('Checkout is unavailable.');products=catalogue.products;}return catalogue;}
async function beginCheckout(id){
 if(!products?.some(p=>p.id===id))throw Error('Please choose an available purchase.');
 if($('purchase-country').value!=='GB')throw Error('Website purchases are currently available to UK residents only.');
 if(!$('purchase-policy-accepted').checked||!$('purchase-early-supply').checked)throw Error('Read the policy and confirm your immediate-access request.');
 if(!pendingPurchase||pendingPurchase.product!==id)pendingPurchase={product:id,requestId:crypto.randomUUID()};
 const result=await api('create',{...pendingPurchase,purchaseCountry:'GB',policyVersion:catalogue.purchasePolicy.version,policyAccepted:true,requestEarlySupply:true});
 store('edjucat-web-receipt',JSON.stringify({orderId:result.orderId,receipt:result.receipt}));
 location.assign(result.checkoutUrl);
}
async function showCheckout(id){
 show('checkout');selectedProduct=null;$('checkout-button').disabled=true;$('checkout-product').hidden=true;
 notice('checkout-status','Checking purchase availability…');
 const c=await loadCatalogue(),product=products.find(p=>p.id===id);
 if(!product){notice('checkout-status','This purchase is not available. Please choose a title or pass from our website.',true);return;}
 selectedProduct=product;$('checkout-name').textContent=product.name;
 $('purchase-policy-accepted').checked=false;$('purchase-early-supply').checked=false;
 $('purchase-consent-text').textContent=product.kind==='prepaid'?c.purchasePolicy.passConsent:c.purchasePolicy.digitalConsent;
 $('checkout-price').textContent=money(product.amount)+' · One-time payment';
 $('checkout-art').src=art[product.id]||'/walkthrough-home.jpg';$('checkout-product').hidden=false;
 $('checkout-description').textContent=product.kind==='module'?'Keep this title for one learner profile. No subscription. Choose a title your account doesn’t already own.':product.kind==='bundle'?'Choose three available titles you don’t already own, for one learner profile. No subscription.':`${product.months===12?'Twelve months':'One month'} of all-access for up to three child profiles from claiming. No auto-renewal. For accounts without active all-access.`;
 updateCheckout();
 notice('checkout-status',c.checkoutAvailable?'Secure payment with Stripe. Charged in GBP.':reviewToken?'Private review · Real payment · Checkout email: hello@edjucat.com':'Website checkout is not open yet. You can purchase inside the app for now.');
}
function updateCheckout(){
 const uk=$('purchase-country').value==='GB';
 $('checkout-button').disabled=!selectedProduct||(!catalogue?.checkoutAvailable&&!reviewToken)||!uk||!$('purchase-policy-accepted').checked||!$('purchase-early-supply').checked;
 notice('country-status',$('purchase-country').value==='OTHER'?'Website purchases are only available to UK residents. Check availability in your app store.':'UK-only · Charged in GBP · No VAT charged.',$('purchase-country').value==='OTHER');
}
$('purchase-country').addEventListener('change',updateCheckout);
for(const id of ['purchase-policy-accepted','purchase-early-supply'])$(id).addEventListener('change',updateCheckout);
$('checkout-button').addEventListener('click',event=>busy(event.currentTarget,()=>beginCheckout(selectedProduct?.id),'checkout-status'));
function fillPurchase(){
 $('receipt-icon').textContent='✓';
 $('receipt-name').textContent=purchase.product.name;$('receipt-price').textContent=money(purchase.product.amount)+' · One-off purchase';
 $('receipt-art').src=art[purchase.product.id]||'/walkthrough-home.jpg';$('receipt-product').hidden=false;
 $('receipt-actions').hidden=!!purchase.claimed;$('receipt-claimed').hidden=!purchase.claimed;
 $('receipt-eyebrow').textContent='Payment complete';$('receipt-heading').textContent=purchase.claimed?'Purchase claimed.':'Your purchase is ready.';
 $('receipt-reference').textContent=proof?.orderId?'Order reference: '+proof.orderId:'';
 notice('receipt-status','');
}
async function loadReceipt(intent){
 $('receipt-icon').textContent='…';
 show('receipt','#receipt');$('receipt-heading').textContent='Checking your purchase…';$('receipt-actions').hidden=true;$('receipt-product').hidden=true;$('receipt-claimed').hidden=true;$('receipt-eyebrow').textContent='Your purchase';notice('receipt-status','Checking your payment…');
 for(let i=0;i<8;i++){
  const result=await api('status',proof);
  if(['rejected','released'].includes(result.billingStatus)){
   $('receipt-icon').textContent='×';$('receipt-eyebrow').textContent='Payment not completed';$('receipt-heading').textContent='Your purchase wasn’t completed.';
   notice('receipt-status',result.billingStatus==='rejected'?'Website purchases require a UK billing address. The card authorisation has been released. A pending entry may remain until your bank updates it.':'The payment was not completed and the authorisation has been released. No purchase code was issued.',true);return;
  }
  if(result.needsReview){$('receipt-icon').textContent='!';$('receipt-heading').textContent='We’re checking your payment.';notice('receipt-status','Please contact hello@edjucat.com with your order reference. Do not pay again while we check this purchase.',true);return;}
  if(result.status==='paid'&&result.code&&!result.needsReview){purchase=result;fillPurchase();if(intent==='use')startClaim(result.code);if(intent==='gift')showGift();return;}
  if(result.status!=='pending'){$('receipt-heading').textContent='Let’s check your purchase.';notice('receipt-status','This purchase is unavailable. Please contact hello@edjucat.com with your order reference.',true);return;}
  notice('receipt-status','Your payment is still being confirmed. This page will update shortly.');
  await new Promise(resolve=>setTimeout(resolve,1800));
 }
 notice('receipt-status','Payment confirmation is taking longer than usual. Please refresh this page in a moment.');
}
function showReceipt(){if(purchase){fillPurchase();show('receipt','#receipt');}else show('recover','#recover');}
function showGift(){
 if(!purchase?.code||purchase.claimed){showReceipt();return;}
 $('gift-product').textContent=purchase.product.name;$('gift-code').textContent=purchase.code;$('gift-link').value=giftLink(purchase.code);
 notice('gift-status','');show('gift','#receipt/gift');
}
function startClaim(code){
 claimCode=normalizeClaimCode(code);preview=null;
 $('claim-early-supply').checked=false;
 if(claimCode)store('edjucat-claim-code',claimCode);
 $('claim-back').hidden=!proof;notice('claim-status','');$('claim-success').hidden=true;$('claim-preview').hidden=true;
 $('claim-heading').hidden=false;$('claim-heading').textContent='Add your purchase.';
 $('code-form').hidden=!!claimCode;$('sign-in-form').hidden=!claimCode||!!user;
 show('claim',proof&&purchase?.code===claimCode?'#receipt/use':'#redeem');
 if(claimCode&&user)checkClaim().catch(error=>{$('sign-in-form').hidden=false;notice('claim-status',error.message,true);});
}
async function checkClaim(){
 preview=await api('preview',{code:claimCode});
 $('sign-in-form').hidden=true;$('code-form').hidden=true;
 if(preview.alreadyClaimed){claimSuccess(preview);return;}
 const p=preview.product;$('account-email').textContent=preview.accountEmail;$('claim-product').textContent=p.name;
 $('claim-consent-text').textContent=preview.consentText;$('claim-early-supply').checked=false;
 $('claim-description').textContent=p.kind==='prepaid'?`${p.months===1?'One month':'Twelve months'} of all-access starts when you confirm. No automatic renewal.`:p.kind==='bundle'?'Choose the three titles you want to keep.':'This title will be added to your Edju Cat library.';
 $('title-choices').hidden=p.kind!=='bundle';$('title-choice-list').replaceChildren();
 if(p.kind==='bundle'){
  await loadCatalogue();
  for(const item of products.filter(x=>x.kind==='module')){
   const label=node('label'),input=node('input');input.type='checkbox';input.name='module';input.value=item.moduleId;input.disabled=preview.ownedModules.includes(item.moduleId);
   input.addEventListener('change',updateConfirm);label.append(input,node('span',item.name+(input.disabled?' · Already owned':'')));$('title-choice-list').append(label);
  }
 }
 $('claim-preview').hidden=false;notice('claim-status','');
 const owned=p.kind==='module'&&preview.ownedModules.includes(p.module_id);
 $('confirm-button').hidden=owned;
 if(owned)notice('claim-status','This account already owns this title. Your purchase is still unused—you can use a different account or give it as a gift.',true);
 updateConfirm();
}
function selectedModules(){return[...$('title-choice-list').querySelectorAll('input:checked')].map(x=>x.value);}
function updateConfirm(){const count=selectedModules().length;const bundle=preview?.product.kind==='bundle';$('confirm-button').disabled=!preview||!$('claim-early-supply').checked||(bundle&&count!==3);if(bundle)notice('selection-status',count+' of 3 selected');}
$('claim-early-supply').addEventListener('change',updateConfirm);
function claimSuccess(result){
 $('claim-heading').hidden=true;$('claim-preview').hidden=true;$('sign-in-form').hidden=true;$('code-form').hidden=true;$('claim-success').hidden=false;
 $('success-email').textContent=user.email;$('success-description').textContent=result.expiresAt?'All-access is available until '+new Intl.DateTimeFormat('en-GB',{dateStyle:'long'}).format(new Date(result.expiresAt))+'.':'Your purchased titles are ready to play.';
 store('edjucat-claim-code',null);if(purchase?.code===claimCode)purchase.claimed=true;notice('claim-status','');
}
function signOut(){user=null;token=null;preview=null;clearTimeout(expiryTimer);startClaim(claimCode);}
$('use-purchase').addEventListener('click',()=>startClaim(purchase.code));$('gift-purchase').addEventListener('click',showGift);
for(const back of document.querySelectorAll('[data-receipt-back]'))back.addEventListener('click',showReceipt);$('claim-back').addEventListener('click',showReceipt);
$('switch-account').addEventListener('click',signOut);
$('code-form').addEventListener('submit',event=>{event.preventDefault();const code=normalizeClaimCode($('claim-code').value);if(!code){notice('claim-status','Paste the full purchase code from your email or gift.',true);return;}startClaim(code);});
$('sign-in-form').addEventListener('submit',event=>{event.preventDefault();busy(event.submitter,async()=>{
 const response=await fetch(config.supabaseUrl+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:config.publishableKey,'content-type':'application/json'},body:JSON.stringify({email:$('email').value.trim(),password:$('password').value})});
 const result=await response.json();$('password').value='';
 if(!response.ok)throw Error('Use the parent email and password you set up in the Edju Cat app. If needed, create an account or reset your password in the app first.');if(!result.user?.email_confirmed_at)throw Error('Verify your parent-account email before claiming.');
 token=result.access_token;user=result.user;clearTimeout(expiryTimer);expiryTimer=setTimeout(()=>{signOut();notice('claim-status','Please sign in again to continue.');},Math.max(1000,(result.expires_in||3600)*1000-30000));
 await checkClaim();
},'claim-status');});
$('confirm-button').addEventListener('click',event=>busy(event.currentTarget,async()=>{
 if(!preview||!claimCode||!user)throw Error('Please sign in and check your purchase first.');
 if(preview.product.kind==='bundle'&&selectedModules().length!==3)throw Error('Choose three titles.');
 if(!$('claim-early-supply').checked)throw Error('Confirm the immediate-access request before claiming.');
 const result=await api('redeem',{code:claimCode,modules:selectedModules(),confirm:true,policyVersion:preview.policyVersion,requestEarlySupply:true});claimSuccess(result);
},'claim-status'));
async function copyGift(value,success){try{await navigator.clipboard.writeText(value);notice('gift-status',success);}catch{$('gift-link-fallback').hidden=false;notice('gift-status','Select and copy the gift link below.');}}
$('copy-gift-link').addEventListener('click',()=>copyGift(giftLink(purchase.code),'Gift link copied. It’s ready to share.'));
$('copy-gift-code').addEventListener('click',()=>copyGift(purchase.code,'Code copied.'));
$('recovery-form').addEventListener('submit',event=>{event.preventDefault();busy(event.submitter,async()=>{await api('recover',{email:$('recovery-email').value.trim()});notice('recovery-status','If there’s an unclaimed purchase for this email, its details will be sent to that inbox.');},'recovery-status');});
async function showShop(cancelled){
 show('shop');const c=await loadCatalogue();$('products').replaceChildren();
 const cards=[{name:'One title',kind:'module',image:'/ocean-compass-thumbnail-v2.jpg',description:'Choose a title to keep.'},{name:'Three titles',id:'three-titles',image:'/jurassic-rescue-thumbnail.png',description:'The recipient chooses three titles to keep.'},{name:'Prepaid month',id:'prepaid-month',image:'/walkthrough-home.jpg',description:'One month of all-access from claiming.'},{name:'Prepaid year',id:'prepaid-year',image:'/walkthrough-home.jpg',description:'Twelve months of all-access from claiming.'}];
 for(const card of cards){
  const article=node('article',undefined,'product'),image=node('img');image.src=card.image;image.alt='';article.append(image);
  const body=node('div',undefined,'product-body'),product=card.id?products.find(p=>p.id===card.id):products.find(p=>p.kind==='module');
  body.append(node('h2',card.name),node('strong',money(product.amount),'price'),node('p',card.description));let select;
  if(card.kind==='module'){select=node('select');select.setAttribute('aria-label','Choose your title');for(const p of products.filter(p=>p.kind==='module')){const option=node('option',p.name);option.value=p.id;select.append(option);}body.append(select);}else body.append(node('div',undefined,'product-spacer'));
  const button=node('button',c.checkoutAvailable?'Continue to checkout':reviewToken?'Review checkout':'Not open yet');button.disabled=!c.checkoutAvailable&&!reviewToken;
  button.addEventListener('click',()=>{location.hash='buy='+encodeURIComponent(select?.value||card.id);});
  body.append(button);article.append(body);$('products').append(article);
 }
 notice('shop-status',cancelled?'Checkout cancelled.':c.checkoutAvailable?'':reviewToken?'Private review · Real payments · Checkout email: hello@edjucat.com':'Website purchases are not open yet.');
}
async function route(){
 const entry=entryRoute(location.hash,getStored('edjucat-web-receipt'));
 if(entry.proof){proof=entry.proof;store('edjucat-web-receipt',JSON.stringify(proof));await loadReceipt(entry.intent);}
 else if(entry.view==='claim'){
  if('code' in entry){store('edjucat-claim-code',null);startClaim(entry.code);if(!entry.code)notice('claim-status','This gift link is incomplete. Paste the purchase code instead.',true);}
  else startClaim(normalizeClaimCode(getStored('edjucat-claim-code')));
 }
 else if(entry.view==='recover')show('recover','#recover');
 else if(entry.view==='checkout')await showCheckout(entry.product);
 else await showShop(entry.cancelled);
}
window.addEventListener('hashchange',()=>route().catch(error=>{show('recover','#recover');notice('recovery-status',error.message,true);}));
try{if(!config?.endpoint||!config?.publishableKey)throw Error('Purchasing is unavailable. Please try again later.');await route();}
catch(error){show('recover','#recover');notice('recovery-status',error.message,true);}
