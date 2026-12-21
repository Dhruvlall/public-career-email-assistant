import { matchJob, summarizeEmail } from "./analysis.js";

const element = <T extends HTMLElement>(id:string) => document.getElementById(id) as T;
const value = (id:string) => element<HTMLInputElement|HTMLTextAreaElement>(id).value.trim();
const add = (parent:HTMLElement, tag:string, text:string) => {
  const node=document.createElement(tag);
  node.textContent=text;
  parent.append(node);
  return node;
};
function list(parent:HTMLElement, title:string, items:string[]) {
  add(parent,"h3",title);
  if (!items.length) {add(parent,"p","None detected in the supplied text.");return;}
  const ul=document.createElement("ul");parent.append(ul);
  for(const item of items)add(ul,"li",item);
}
function result(id:string) {
  const node=element(id);node.replaceChildren();node.hidden=false;return node;
}
function clear(id:string) {const node=element(id);node.replaceChildren();node.hidden=true;}
const names=["match","summary","draft"];
function choose(name:string,focus=false) {
  for(const tab of names) {
    const current=tab===name, button=element<HTMLButtonElement>("tab-"+tab);
    button.setAttribute("aria-selected",String(current));button.tabIndex=current?0:-1;
    element(tab).hidden=!current;
    if(current&&focus)button.focus();
  }
}
for(const [idx,name] of names.entries()) {
  const tab=element("tab-"+name);
  tab.addEventListener("click",()=>choose(name));
  tab.addEventListener("keydown",e=>{
    let next:number|undefined;
    if(e.key==="ArrowRight")next=(idx+1)%names.length;
    if(e.key==="ArrowLeft")next=(idx+names.length-1)%names.length;
    if(e.key==="Home")next=0;if(e.key==="End")next=names.length-1;
    if(next!==undefined){e.preventDefault();choose(names[next],true);}
  });
  element(name+"-form").addEventListener("reset",()=>clear(name+"-result"));
}
element("match-form").addEventListener("submit",e=>{
  e.preventDefault();
  const out=result("match-result");
  const resume=value("resume"), raw=value("jobs");
  const jobs=raw.split(/^\s*---\s*$/m).map(x=>x.trim()).filter(Boolean);
  if(resume.length<30||resume.length>50000||raw.length>50000||!jobs.length||jobs.length>20||jobs.some(j=>j.length<20||j.length>15000)){
    add(out,"p","Use a résumé of 30–50,000 characters and 1–20 job descriptions of 20–15,000 characters each.");return;
  }
  const matches=jobs.map((context,i)=>{
    const title=context.split(/\n/)[0].trim().slice(0,180);
    return matchJob(resume,{sourceId:String(i),title,context,url:null,sourceDate:"",sourceKind:"job"});
  }).sort((a,b)=>b.score-a.score);
  add(out,"h2","Job matches");
  add(out,"p","Ranked by visible skill, role-title and stated experience overlap. Not a hiring prediction.");
  for(const j of matches){
    const card=document.createElement("article");out.append(card);add(card,"h3",j.title);
    add(card,"p",j.classification);
    add(card,"p","Named skill overlap: "+(j.skillOverlap===null?"Not enough information":j.skillOverlap+"% of recognized job skills"));
    add(card,"p","Matching skills: "+(j.matches.join(", ")||"None detected"));
    add(card,"p","Skills not detected in résumé: "+(j.missing.join(", ")||"None detected"));
    add(card,"p","Experience: "+(j.candidateExperience||"Not explicitly stated")+" / job: "+(j.requiredExperience||"Not explicitly stated"));
    add(card,"p",j.experienceComparison);
    add(card,"p","Company: "+(j.company||"Not stated")+" · Location: "+(j.location||"Not stated")+" · Pay: "+(j.salary||"Not stated"));
  }
});
element("summary-form").addEventListener("submit",e=>{
  e.preventDefault();const out=result("summary-result"), text=value("email");
  if(text.length<10||text.length>24000){add(out,"p","Paste an email containing 10–24,000 characters.");return;}
  const summary=summarizeEmail(text,value("subject"));
  add(out,"h2","Email summary");
  list(out,"Key points",summary.bullets);list(out,"Possible actions",summary.actionLines);list(out,"Dates and times",summary.dateLines);
  add(out,"p",summary.note);
});
element("draft-form").addEventListener("submit",e=>{
  e.preventDefault();const out=result("draft-result");
  const role=value("role"),company=value("company"),name=value("name"),experience=value("experience");
  if(!role||!company||experience.length<10||role.length>150||company.length>150||name.length>120||experience.length>3000){add(out,"p","Enter a real role, company, and relevant experience.");return;}
  const subject="Interest in "+role+" at "+company;
  const body=(name?"Hello "+name+",":"Hello,")+"\n\nI am writing to express my interest in the "+role+" opportunity at "+company+".\n\n"+experience+"\n\nI would appreciate the opportunity to discuss how my background aligns with the role. Thank you for your time and consideration.\n\nBest regards,\n[Your name]";
  add(out,"h2","Your draft");add(out,"h3","Subject");add(out,"p",subject);add(out,"h3","Message");add(out,"pre",body);
  add(out,"p","Review and add your name before sending.");
  const copy=add(out,"button","Copy draft") as HTMLButtonElement;copy.type="button";
  const status=add(out,"p","");
  copy.addEventListener("click",async()=>{
    try{await navigator.clipboard.writeText("Subject: "+subject+"\n\n"+body);status.textContent="Draft copied.";}
    catch{status.textContent="Clipboard access unavailable. Select and copy the displayed text manually.";}
  });
});
