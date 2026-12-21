// Run only on the explicit, authenticated summary screen. No storage or external requests.
export {};
const field=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const request=field<HTMLInputElement>("agent-query").value;
const mode=field<HTMLInputElement>("agent-mode")?.value||"local";
const status=field("agent-status"), results=field("agent-results");
const pause=field<HTMLButtonElement>("agent-pause"), resume=field<HTMLButtonElement>("agent-resume");
let token="",running=false,paused=false,done=false,processed=0,failed=0,query="";
const seen=new Set<string>(),pageTokens=new Set<string>();
function add(parent:HTMLElement,tag:string,text:string){
 const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
}
function list(parent:HTMLElement,title:string,values:unknown){
 add(parent,"h3",title);
 if(!Array.isArray(values)||!values.length){add(parent,"p","None detected.");return;}
 const ul=document.createElement("ul");parent.append(ul);
 for(const item of values)if(typeof item==="string")add(ul,"li",item);
}
function count(){return processed+" emails processed · "+(processed-failed)+" summaries · "+failed+" failed"+(query?" · Search: "+query:"");}
function render(item:Record<string,unknown>){
 if(typeof item.id!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(item.id)||seen.has(item.id))return;
 seen.add(item.id);processed++;
 const article=document.createElement("article");results.append(article);
 add(article,"h2",typeof item.subject==="string"?item.subject:"Email "+processed);
 if(item.error){failed++;add(article,"p",String(item.error));}
 else{
   add(article,"p",String(item.sender??"")+" · "+String(item.date??""));
   if(item.excerpt)add(article,"p","Only a preview was available; this summary may be incomplete.");
   list(article,"Key points",item.bullets);
   list(article,"Possible actions",item.actionLines);
   list(article,"Dates and times",item.dateLines);
 }
 const link=document.createElement("a");link.href="/gmail/message/"+encodeURIComponent(item.id);link.textContent="Read source email";article.append(link);
}
const wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
async function run(){
 if(running||done)return;
 running=true;paused=false;pause.hidden=false;resume.hidden=true;
 try{
   while(!paused){
     status.textContent=count()+" · Fetching next batch…";
     const response=await fetch("/gmail/summary-batch",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({q:request,pageToken:token,mode}),signal:AbortSignal.timeout(mode==="ai"?75000:40000)});
     if(response.status===429)throw new Error("Rate limit reached. Wait one minute, then resume.");
     if(response.status===401)throw new Error("Gmail session expired. Reconnect Gmail and start a new summary.");
     if(!response.ok)throw new Error("Gmail could not load this batch. Resume to retry.");
     const data=await response.json();
     if(!Array.isArray(data.summaries)||typeof data.nextPageToken!=="string")throw new Error("Unexpected response. Resume to retry.");
     query=typeof data.query==="string"?data.query:"";
     for(const item of data.summaries)if(item&&typeof item==="object")render(item);
     const next=data.nextPageToken;
     if(!next){done=true;status.textContent=count()+" · "+(failed?"Finished with errors.":"All matching pages processed.");break;}
     if(next===token||pageTokens.has(next)){throw new Error("Gmail repeated a page token. Start a new search to continue.");}
     pageTokens.add(next);token=next;
     status.textContent=count()+" · Continuing automatically…";
     // Stay below the existing 12 request/minute session budget.
     await wait(6100);
   }
   if(paused&&!done)status.textContent=count()+" · Paused.";
 }catch(error){paused=true;status.textContent=count()+" · "+(error instanceof Error?error.message:"Request failed. Resume to retry.");}
 finally{running=false;pause.hidden=true;resume.hidden=done;}
}
pause.addEventListener("click",()=>{paused=true;pause.hidden=true;status.textContent=count()+" · Pausing after current batch…";});
resume.addEventListener("click",()=>void run());
void run();
