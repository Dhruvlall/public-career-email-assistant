export {};
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const thread=el("chat-thread"),connection=el("chat-connection"),connect=el<HTMLFormElement>("chat-connect"),send=el<HTMLButtonElement>("chat-send"),input=el<HTMLTextAreaElement>("chat-input"),consent=el<HTMLInputElement>("chat-consent"),stop=el<HTMLButtonElement>("chat-stop"),clear=el<HTMLButtonElement>("chat-clear");
let ready=false,busy=false,stopping=false,maxEmails=500,browserMode=false,connectedAccount="";
const initial=thread.innerHTML;
function add(parent:HTMLElement,tag:string,text:string){const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;}
function bubble(user:boolean,text:string){
 const row=document.createElement("div");row.className="chat-row "+(user?"user":"assistant");
 if(!user){const icon=add(row,"span","✦");icon.className="chat-icon";icon.setAttribute("aria-hidden","true");}
 const content=add(row,"div",text);content.className="chat-bubble";thread.append(row);thread.scrollTop=thread.scrollHeight;return content;
}
function controls(){send.disabled=!ready||busy;clear.disabled=busy;stop.hidden=!busy;stop.disabled=stopping;stop.textContent=stopping?"Stopping…":"Stop after this batch";input.disabled=busy;}
async function status(){
 try{
   const response=await fetch("/gmail/chat-status",{credentials:"same-origin",cache:"no-store"});
   if(!response.ok)throw new Error("Could not check Gmail connection.");
   const info=await response.json();
   connectedAccount=typeof info.account==="string"?info.account:"";ready=Boolean(info.connected&&info.configured&&info.gmailEnabled);connect.hidden=Boolean(info.connected)||!info.gmailEnabled;
   browserMode=info.provider==="Qwen · on-device";
   const provider=browserMode?"Quick summaries / Qwen on-device":info.provider==="Qwen · Ollama"?info.provider:"OpenAI";
   connection.textContent=!info.gmailEnabled?"Gmail connection is unavailable":!info.configured?provider+" model not configured":info.connected?"Gmail connected · "+provider:"Connect Gmail to start chatting";
   el("chat-consent-provider").textContent=provider;
   if(browserMode&&info.connected&&!("gpu" in navigator)){connection.textContent="Gmail connected · Quick summaries available. Advanced Qwen needs WebGPU.";}el("chat-local-fallback").hidden=false;if(info.connected&&connectedAccount)connection.textContent+=" · "+connectedAccount;
   maxEmails=info.maxEmails===200?200:500;el("chat-limit").textContent=String(maxEmails);
 }catch{ready=false;connection.textContent="Could not check the connection. Refresh to retry.";}
 controls();
}
function list(parent:HTMLElement,title:string,values:unknown){
 if(!Array.isArray(values)||!values.length)return;
 add(parent,"h3",title);const ul=document.createElement("ul");parent.append(ul);
 for(const item of values)if(typeof item==="string")add(ul,"li",item);
}
function render(parent:HTMLElement,item:Record<string,unknown>){
 if(typeof item.id!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(item.id))return;
 const detail=document.createElement("details");parent.append(detail);detail.open=parent.querySelectorAll("details").length<=3;
 add(detail,"summary",typeof item.subject==="string"?item.subject:"Email");
 add(detail,"p",String(item.sender??"")+" · "+String(item.date??""));
 if(item.error)add(detail,"p",String(item.error));
 else{
   if(item.excerpt)add(detail,"p","Only a preview was used. Open the source for the full message.");
   list(detail,"Key points",item.bullets);list(detail,"Action items",item.actionLines);list(detail,"Dates",item.dateLines);
 }
 const link=document.createElement("a");link.href="/gmail/message/"+encodeURIComponent(item.id);link.target="_blank";link.rel="noopener noreferrer";link.textContent="Read source email";detail.append(link);
}
class ChatRequestError extends Error{constructor(message:string,readonly category:string){super(message);}}
async function post(path:string,body:Record<string,string>,timeout:number){
 const res=await fetch(path,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(body),signal:AbortSignal.timeout(timeout)});
 if(res.status===401){ready=false;connect.hidden=false;connection.textContent="Gmail disconnected";throw Error("Gmail session expired. Connect Gmail again.");}
 if(res.status===429)throw Error("Processing limit or temporary rate limit reached. Try again later.");
 let data;try{data=await res.json();}catch{throw Error("The server did not return a valid response.");}
 if(!res.ok)throw new ChatRequestError(typeof data.error==="string"?data.error:"The agent could not complete this request.",typeof data.category==="string"?data.category:"");
 return data;
}
const wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const recentRequests:number[]=[];
async function pacedPost(path:string,body:Record<string,string>,timeout:number,progress:HTMLElement){
 // Keep below the server's 12-request/minute session limit, but avoid a fixed pause on every page.
 for(;;){
   const now=Date.now();while(recentRequests.length&&now-recentRequests[0]>=61000)recentRequests.shift();
   if(stopping)throw Error("Request stopped.");
   if(recentRequests.length<10){recentRequests.push(now);return post(path,body,timeout);}
   progress.textContent="Waiting briefly for the mailbox request limit…";
   await wait(Math.min(500,Math.max(100,61000-(now-recentRequests[0]))));
 }
}
async function runChat(request:string){
 if(!ready||busy||!request)return;
 const zone=Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";
 busy=true;stopping=false;controls();input.value="";consent.checked=false;el("chat-suggestions")?.remove();
 bubble(true,request);const answer=bubble(false,"");const progress=add(answer,"p","Searching your mailbox…");
 let count=0,failed=0,token="",shownFilter=false;const seen=new Set<string>(),tokens=new Set<string>();
 try{
   let qwen:typeof import("./browser-qwen.js")|undefined;
   let fast=false;
   if(browserMode){
     const started=await pacedPost("/gmail/chat-start",{q:request,aiConsent:"yes",zone,mode:"browser",auto:"yes"},12000,progress);
     fast=started.fast===true;
     if(started.needsModel){
       progress.textContent="Loading Qwen for this detailed question (the first load may take time)…";
       try{
         qwen=await import("./browser-qwen.js");
         await qwen.loadQwen(text=>progress.textContent=text);
       }catch(error){
         qwen=undefined;
         if(!started.candidateAvailable)throw error;
         add(answer,"p","Qwen could not load on this device. Showing candidate email evidence instead of an AI-generated answer.");
       }
       if(stopping){progress.textContent="Stopped before accessing emails.";return;}
       if(!started.prepared){
         progress.textContent="Understanding your request…";
         let query:string|undefined;try{if(qwen)query=await qwen.planQwen(request,zone);}catch(error){if(!started.candidateAvailable)throw error;}
         if(stopping){progress.textContent="Stopped before accessing emails.";return;}
         await pacedPost("/gmail/chat-start",{q:request,aiConsent:"yes",zone,mode:"browser",...(query===undefined?{candidate:"yes"}:{query})},12000,progress);
       }
     }
     if(fast)add(answer,"p","Quick summary · "+(typeof started.focus==="string"?started.focus:"Key points extracted directly from your emails")+".");
   }else{await pacedPost("/gmail/chat-start",{q:request,aiConsent:"yes",zone},12000,progress);}
   while(!stopping){
     const data=await pacedPost("/gmail/summary-batch",{q:request,pageToken:token,mode:browserMode?"browser":"ai",zone},130000,progress);
     if(!shownFilter){shownFilter=true;add(answer,"p","Gmail search: "+(data.query||"(all ordinary mail)"));if(data.recovered)add(answer,"p","The initial search found nothing. Retried using an independently derived search within your requested scope; Qwen checks the retrieved emails for relevance.");}
     if(qwen&&Array.isArray(data.summaries)){
       progress.textContent="Qwen is answering this batch on your device…";
       try{Object.assign(data,await qwen.digestQwen(request,data.summaries));}
       catch(error){add(answer,"p","Qwen could not answer this batch. Showing extracted email evidence instead.");for(const item of data.summaries)if(item&&typeof item==="object")delete item.body;}
     }
     if(!Array.isArray(data.summaries)||typeof data.nextPageToken!=="string")throw Error("Invalid summary response.");
     if(typeof data.answer==="string"&&data.answer.trim()){const reply=add(answer,"p",data.answer);reply.style.whiteSpace="pre-wrap";}
     for(const item of data.summaries){if(!item||typeof item.id!=="string"||seen.has(item.id))continue;seen.add(item.id);count++;if(item.error)failed++;render(answer,item);}
     if(!data.nextPageToken){progress.textContent=count?("Processed "+count+" emails"+(failed?" · "+failed+" unavailable":"")+"."):data.mailboxHasMessages===true?"Your Gmail contains messages, but this search returned none. Try a sender, subject, or date filter. The connected account is "+(connectedAccount||"shown in Inbox")+".":data.mailboxHasMessages===false?"Gmail returned no ordinary messages for this account. Check that the correct Gmail account is connected.":"Gmail returned no matching messages. Check the search filter above.";break;}
     if(tokens.has(data.nextPageToken))throw Error("Gmail returned a repeated page. Start a new request.");
     tokens.add(data.nextPageToken);token=data.nextPageToken;progress.textContent="Processed "+count+" emails. Reading more…";
     if(count>=maxEmails){progress.textContent="Reached the "+maxEmails+"-email beta limit. Narrow your request for more results.";break;}

   }
   if(stopping)progress.textContent="Stopped after "+count+" emails. Results are shown below.";
 }catch(error){progress.textContent=stopping?"Stopped after "+count+" emails.":(count?"Processed "+count+" emails before stopping. ":"")+(error instanceof Error?error.message:"Request failed.");

 }
 finally{busy=false;controls();input.focus();}
}
el<HTMLFormElement>("summary-form").addEventListener("submit",event=>{event.preventDefault();const request=input.value.trim();if(!ready||busy||!request||!consent.checked)return;void runChat(request);});
stop.addEventListener("click",()=>{stopping=true;stop.disabled=true;stop.textContent="Stopping…";});
clear.addEventListener("click",()=>{if(!busy){thread.innerHTML=initial;input.value="";consent.checked=false;input.focus();}});
thread.addEventListener("click",event=>{const target=event.target;if(target instanceof HTMLButtonElement&&target.dataset.prompt){input.value=target.dataset.prompt;input.focus();}});
input.addEventListener("keydown",event=>{if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();if(!send.disabled)el<HTMLFormElement>("summary-form").requestSubmit();}});
el("tab-summary").addEventListener("click",()=>void status());
void status();

