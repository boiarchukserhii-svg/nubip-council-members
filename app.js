"use strict";
const $=id=>document.getElementById(id), roleNames={chair:"Голова ради",reviewer:"Рецензент"};
const collator=new Intl.Collator("uk",{numeric:true,sensitivity:"base"});
const normalize=value=>String(value??"").toLocaleLowerCase("uk").replace(/[’ʼ`]/g,"'").replace(/\s+/g," ").trim();
const date=value=>new Intl.DateTimeFormat("uk-UA",{day:"numeric",month:"long",year:"numeric",timeZone:"Europe/Kyiv"}).format(new Date(value+"T12:00:00Z"));
const plural=new Intl.PluralRules("uk");
const word=(n,forms)=>forms[{one:0,few:1,many:2,other:2}[plural.select(n)]];
const labelPeople=n=>`${n} ${word(n,["особа","особи","осіб"])}`;
const el=(tag,text,className)=>{const node=document.createElement(tag);if(text!=null)node.textContent=text;if(className)node.className=className;return node;};
const candidateName=defense=>defense.candidate_display||defense.candidate;
let database, people=[],defenses=new Map(), participationByPerson=new Map(),filtered=[],installPrompt;
let ownerAccess=false, ownerAuth=null;
function ownerMessage(message){$("ownerStatus").textContent=message;$("ownerStatus").hidden=!message;}
function setOwnerAccess(allowed){
 ownerAccess=allowed===true;
 $("ownerActions").hidden=!ownerAccess;
 $("ownerLogin").hidden=ownerAccess;
 $("ownerLogout").hidden=!ownerAccess;
 if(!ownerAccess){for(const id of ["statistics","archive"]){const dialog=$(id);if(dialog.open)dialog.close();} statisticsRows=[];$("statisticsRows").replaceChildren();$("quickStatistics").disabled=$("quickExport").disabled=true;}
 else if(database)renderStatistics();
}
async function setupOwner(){
 try{
  ownerAuth=await import("./owner-auth.js?v=16");
  ownerAuth.observeOwner((allowed,message)=>{setOwnerAccess(allowed);ownerMessage(message||"");});
  $("ownerLogin").disabled=false;
 }catch{ownerMessage("Вхід власника тимчасово недоступний. Публічний довідник працює без входу.");}
}
$("ownerLogin").onclick=async()=>{if(!ownerAuth)return;const btn=$("ownerLogin");btn.disabled=true;ownerMessage("");try{await ownerAuth.login();}catch(e){ownerMessage("Не вдалося увійти через Google. Спробуйте ще раз.");}finally{btn.disabled=false;}};
$("ownerLogout").onclick=async()=>{if(!ownerAuth)return;setOwnerAccess(false);try{await ownerAuth.logout();ownerMessage("");}catch{ownerMessage("Не вдалося завершити сесію. Оновіть сторінку.");}};
$("role").replaceChildren(new Option("Усі ролі",""),new Option("Голова ради","chair"),new Option("Рецензент","reviewer"));
function allowedSource(url){try{const u=new URL(url);return u.protocol==="https:"&&["nubip.edu.ua","www.nubip.edu.ua"].includes(u.hostname);}catch{return false;}}
function validate(data,period){
 if(!data||data.period!==period||!["persons","defenses","participation"].every(key=>Array.isArray(data[key])))throw Error("База має некоректний формат.");
 const pids=new Set(data.persons.map(p=>p.person_id)),dids=new Set(data.defenses.map(d=>d.defense_id));
 if(pids.size!==data.persons.length||dids.size!==data.defenses.length||data.persons.some(p=>typeof p.name!=="string")||data.defenses.some(d=>!allowedSource(d.source_url)||(!d.date?.startsWith(period+"-")||!/^\d{4}-\d{2}-\d{2}$/.test(d.date)))||data.participation.some(m=>!pids.has(m.person_id)||!dids.has(m.defense_id)||!roleNames[m.role]))throw Error("Порушено зв’язки між особами та радами.");
 return data;
}
const requestedYear=new URLSearchParams(location.search).get("year");
let selectedYear=null, viewMode="people", statusFilter="all", filteredCouncils=[];
const currentDate=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Kyiv",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;};
function dateState(d){return d.date<currentDate()?"past":"planned";}
function statusBadge(d){const state=dateState(d);return el("span",state==="past"?"Дата минула":d.date===currentDate()?"Сьогодні":"Заплановано","status-badge "+state);}
function compatibleStatus(d){return statusFilter==="all"||dateState(d)===statusFilter;}
function cachedRegistry(period){try{const raw=localStorage.getItem("council-registry-v13:"+period);return raw?validate(JSON.parse(raw),period):null;}catch{return null;}}
function cacheRegistry(data){try{localStorage.setItem("council-registry-v13:"+data.period,JSON.stringify(data));}catch{}}
function checkedTime(data){return Date.parse(data?.checked_at)||0;}
function latestRegistry(a,b){if(!a)return b;if(!b)return a;return checkedTime(b)>=checkedTime(a)?b:a;}
function syncMessage(message){$("syncNotice").textContent=message;$("syncNotice").hidden=!message;}
function setView(mode,resetSort=true){viewMode=mode==="councils"?"councils":"people"; $("viewPeople").setAttribute("aria-pressed",String(viewMode==="people"));$("viewCouncils").setAttribute("aria-pressed",String(viewMode==="councils"));$("resultsTitle").textContent=viewMode==="people"?"Особи":"Разові ради";$("findTitle").textContent=viewMode==="people"?"Довідник учасників":"Довідник разових рад";const sort=$("sort"),old=sort.value;const options=viewMode==="people"?[["name","За прізвищем"],["count","За кількістю участей"]]:[["date","За датою захисту"],["candidate","За прізвищем здобувача"],["council","За шифром ради"]];sort.replaceChildren(...options.map(([v,t])=>new Option(t,v)));if(!resetSort&&options.some(([v])=>v===old))sort.value=old;}
function resetQuery(){for(const id of ["search","role","specialty"])$(id).value="";statusFilter="all";}

async function fetchJson(path){
 const response=await fetch(path,{cache:"no-cache"});
 if(!response.ok)throw Error("Не вдалося завантажити "+(path==="periods.json"?"перелік років.":"базу за вибраний рік."));
 return response.json();
}
function prepareArchive({current,years}){
 const entries=Object.entries(years??{});
 if(!Number.isInteger(current)||current<2000||current>9999||!Object.hasOwn(years??{},current)||
  entries.some(([year,file])=>!/^\d{4}$/.test(year)||typeof file!=="string"||!/^[\w-]+\.json$/.test(file)||file==="periods.json")){
  throw Error("Перелік років має некоректний формат.");
 }
 const archived=entries.map(([year])=>Number(year)).filter(year=>year<current).sort((a,b)=>b-a);
 $("archiveYears").replaceChildren(...archived.map(year=>{
  const link=el("a",year+" рік","button");
  link.href="?year="+year;
  if(String(year)===requestedYear)link.setAttribute("aria-current","page");
  return link;
 }));
 $("archiveEmpty").hidden=archived.length>0;
 $("archiveEmpty").textContent="Архівних років поки немає. Дані за "+current+" рік доступні в поточному довіднику.";
 $("quickArchive").disabled=false;
 if(requestedYear!==null&&!entries.some(([year])=>year===requestedYear)){
  $("archiveBanner").hidden=false;
  $("archivePeriod").textContent="Архів за вибраний рік недоступний.";
  throw Error("У переліку архіву немає вибраного року.");
 }
 const period=requestedYear===null?current:Number(requestedYear);
 selectedYear=period===current?null:period;
 const isArchived=period<current;
 $("archiveBanner").hidden=!isArchived;
 $("archivePeriod").textContent="Архів за "+period+" рік";
 $("periodLabel").textContent="";$("periodLabel").hidden=true;
 const picker=$("registryYear");
 if(picker){
  picker.replaceChildren(...entries.sort(([a],[b])=>Number(b)-Number(a)).map(([year])=>new Option(year,year)));
  picker.value=String(period);
  picker.disabled=false;
  picker.onchange=()=>{
   const next=new URL(location.href);
   next.search=picker.value===String(current)?"":"?year="+picker.value;
   location.assign(next);
  };
 }
 $("overview").setAttribute("aria-label","Підсумки за "+period+" рік");
 return {period,file:years[period]};
}
for(const [dialog,open,close] of [["statistics","quickStatistics","closeStatistics"],["archive","quickArchive","closeArchive"]]){
 $(open).onclick=()=>{if(ownerAccess)$(dialog).showModal();};
 $(close).onclick=()=>$(dialog).close();
}
const defenseFeedUrl="/nubip-defenses/data.json";
function mergeDefenseFeed(registry,feed,withdrawn){
 const councilKey=(value,allowBare=false)=>{const text=String(value??"").trim();return text.match(/^РСВР\s+([1-9]\d*)$/iu)?.[1]||(allowBare?text.match(/^([1-9]\d*)$/u)?.[1]:undefined);};
 const urlKey=value=>new URL(value).pathname.replace(/\/$/,"");
 const keyOf=record=>councilKey(record.council)||urlKey(record.source_url);
 const removedUrls=new Set((feed?.withdrawn??[]).filter(item=>allowedSource(item.url)).map(item=>urlKey(item.url)));
 const records=new Map(registry.defenses.filter(item=>!withdrawn.has(councilKey(item.council,true))&&!removedUrls.has(urlKey(item.source_url))).map(item=>[keyOf(item),item]));
 const people=new Map(registry.persons.map(person=>[person.person_id,person]));
 const personIds=new Map();
 for(const person of people.values())if(!personIds.has(normalize(person.name)))personIds.set(normalize(person.name),person.person_id);
 let participation=registry.participation.slice();
 for(const item of feed?.items??[]){
  const code=councilKey(item.council,item.degree==="PhD");
  if(!code||!allowedSource(item.url)||!item.person||!/^\d{4}-\d{2}-\d{2}$/.test(item.date))continue;
  if(withdrawn.has(code)||removedUrls.has(urlKey(item.url))||!item.date.startsWith(registry.period+"-")){
   records.delete(code);continue;
  }
  const existing=records.get(code);
  const record={...existing,defense_id:existing?.defense_id??"feed-rsvr-"+code,council:"РСВР "+code,date:item.date,time:item.time||existing?.time||"",
   source_url:item.url,candidate:item.person,candidate_display:existing?.candidate_display||item.person_display||item.person,
   specialty:item.specialty||existing?.specialty||"",topic:item.topic||existing?.topic||""};
  records.set(code,record);
  const members=(Array.isArray(item.council_members)?item.council_members:[]).filter(m=>Object.hasOwn(roleNames,m.role)&&typeof m.name==="string"&&m.name.trim());
  const unique=[...new Map(members.map(m=>[m.role+":"+normalize(m.name),m])).values()];
  const previous=participation.filter(m=>m.defense_id===record.defense_id);
  const oldReviewers=previous.filter(m=>m.role==="reviewer").length;
  const chairs=unique.filter(m=>m.role==="chair").length,reviewers=unique.filter(m=>m.role==="reviewer").length;
  // Replace an existing roster only when the official detail page was successfully parsed
  // and the known chair/reviewer composition is complete; one-reviewer councils are valid.
  const verified=feed?.complete===true&&item.details_checked===true&&chairs===1&&reviewers>=1&&reviewers<=2&&
    unique.length===chairs+reviewers&&new Set(unique.map(m=>normalize(m.name))).size===unique.length&&
    (reviewers>=oldReviewers||code==="310");
  if(verified)participation=participation.filter(m=>m.defense_id!==record.defense_id);
  const existingRoles=new Set(previous.map(m=>m.role));
  for(const member of unique){
   if(!verified&&existingRoles.has(member.role))continue;
   const name=member.name.trim(),normalized=normalize(name);
   let person_id=personIds.get(normalized);
   if(!person_id){person_id="feed-person:"+normalized;personIds.set(normalized,person_id);people.set(person_id,{person_id,name});}
   if(!participation.some(row=>row.person_id===person_id&&row.defense_id===record.defense_id&&row.role===member.role))
    participation.push({person_id,defense_id:record.defense_id,role:member.role,name_source:name,source_url:item.url});
  }
 }
 const defenses=[...records.values()],ids=new Set(defenses.map(record=>record.defense_id));
 const activeParticipation=participation.filter(member=>ids.has(member.defense_id));
 const activePeople=new Set(activeParticipation.map(member=>member.person_id));
 const freshest=Date.parse(feed?.updated_at)>=(Date.parse(registry.checked_at)||0)?feed.updated_at:registry.checked_at;
 return {...registry,checked_at:freshest,defenses,participation:activeParticipation,persons:[...people.values()].filter(person=>activePeople.has(person.person_id))};
}
async function load(){
 $("error").hidden=$("retry").hidden=true;syncMessage("");
 try{
  const {period,file}=prepareArchive(await fetchJson("periods.json"));
  const cached=cachedRegistry(period);
  const [baseResult,withdrawResult,feedResult]=await Promise.allSettled([
   fetchJson(file).then(data=>validate(data,period)),
   window.defenseWithdrawals?.load?window.defenseWithdrawals.load():Promise.reject(Error("Статуси захистів недоступні")),
   fetchJson(defenseFeedUrl)
  ]);
  const baseline=baseResult.status==="fulfilled"?baseResult.value:null;
  const registry=latestRegistry(baseline,cached);
  if(!registry)throw Error("Повної збереженої бази немає.");
  const feed=feedResult.status==="fulfilled"?feedResult.value:null;
  const feedTime=Date.parse(feed?.updated_at)||0;
  const complete=feed?.complete===true&&Array.isArray(feed.items)&&feed.items.length>0&&feedTime>0&&Number(feed.detail_failures??0)===0&&withdrawResult.status==="fulfilled";
  if(complete&&feedTime>=checkedTime(registry)){
   database=validate(mergeDefenseFeed(registry,feed,withdrawResult.value),period);
   cacheRegistry(database);
   if(Date.now()-feedTime>8*86400000)syncMessage("Дані з джерела не оновлювалися понад 8 днів. Показано останній перевірений стан.");
  }else{
   database=registry;
   syncMessage("Не вдалося повністю оновити дані. Показано останню збережену базу; нові зміни можуть ще не відображатися.");
   $("retry").hidden=false;
  }
  defenses=new Map(database.defenses.map(d=>[d.defense_id,d]));
  participationByPerson=new Map(database.persons.map(p=>[p.person_id,[]]));
  for(const m of database.participation)participationByPerson.get(m.person_id).push({...m,defense:defenses.get(m.defense_id)});
  people=database.persons.map(p=>({...p,memberships:participationByPerson.get(p.person_id)}));
  $("peopleTotal").textContent=people.length;$("councilsTotal").textContent=defenses.size;
  $("chairsTotal").textContent=database.participation.filter(m=>m.role==="chair").length;
  $("reviewersTotal").textContent=database.participation.filter(m=>m.role==="reviewer").length;
  $("plannedTotal").textContent=database.defenses.filter(d=>dateState(d)==="planned").length;
  $("pastTotal").textContent=database.defenses.filter(d=>dateState(d)==="past").length;
  $("specialty").replaceChildren(new Option("Усі спеціальності",""),...Array.from(new Set(database.defenses.map(d=>d.specialty).filter(Boolean))).sort(collator.compare).map(s=>new Option(s,s)));
  const checkedAt=new Date(database.checked_at);
  $("dataDate").hidden=!Number.isFinite(checkedAt.getTime());
  if(!$("dataDate").hidden)$("dataDate").textContent="Базу перевірено "+new Intl.DateTimeFormat("uk-UA",{timeZone:"Europe/Kyiv"}).format(checkedAt);
  restoreFilters();render();
 }catch(error){$("error").textContent=error.message+" Перевірте з’єднання та спробуйте знову.";$("error").hidden=$("retry").hidden=false;if(!database)$("resultCount").textContent="База недоступна";}
}
function restoreFilters(){
 const params=new URLSearchParams(location.search);
 setView(params.get("view")==="councils"?"councils":"people");
 statusFilter=["planned","past"].includes(params.get("status"))?params.get("status"):"all";
 for(const id of ["search","role","specialty","sort"]){const value=params.get(id);if(value!==null&&(id==="search"||Array.from($(id).options).some(o=>o.value===value)))$(id).value=value;}
}
function saveFilters(){const params=new URLSearchParams();if(selectedYear!==null)params.set("year",selectedYear);if(viewMode==="councils")params.set("view","councils");if(statusFilter!=="all")params.set("status",statusFilter);for(const id of ["search","role","specialty","sort"]){const value=$(id).value;if(value&&(id!=="sort"||value!==(viewMode==="people"?"name":"date")))params.set(id,value);}history.replaceState(null,"",location.pathname+(params.size?"?"+params:"")+location.hash);}
function matches(person){
 const query=normalize($("search").value),role=$("role").value,specialty=$("specialty").value;
 const tokens=query.split(" ").filter(Boolean);
 return person.memberships.filter(m=>{
  if(!compatibleStatus(m.defense)||role&&m.role!==role||specialty&&m.defense.specialty!==specialty)return false;
  const haystack=normalize([person.name,m.defense.council,candidateName(m.defense),m.defense.candidate,m.defense.specialty,m.defense.topic].join(" "));
  return tokens.every(token=>haystack.includes(token));
 });
}
function councilMembers(d){return database.participation.filter(m=>m.defense_id===d.defense_id).map(m=>({...m,name:database.persons.find(p=>p.person_id===m.person_id)?.name||m.name_source}));}
function matchingCouncils(){
 const tokens=normalize($("search").value).split(" ").filter(Boolean),role=$("role").value,specialty=$("specialty").value;
 return database.defenses.filter(d=>{
  if(!compatibleStatus(d)||specialty&&d.specialty!==specialty)return false;
  const members=councilMembers(d);
  if(role&&!members.some(m=>m.role===role))return false;
  const haystack=normalize([d.council,candidateName(d),d.candidate,d.specialty,d.topic,...members.map(m=>m.name)].join(" "));
  return tokens.every(t=>haystack.includes(t));
 }).sort((a,b)=>($("sort").value==="candidate"?collator.compare(candidateName(a),candidateName(b)):$("sort").value==="council"?collator.compare(a.council,b.council):a.date.localeCompare(b.date)||String(a.time||"").localeCompare(String(b.time||"")))||collator.compare(a.council,b.council));
}
function councilCard(d){
 const card=el("article",null,"councilCard"),meta=el("div",null,"meta");
 meta.append(el("strong",d.council),el("span",date(d.date)+(d.time?" · "+d.time:"")),statusBadge(d));
 card.append(meta,el("h3",candidateName(d)),el("p",d.specialty),el("p",d.topic,"council-topic"));
 const roles=el("dl"),members=councilMembers(d);
 for(const role of ["chair","reviewer"]){const names=members.filter(m=>m.role===role).map(m=>m.name);roles.append(el("dt",role==="chair"?"Голова":"Рецензенти"));const dd=el("dd");if(names.length)names.forEach(n=>dd.append(el("div",n)));else dd.textContent="Немає даних";roles.append(dd);}
 card.append(roles);
 if(allowedSource(d.source_url)){const link=el("a","Повідомлення про захист ↗","sourceLink");link.href=d.source_url;link.target="_blank";link.rel="noopener noreferrer";card.append(link);}return card;
}
function roleGlyph(role){
 const ns="http://www.w3.org/2000/svg", svg=document.createElementNS(ns,"svg");
 for(const [k,v] of Object.entries({viewBox:"0 0 24 24",width:"20",height:"20",fill:"none",stroke:"currentColor","stroke-width":"1.7","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true",focusable:"false"}))svg.setAttribute(k,v);
 const paths=role==="chair"
  ? ["M7 11v-1a5 3 0 0 1 10 0v1","M4 12h16l-2 4H6z","M9 16v5m6-5v5M7 21h10"]
  : ["M14 3H5v18h14V8z","M14 3v5h5","m8 14 3 3 5-6"];
 if(role==="chair"){
  const head=document.createElementNS(ns,"circle");head.setAttribute("cx","12");head.setAttribute("cy","4");head.setAttribute("r","2.5");svg.append(head);
 }
 for(const d of paths){const path=document.createElementNS(ns,"path");path.setAttribute("d",d);svg.append(path);}
 return svg;
}
function personIcon(memberships){
 const roles=new Set(memberships.map(m=>m.role));
 const both=roles.has("chair")&&roles.has("reviewer");
 const box=el("span",null,"role-symbol "+(both?"both":roles.has("chair")?"chair":"reviewer"));
 box.setAttribute("aria-hidden","true");
 if(roles.has("chair"))box.append(roleGlyph("chair"));
 if(roles.has("reviewer"))box.append(roleGlyph("reviewer"));
 return box;
}
function tally(memberships){const chair=memberships.filter(m=>m.role==="chair").length;return {chair,reviewer:memberships.length-chair};}
function badges(memberships){const counts=tally(memberships),box=el("div",null,"counts");box.append(el("span","Усього · "+new Set(memberships.map(m=>m.defense_id)).size,"badge total"));if(counts.chair)box.append(el("span",`Голова ради · ${counts.chair}`,"badge"));if(counts.reviewer)box.append(el("span",`Рецензент · ${counts.reviewer}`,"badge reviewer"));return box;}
const statisticsHeaders=["ПІБ","Усього рад","Як голова","Як рецензент"];
let statisticsRows=[];
function renderStatistics(){
 if(!ownerAccess)return;
 statisticsRows=filtered.map(({person,memberships})=>{
  const councils=new Set(), chairs=new Set(), reviewers=new Set();
  for(const membership of memberships){
   councils.add(membership.defense_id);
   const roleCouncils=membership.role==="chair"?chairs:reviewers;
   roleCouncils.add(membership.defense_id);
  }
  return [person.name,councils.size,chairs.size,reviewers.size];
 }).sort((a,b)=>b[1]-a[1]||collator.compare(a[0],b[0]));
 $("quickStatistics").disabled=false;
 $("statisticsCount").textContent=database.period+" рік · "+(statisticsRows.length?labelPeople(statisticsRows.length):"За цими умовами нікого не знайдено.");
 $("quickExport").disabled=!statisticsRows.length;
 $("statisticsRows").replaceChildren(...statisticsRows.map(values=>{
  const row=el("tr");
  const name=el("th",values[0]);name.scope="row";row.append(name);
  for(const count of values.slice(1))row.append(el("td",count));
  return row;
 }));
}
$("quickExport").onclick=async()=>{
 if(!ownerAccess||!statisticsRows.length)return;
 const filters=[
  ["Період",database.period],
  ["Пошук",$("search").value.trim()||"Усі записи"],
  ["Статус за графіком",statusFilter==="planned"?"Заплановані":statusFilter==="past"?"Дата минула":"Усі"],
  ["Роль",roleNames[$("role").value]||"Усі ролі"],
  ["Спеціальність",$("specialty").value||"Усі спеціальності"]
 ];
 try{const {downloadCouncilWorkbook}=await import("./xlsx-export.js?v=16");if(ownerAccess&&statisticsRows.length)downloadCouncilWorkbook(database.period,[statisticsHeaders,...statisticsRows],filters);}catch{ownerMessage("Експорт тимчасово недоступний.");}
};
function render(){
 if(!database)return;
 for(const btn of document.querySelectorAll("[data-status]"))btn.setAttribute("aria-pressed",String(btn.dataset.status===statusFilter));
 const active= viewMode==="councils"?"councils":$("role").value||"people";
 for(const btn of document.querySelectorAll("[data-overview]"))btn.setAttribute("aria-pressed",String(btn.dataset.overview===active));
 filteredCouncils=matchingCouncils();
 const councilIds=new Set(filteredCouncils.map(d=>d.defense_id));
 filtered=people.map(person=>({person,memberships:viewMode==="people"?matches(person):person.memberships.filter(m=>councilIds.has(m.defense_id)&&(!$("role").value||m.role===$("role").value))})).filter(p=>p.memberships.length);
 filtered.sort((a,b)=>($("sort").value==="count"?b.memberships.length-a.memberships.length:0)||collator.compare(a.person.name,b.person.name));
 $("people").hidden=viewMode!=="people";$("councils").hidden=viewMode!=="councils";
 const count=viewMode==="people"?filtered.length:filteredCouncils.length;
 $("resultCount").textContent=viewMode==="people"?labelPeople(count)+" · "+filtered.reduce((sum,p)=>sum+p.memberships.length,0)+" участей":count+" "+word(count,["рада","ради","рад"]);
 $("empty").hidden=count>0;
 renderStatistics();
 if(viewMode==="councils"){$("people").replaceChildren();$("councils").replaceChildren(...filteredCouncils.map(councilCard));}
 else{$("councils").replaceChildren();$("people").replaceChildren(...filtered.map(({person,memberships})=>{
  const card=el("button",null,"personCard");card.type="button";card.setAttribute("aria-haspopup","dialog");
  const top=el("div",null,"nameLine"),name=el("span",null,"personName"),parts=person.name.split(" ");
  name.append(el("span",parts[0],"surname"),document.createTextNode(parts.slice(1).join(" ")));
  top.append(name,personIcon(memberships));
  const codes=Array.from(new Set(memberships.map(m=>m.defense.specialty.split(" ")[0]))).sort(collator.compare);
  const bottom=el("div",null,"cardBottom");bottom.append(el("strong","Переглянути →"));
  card.append(top,badges(memberships),el("p","Спеціальності: "+codes.join(", "),"specialties"),bottom);
  card.onclick=()=>openProfile(person,memberships);return card;
 }));}
 saveFilters();
}
function openProfile(person,memberships){
 $("profileName").textContent=person.name;
 const limited=memberships.length!==person.memberships.length;
 $("profileScope").textContent=limited?`Показано ${memberships.length} із ${person.memberships.length} участей відповідно до фільтрів.`:`Усі участі цієї особи за ${database.period} рік.`;
 $("profileCounts").replaceChildren(badges(memberships));
 $("participations").replaceChildren(...[...memberships].sort((a,b)=>b.defense.date.localeCompare(a.defense.date)||collator.compare(a.defense.candidate,b.defense.candidate)).map(m=>{
  const d=m.defense,article=el("article",null,"participation"),meta=el("div",null,"meta");
  meta.append(el("span",roleNames[m.role],"badge"+(m.role==="reviewer"?" reviewer":"")),el("span",d.council),el("span",date(d.date)),statusBadge(d));
  article.append(meta,el("h3",candidateName(d)),el("p",d.specialty),el("p",d.topic,"topic"));
  if(allowedSource(d.source_url)){const link=el("a","Повідомлення про захист ↗","sourceLink");link.href=d.source_url;link.target="_blank";link.rel="noopener noreferrer";article.append(link);}return article;
 }));
 $("profile").showModal();$("profile").scrollTop=0;
}
$("close").onclick=()=>$("profile").close();
$("profile").addEventListener("click",event=>{if(event.target===$("profile")){const r=$("profile").getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)$("profile").close();}});
$("search").oninput=render;for(const id of ["role","specialty","sort"])$(id).onchange=render;
$("reset").onclick=()=>{resetQuery();setView(viewMode);render();};
$("viewPeople").onclick=()=>{setView("people");render();};
$("viewCouncils").onclick=()=>{setView("councils");render();};
for(const btn of document.querySelectorAll("[data-status]"))btn.onclick=()=>{statusFilter=btn.dataset.status;render();};
for(const btn of document.querySelectorAll("[data-overview]"))btn.onclick=()=>{
 if(!database)return;resetQuery();const kind=btn.dataset.overview;
 setView(kind==="councils"?"councils":"people");
 if(kind==="chair"||kind==="reviewer")$("role").value=kind;render();
 $("resultsTitle").scrollIntoView({block:"start",behavior:"auto"});
};
$("retry").onclick=load;
function offlineStatus(){ $("offlineStatus").textContent=navigator.onLine?"":"Ви без інтернету. Відкрито збережену версію бази.";}
window.addEventListener("online",offlineStatus);window.addEventListener("offline",offlineStatus);offlineStatus();
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();installPrompt=event;$("install").hidden=false;});
$("install").onclick=async()=>{if(!installPrompt)return;await installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;$("install").hidden=true;};
window.addEventListener("appinstalled",()=>{$("install").hidden=true;installPrompt=null;});
if("serviceWorker" in navigator)navigator.serviceWorker.register("service-worker.js").catch(()=>{$("offlineStatus").textContent="Автономне збереження недоступне у цьому браузері.";});
load();
setupOwner();
