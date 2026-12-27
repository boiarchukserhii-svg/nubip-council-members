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
$("role").replaceChildren(new Option("Усі ролі",""),new Option("Голова ради","chair"),new Option("Рецензент","reviewer"));
function allowedSource(url){try{const u=new URL(url);return u.protocol==="https:"&&["nubip.edu.ua","www.nubip.edu.ua"].includes(u.hostname);}catch{return false;}}
function validate(data,period){
 if(!data||data.period!==period||!["persons","defenses","participation"].every(key=>Array.isArray(data[key])))throw Error("База має некоректний формат.");
 const pids=new Set(data.persons.map(p=>p.person_id)),dids=new Set(data.defenses.map(d=>d.defense_id));
 if(pids.size!==data.persons.length||dids.size!==data.defenses.length||data.persons.some(p=>typeof p.name!=="string")||data.defenses.some(d=>!allowedSource(d.source_url)||(!d.date?.startsWith(period+"-")||!/^\d{4}-\d{2}-\d{2}$/.test(d.date)))||data.participation.some(m=>!pids.has(m.person_id)||!dids.has(m.defense_id)||!roleNames[m.role]))throw Error("Порушено зв’язки між особами та радами.");
 return data;
}
const requestedYear=new URLSearchParams(location.search).get("year");
let selectedYear=null;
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
 $("openArchive").disabled=false;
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
 $("periodLabel").textContent=isArchived?"Архів · "+period:period;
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
for(const [dialog,open,close] of [["statistics","openStatistics","closeStatistics"],["archive","openArchive","closeArchive"]]){
 $(open).onclick=()=>$(dialog).showModal();
 $(close).onclick=()=>$(dialog).close();
}
const defenseFeedUrl="/nubip-defenses/data.json";
function mergeDefenseFeed(registry,feed,withdrawn){
 const councilKey=(value,allowBare=false)=>{const text=String(value??"").trim();return text.match(/^РСВР\s+([1-9]\d*)$/iu)?.[1]||(allowBare?text.match(/^([1-9]\d*)$/u)?.[1]:undefined);};
 const urlKey=value=>new URL(value).pathname.replace(/\/$/,"");
 const keyOf=record=>councilKey(record.council)||urlKey(record.source_url);
 const removedUrls=new Set((feed?.withdrawn??[]).filter(item=>allowedSource(item.url)).map(item=>urlKey(item.url)));
 const records=new Map(registry.defenses.filter(item=>!window.defenseWithdrawals.contains(withdrawn,item)&&!removedUrls.has(urlKey(item.source_url))).map(item=>[keyOf(item),item]));
 const people=new Map(registry.persons.map(person=>[person.person_id,person]));
 const personIds=new Map();
 for(const person of people.values())if(!personIds.has(normalize(person.name)))personIds.set(normalize(person.name),person.person_id);
 const participation=registry.participation.slice();
 const memberships=new Map();
 for(const member of participation){
  const roles=memberships.get(member.defense_id)??new Set();
  roles.add(member.role);
  memberships.set(member.defense_id,roles);
 }
 for(const item of feed?.items??[]){
  const code=councilKey(item.council,item.degree==="PhD");
  if(!code||!allowedSource(item.url)||!item.person||!/^\d{4}-\d{2}-\d{2}$/.test(item.date))continue;
  const key=code;
  if(withdrawn.has(code)||removedUrls.has(urlKey(item.url))||!item.date.startsWith(registry.period+"-")){
   records.delete(key);
   continue;
  }
  const existing=records.get(key);
  const record={...existing,defense_id:existing?.defense_id??"feed-rsvr-"+code,council:"РСВР "+code,date:item.date,
   source_url:item.url,candidate:item.person,candidate_display:existing?.candidate_display||item.person_display||item.person,
   specialty:item.specialty||existing?.specialty||"",topic:item.topic||existing?.topic||""};
  records.set(key,record);
  const existingRoles=memberships.get(record.defense_id)??new Set();
  for(const member of item.council_members??[]){
   if(!Object.hasOwn(roleNames,member.role)||!member.name?.trim()||existingRoles.has(member.role))continue;
   const name=member.name.trim(),normalized=normalize(name);
   let person_id=personIds.get(normalized);
   if(!person_id){
    person_id="feed-person:"+normalized;
    personIds.set(normalized,person_id);
    people.set(person_id,{person_id,name});
   }
   if(!participation.some(row=>row.person_id===person_id&&row.defense_id===record.defense_id&&row.role===member.role)){
    participation.push({person_id,defense_id:record.defense_id,role:member.role,name_source:name,source_url:item.url});
   }
  }
 }
 const defenses=[...records.values()],ids=new Set(defenses.map(record=>record.defense_id));
 const activeParticipation=participation.filter(member=>ids.has(member.defense_id));
 const activePeople=new Set(activeParticipation.map(member=>member.person_id));
 const freshest=Date.parse(feed?.updated_at)>=(Date.parse(registry.checked_at)||0)?feed.updated_at:registry.checked_at;
 return {...registry,checked_at:freshest,defenses,participation:activeParticipation,persons:[...people.values()].filter(person=>activePeople.has(person.person_id))};
}
async function load(){
 $("error").hidden=$("retry").hidden=true;
 try{
  const {period,file}=prepareArchive(await fetchJson("periods.json"));
  const [registry,withdrawn,feed]=await Promise.all([fetchJson(file),window.defenseWithdrawals.load(),fetchJson(defenseFeedUrl).catch(()=>null)]);
  database=validate(mergeDefenseFeed(validate(registry,period),Array.isArray(feed?.items)?feed:null,withdrawn),period);
  defenses=new Map(database.defenses.map(d=>[d.defense_id,d]));
  participationByPerson=new Map(database.persons.map(p=>[p.person_id,[]]));
  for(const m of database.participation)participationByPerson.get(m.person_id).push({...m,defense:defenses.get(m.defense_id)});
  people=database.persons.map(p=>({...p,memberships:participationByPerson.get(p.person_id)}));
  $("peopleTotal").textContent=people.length;$("councilsTotal").textContent=defenses.size;
  $("chairsTotal").textContent=database.participation.filter(m=>m.role==="chair").length;
  $("reviewersTotal").textContent=database.participation.filter(m=>m.role==="reviewer").length;
  $("specialty").replaceChildren(new Option("Усі спеціальності",""),...Array.from(new Set(database.defenses.map(d=>d.specialty).filter(Boolean))).sort(collator.compare).map(s=>new Option(s,s)));
  const checkedAt=new Date(database.checked_at);
  $("dataDate").hidden=!Number.isFinite(checkedAt.getTime());
  if(!$("dataDate").hidden)$("dataDate").textContent="Базу перевірено "+new Intl.DateTimeFormat("uk-UA",{timeZone:"Europe/Kyiv"}).format(checkedAt);
  restoreFilters();render();
 }catch(error){$("error").textContent=error.message+" Перевірте з’єднання та спробуйте знову.";$("error").hidden=$("retry").hidden=false;$("resultCount").textContent="База недоступна";}
}
function restoreFilters(){const params=new URLSearchParams(location.search);for(const id of ["search","role","specialty","sort"]){const value=params.get(id);if(value!==null&&(id==="search"||Array.from($(id).options).some(o=>o.value===value)))$(id).value=value;}}
function saveFilters(){const params=new URLSearchParams();if(selectedYear!==null)params.set("year",selectedYear);for(const id of ["search","role","specialty","sort"]){const value=$(id).value;if(value&&(id!=="sort"||value!=="name"))params.set(id,value);}history.replaceState(null,"",location.pathname+(params.size?"?"+params:"")+location.hash);}
function matches(person){
 const query=normalize($("search").value),role=$("role").value,specialty=$("specialty").value;
 const tokens=query.split(" ").filter(Boolean);
 return person.memberships.filter(m=>{
  if(role&&m.role!==role||specialty&&m.defense.specialty!==specialty)return false;
  const haystack=normalize([person.name,m.defense.council,candidateName(m.defense),m.defense.candidate,m.defense.specialty].join(" "));
  return tokens.every(token=>haystack.includes(token));
 });
}
function personIcon(){
 const box=el("span",null,"avatar");box.setAttribute("aria-hidden","true");
 const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 24 24");
 const circle=document.createElementNS(svg.namespaceURI,"circle");circle.setAttribute("cx","12");circle.setAttribute("cy","8");circle.setAttribute("r","3.5");
 const body=document.createElementNS(svg.namespaceURI,"path");body.setAttribute("d","M5 21v-2a7 7 0 0 1 14 0v2");svg.append(circle,body);box.append(svg);return box;
}
function tally(memberships){const chair=memberships.filter(m=>m.role==="chair").length;return {chair,reviewer:memberships.length-chair};}
function badges(memberships){const counts=tally(memberships),box=el("div",null,"counts");if(counts.chair)box.append(el("span",`Голова ради · ${counts.chair}`,"badge"));if(counts.reviewer)box.append(el("span",`Рецензент · ${counts.reviewer}`,"badge reviewer"));return box;}
const statisticsHeaders=["ПІБ","Усього рад","Як голова","Як рецензент"];
let statisticsRows=[];
function renderStatistics(){
 statisticsRows=filtered.map(({person,memberships})=>{
  const councils=new Set(), chairs=new Set(), reviewers=new Set();
  for(const membership of memberships){
   councils.add(membership.defense_id);
   const roleCouncils=membership.role==="chair"?chairs:reviewers;
   roleCouncils.add(membership.defense_id);
  }
  return [person.name,councils.size,chairs.size,reviewers.size];
 }).sort((a,b)=>b[1]-a[1]||collator.compare(a[0],b[0]));
 $("openStatistics").disabled=false;
 $("statisticsCount").textContent=database.period+" рік · "+(statisticsRows.length?labelPeople(statisticsRows.length):"За цими умовами нікого не знайдено.");
 $("exportStatistics").disabled=!statisticsRows.length;
 $("statisticsRows").replaceChildren(...statisticsRows.map(values=>{
  const row=el("tr");
  const name=el("th",values[0]);name.scope="row";row.append(name);
  for(const count of values.slice(1))row.append(el("td",count));
  return row;
 }));
}
$("exportStatistics").onclick=()=>{
 if(!statisticsRows.length)return;
 const filters=[
  ["Період",database.period],
  ["Пошук",$("search").value.trim()||"Усі записи"],
  ["Роль",roleNames[$("role").value]||"Усі ролі"],
  ["Спеціальність",$("specialty").value||"Усі спеціальності"]
 ];
 downloadCouncilWorkbook(database.period,[statisticsHeaders,...statisticsRows],filters);
};
function render(){
 if(!database)return;
 filtered=people.map(person=>({person,memberships:matches(person)})).filter(p=>p.memberships.length);
 filtered.sort((a,b)=>($("sort").value==="count"?b.memberships.length-a.memberships.length:0)||collator.compare(a.person.name,b.person.name));
 $("resultCount").textContent=labelPeople(filtered.length)+" · "+filtered.reduce((sum,p)=>sum+p.memberships.length,0)+" участей";
 $("empty").hidden=filtered.length>0;
 renderStatistics();
 $("people").replaceChildren(...filtered.map(({person,memberships})=>{
  const card=el("button",null,"personCard");card.type="button";card.setAttribute("aria-haspopup","dialog");
  const top=el("div",null,"nameLine"),name=el("span",null,"personName"),parts=person.name.split(" ");
  name.append(el("span",parts[0],"surname"),document.createTextNode(parts.slice(1).join(" ")));
  top.append(name,personIcon());
  const codes=Array.from(new Set(memberships.map(m=>m.defense.specialty.split(" ")[0]))).sort(collator.compare);
  const bottom=el("div",null,"cardBottom");
  bottom.append(el("strong","Переглянути →"));
  card.append(top,badges(memberships),el("p","Спеціальності: "+codes.join(", "),"specialties"),bottom);
  card.onclick=()=>openProfile(person,memberships);return card;
 }));saveFilters();
}
function openProfile(person,memberships){
 $("profileName").textContent=person.name;
 const limited=memberships.length!==person.memberships.length;
 $("profileScope").textContent=limited?`Показано ${memberships.length} із ${person.memberships.length} участей відповідно до фільтрів.`:`Усі участі цієї особи за ${database.period} рік.`;
 $("profileCounts").replaceChildren(badges(memberships));
 $("participations").replaceChildren(...[...memberships].sort((a,b)=>b.defense.date.localeCompare(a.defense.date)||collator.compare(a.defense.candidate,b.defense.candidate)).map(m=>{
  const d=m.defense,article=el("article",null,"participation"),meta=el("div",null,"meta");
  meta.append(el("span",roleNames[m.role],"badge"+(m.role==="reviewer"?" reviewer":"")),el("span",d.council),el("span",date(d.date)));
  article.append(meta,el("h3",candidateName(d)),el("p",d.specialty),el("p",d.topic,"topic"));
  if(allowedSource(d.source_url)){const link=el("a","Повідомлення про захист ↗","sourceLink");link.href=d.source_url;link.target="_blank";link.rel="noopener noreferrer";article.append(link);}return article;
 }));
 $("profile").showModal();$("profile").scrollTop=0;
}
$("close").onclick=()=>$("profile").close();
$("profile").addEventListener("click",event=>{if(event.target===$("profile")){const r=$("profile").getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)$("profile").close();}});
$("search").oninput=render;for(const id of ["role","specialty","sort"])$(id).onchange=render;
$("reset").onclick=()=>{$("search").value=$("role").value=$("specialty").value="";$("sort").value="name";render();};
$("retry").onclick=load;
function offlineStatus(){ $("offlineStatus").textContent=navigator.onLine?"":"Ви без інтернету. Відкрито збережену версію бази.";}
window.addEventListener("online",offlineStatus);window.addEventListener("offline",offlineStatus);offlineStatus();
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();installPrompt=event;$("install").hidden=false;});
$("install").onclick=async()=>{if(!installPrompt)return;await installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;$("install").hidden=true;};
window.addEventListener("appinstalled",()=>{$("install").hidden=true;installPrompt=null;});
if("serviceWorker" in navigator)navigator.serviceWorker.register("service-worker.js").catch(()=>{$("offlineStatus").textContent="Автономне збереження недоступне у цьому браузері.";});
load();
