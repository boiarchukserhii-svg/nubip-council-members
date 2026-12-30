import {initializeApp} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
import {getAuth,GoogleAuthProvider,signInWithPopup,signOut,onIdTokenChanged,setPersistence,browserLocalPersistence} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import {firebaseConfig} from "/aspirantura-nubip/sync-config.js?v=34";

const app=initializeApp(firebaseConfig,"nubip-council-owner");
const auth=getAuth(app);
const owner="boiarchuk.serhii@gmail.com";
let sequence=0;
export function observeOwner(callback){
 return onIdTokenChanged(auth,async user=>{
  const request=++sequence;
  if(!user){callback(false,"");return;}
  if(user.email!==owner||!user.emailVerified||!user.providerData.some(p=>p.providerId==="google.com")){
   callback(false,"Цей Google-акаунт не має доступу до інструментів власника.");
   return;
  }
  try{
   const token=await user.getIdTokenResult();
   if(request!==sequence)return;
   const allowed=token.claims.email===owner&&token.claims.email_verified===true&&token.signInProvider==="google.com";
   callback(allowed,allowed?"":"Не вдалося підтвердити обліковий запис власника.");
  }catch{
   if(request===sequence)callback(false,"Не вдалося підтвердити доступ власника. Спробуйте увійти ще раз.");
  }
 });
}
export async function login(){
 await setPersistence(auth,browserLocalPersistence);
 const provider=new GoogleAuthProvider();
 provider.setCustomParameters({prompt:"select_account"});
 await signInWithPopup(auth,provider);
}
export function logout(){return signOut(auth);}
