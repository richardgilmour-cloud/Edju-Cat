const config=window.EDJU_PAYMENTS;
const $=id=>document.getElementById(id);
let checkoutAvailable=false;
let products=[],user=null,accessToken=null,preview=null,checkedCode='',pendingPurchase=null,receiptProof=null;
const reviewParams=new URLSearchParams(location.hash.slice(1));
const suppliedReview=reviewParams.get('review');
if(suppliedReview&&/^[a-f0-9]{64}$/.test(suppliedReview)){sessionStorage.setItem('edjucat-checkout-review',suppliedReview);history.replaceState(null,'',location.pathname);}
const reviewToken=sessionStorage.getItem('edjucat-checkout-review')||'';
const money=amount=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(amount/100);
const message=(id,text,error=false)=>{const node=$(id);node.textContent=text;node.classList.toggle('error',error);};
const element=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
async function api(action,data={}){
 const response=await fetch(config.endpoint,{method:'POST',headers:{'content-type':'application/json',apikey:config.publishableKey,...(reviewToken?{'x-edju-review':reviewToken}:{}),...(accessToken?{authorization:'Bearer '+accessToken}:{})},body:JSON.stringify({action,...data})});
 const result=await response.json();if(!response.ok)throw Error(result.error||'Please try again.');return result;
}
async function busy(button,action){const text=button.textContent;button.disabled=true;button.textContent='Please wait…';try{await action();}finally{button.disabled=false;button.textContent=text;}}
const descriptions={module:'One complete title to keep on your parent account.',bundle:'The recipient chooses three titles to keep. The same price as three individual titles.',month:'All current titles and new releases for one calendar month from claiming.',year:'All current titles and new releases for twelve calendar months from claiming.'};
function renderProducts(){
 const modules=products.filter(p=>p.kind==='module');
 const cards=[{kind:'module',name:'Choose one title',amount:599,image:'/ocean-compass-thumbnail-v2.jpg',label:'Yours to keep'},
  {kind:'bundle',name:'Choose three titles',amount:products.find(p=>p.id==='three-titles')?.amount,image:'/jurassic-rescue-thumbnail.png',label:'A gift of discovery',product:'three-titles'},
  {kind:'prepaid',name:'Prepaid month',amount:products.find(p=>p.id==='prepaid-month')?.amount,image:'/walkthrough-home.jpg',label:'One month. One payment.',product:'prepaid-month',description:'month'},
  {kind:'prepaid',name:'Prepaid year',amount:products.find(p=>p.id==='prepaid-year')?.amount,image:'/walkthrough-home.jpg',label:'A whole year of learning',product:'prepaid-year',description:'year'}];
 for(const card of cards){
  const article=element('article',undefined,'product');article.dataset.kind=card.kind;
  const image=element('img',undefined,'product-art');image.src=card.image;image.alt='';article.append(image);
  const body=element('div',undefined,'product-body');body.append(element('span',card.label,'eyebrow'),element('h3',card.name));
  const price=element('strong',money(card.amount),'price');body.append(price,element('p',descriptions[card.description||card.kind]));
  let select;
  if(card.kind==='module'){
   const label=element('label','Choose your title');label.htmlFor='purchase-title';body.append(label);
   select=element('select');select.id='purchase-title';select.setAttribute('aria-label','Choose your title');
   for(const p of modules){const option=element('option',p.name);option.value=p.id;select.append(option);}body.append(select);
   const update=()=>price.textContent=money(modules.find(p=>p.id===select.value).amount);select.addEventListener('change',update);update();
  }else body.append(element('div',undefined,'product-spacer'));
  const button=element('button',checkoutAvailable?'Continue to checkout':reviewToken?'Review checkout':'Not open yet');button.type='button';button.disabled=!checkoutAvailable&&!reviewToken;
  button.addEventListener('click',()=>busy(button,async()=>{
   message('shop-status','Opening secure checkout…');
   try{
    const product=select?.value||card.product;
    if(!pendingPurchase||pendingPurchase.product!==product)pendingPurchase={product,requestId:crypto.randomUUID()};
    const result=await api('create',pendingPurchase);
    sessionStorage.setItem('edjucat-web-receipt',JSON.stringify({orderId:result.orderId,receipt:result.receipt}));
    window.location.assign(result.checkoutUrl);
   }catch(error){message('shop-status',error.message,true);}
  }));body.append(button);article.append(body);$('products').append(article);
 }
 message('shop-status',checkoutAvailable?'':reviewToken?'Review checkout uses real payments. Keep the checkout email as hello@edjucat.com.':'Purchasing will open after our final payment and access checks.');
}
async function loadReceipt(){
 const hash=new URLSearchParams(location.hash.slice(1));let proof;
 if(hash.get('order')&&hash.get('receipt')){
  proof={orderId:hash.get('order'),receipt:hash.get('receipt')};sessionStorage.setItem('edjucat-web-receipt',JSON.stringify(proof));
  history.replaceState(null,'',location.pathname+'#receipt');
 }else if(location.hash==='#receipt'){
  try{proof=JSON.parse(sessionStorage.getItem('edjucat-web-receipt'));}catch{}
 }
 if(location.hash==='#cancelled')message('shop-status','Checkout cancelled. No access has been granted.');
 if(!proof)return;
 receiptProof=proof;
 $('receipt').hidden=false;$('receipt').scrollIntoView({behavior:'smooth',block:'start'});
 for(let attempt=0;attempt<8;attempt++){
  try{
   const result=await api('status',proof);
   if(result.status==='paid'&&result.code&&!result.needsReview){
    $('receipt-heading').textContent='Your purchase is ready.';
    message('receipt-status',result.product.name+(result.claimed?' · Already claimed.':' · Keep the code below or give it to someone else.'));
    $('receipt-code').value=result.code;$('claim-code').value=result.code;$('receipt-code-area').hidden=false;
    showEmailStatus(result.emailStatus);return;
   }
   if(result.status!=='pending'){
    $('receipt-heading').textContent='This purchase needs attention.';
    message('receipt-status',result.needsReview?'A refund is being reviewed. This code cannot be claimed.':'This payment was refunded or disputed. The code is unavailable.',true);return;
   }
   message('receipt-status','Waiting for Stripe to confirm payment. Access will be issued only after payment succeeds.');
  }catch(error){message('receipt-status',error.message,true);return;}
  await new Promise(resolve=>setTimeout(resolve,1800));
 }
 message('receipt-status','Payment is still pending. Reload this page to check again.');
}
function showEmailStatus(status){
 const labels={accepted:'Your purchase email has been accepted for sending. Check your checkout inbox and spam folder. Resends are limited to one every ten minutes.',
  not_configured:'Purchase email setup is still in progress. Keep the code shown above.',
  test_recipient_blocked:'This sandbox only emails hello@edjucat.com and the provider’s test inboxes. Keep the code shown above.',
  unavailable:'Email is unavailable for this purchase. Keep the code shown above.',
  pending:'Your purchase email is being processed. Keep the code shown above.',
  failed:'Your payment is confirmed, but email could not be sent yet. Keep this code and try resending shortly.',
  manual_review:'Email delivery needs a support check. Keep your code and contact hello@edjucat.com with the order reference.'};
 message('email-status',labels[status]||'Keep your code safe. Purchase emails go to the checkout email.');
}
$('resend-email').addEventListener('click',event=>busy(event.currentTarget,async()=>{
 if(!receiptProof)return;
 try{const result=await api('resend',receiptProof);showEmailStatus(result.emailStatus);}catch(error){message('email-status',error.message,true);}
}));
$('recovery-form').addEventListener('submit',event=>{event.preventDefault();busy(event.submitter,async()=>{
 try{const result=await api('recover',{email:$('recovery-email').value.trim()});message('recovery-status',result.message);}
 catch(error){message('recovery-status',error.message,true);}
});});
$('copy-code').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('receipt-code').value);message('receipt-status','Code copied. Keep it safe until claimed.');}catch{message('receipt-status','Select the code and copy it to keep it safe.');}});
$('claim-receipt').addEventListener('click',()=>{$('claim-code').value=$('receipt-code').value;});
$('sign-in-form').addEventListener('submit',event=>{event.preventDefault();busy(event.submitter,async()=>{
 message('sign-in-status','Signing in…');
 try{
  const response=await fetch(config.supabaseUrl+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:config.publishableKey,'content-type':'application/json'},body:JSON.stringify({email:$('email').value.trim(),password:$('password').value})});
  const result=await response.json();$('password').value='';
  if(!response.ok)throw Error('Check your parent-account email and password.');
  if(!result.user?.email_confirmed_at)throw Error('Verify your Edju Cat account email before claiming.');
  accessToken=result.access_token;user=result.user;
  $('account-email').textContent=user.email;$('sign-in-form').hidden=true;$('signed-in').hidden=false;message('sign-in-status','');
  setTimeout(signOut,Math.max(1000,(result.expires_in||3600)*1000-30000));
 }catch(error){message('sign-in-status',error.message,true);}
});});
function signOut(){user=null;accessToken=null;preview=null;checkedCode='';$('claim-preview').hidden=true;$('claim-success').hidden=true;$('signed-in').hidden=true;$('sign-in-form').hidden=false;message('claim-status','');}
$('sign-out').addEventListener('click',signOut);
$('claim-code').addEventListener('input',()=>{preview=null;checkedCode='';$('claim-preview').hidden=true;$('claim-success').hidden=true;message('claim-status','');});
$('code-form').addEventListener('submit',event=>{event.preventDefault();busy(event.submitter,async()=>{
 $('claim-preview').hidden=true;$('claim-success').hidden=true;message('claim-status','Checking your code…');
 try{
  const code=$('claim-code').value.trim();preview=await api('preview',{code});checkedCode=code;
  if(preview.alreadyClaimed){showSuccess(preview);message('claim-status','This purchase is already on your account.');return;}
  const p=preview.product;$('claim-product').textContent=p.name;
  $('claim-description').textContent=p.kind==='prepaid'?`${p.months===1?'One month':'Twelve months'} of all-access starts when you confirm. No automatic renewal.`:p.kind==='bundle'?'Choose three titles to add to your parent account.':'Add this title to your parent account.';
  $('title-choices').hidden=p.kind!=='bundle';$('title-choice-list').replaceChildren();
  if(p.kind==='bundle')for(const item of products.filter(x=>x.kind==='module')){
   const label=element('label'),checkbox=element('input');checkbox.type='checkbox';checkbox.value=item.moduleId;checkbox.name='module';
   checkbox.disabled=preview.ownedModules.includes(item.moduleId);label.append(checkbox,element('span',item.name+(checkbox.disabled?' · Already owned':'')));$('title-choice-list').append(label);
  }
  $('confirm-claim').checked=false;$('confirm-text').textContent=`Add this purchase to ${preview.accountEmail}. This code can be claimed once.`;
  $('claim-preview').hidden=false;message('claim-status','Check the account above before confirming.');
 }catch(error){preview=null;message('claim-status',error.message,true);}
});});
function showSuccess(result){$('claim-preview').hidden=true;$('claim-success').hidden=false;$('success-description').textContent=result.expiresAt?'All-access is available until '+new Intl.DateTimeFormat('en-GB',{dateStyle:'long'}).format(new Date(result.expiresAt))+'.':'Your purchased titles have been added to this parent account.';}
$('confirm-button').addEventListener('click',event=>busy(event.currentTarget,async()=>{
 if(!preview||!checkedCode||!$('confirm-claim').checked){message('claim-status','Confirm the account before claiming.',true);return;}
 const modules=[...$('title-choice-list').querySelectorAll('input:checked')].map(input=>input.value);
 if(preview.product.kind==='bundle'&&modules.length!==3){message('claim-status','Choose three different titles.',true);return;}
 try{const result=await api('redeem',{code:checkedCode,modules,confirm:true});showSuccess(result);message('claim-status','Access added successfully.');}catch(error){message('claim-status',error.message,true);}
}));
try{
 if(!config?.endpoint||!config?.publishableKey)throw Error('Checkout is not configured.');
 const catalogue=await api('catalog');if(catalogue.environment!=='live')throw Error('Checkout is unavailable.');checkoutAvailable=catalogue.checkoutAvailable===true;products=catalogue.products;renderProducts();document.querySelector('.test-bar').textContent=checkoutAvailable?'One-off payments · Claim on your parent account':reviewToken?'Controlled checkout review · Real payment required':'Website purchases are not open yet · Preview our access options';await loadReceipt();
}catch(error){message('shop-status',error.message,true);}
