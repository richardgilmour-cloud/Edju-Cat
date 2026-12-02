const codePattern=/^EC[A-F0-9]{32}$/;
const uuidPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const webProducts=new Set(['title-ancient-egypt','title-ocean-compass','title-jurassic-rescue','title-congo-quest','three-titles','prepaid-month','prepaid-year']);
export function normalizeClaimCode(value){
 const raw=typeof value==='string'?value.toUpperCase().replace(/[\s-]/g,''):'';
 return codePattern.test(raw)?'EC-'+raw.slice(2).match(/.{8}/g).join('-'):null;
}
export function giftLink(code){
 const valid=normalizeClaimCode(code);
 if(!valid)throw Error('A valid purchase code is required');
 return 'https://edjucat.com/access/#claim='+encodeURIComponent(valid);
}
export function receiptProof(value){
 try{const p=typeof value==='string'?JSON.parse(value):value;return p&&uuidPattern.test(p.orderId)&&/^[a-f0-9]{64}$/.test(p.receipt)?{orderId:p.orderId,receipt:p.receipt}:null;}catch{return null;}
}
export function entryRoute(hash,storedProof){
 const params=new URLSearchParams(hash.replace(/^#/,''));
 const direct=receiptProof({orderId:params.get('order'),receipt:params.get('receipt')});
 if(direct)return{view:'receipt',proof:direct};
 if(params.has('claim'))return{view:'claim',code:normalizeClaimCode(params.get('claim'))};
 if(['#receipt','#receipt/use','#receipt/gift'].includes(hash))return{view:receiptProof(storedProof)?'receipt':'recover',proof:receiptProof(storedProof),intent:hash==='#receipt/use'?'use':hash==='#receipt/gift'?'gift':null};
 if(hash==='#redeem')return{view:'claim'};
 if(hash==='#recover')return{view:'recover'};
 if(params.has('buy'))return{view:'checkout',product:webProducts.has(params.get('buy'))?params.get('buy'):null};
 return{view:'shop',cancelled:hash==='#cancelled'};
}
