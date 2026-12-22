import { matchJob, recommendLinkedInRoles, linkedinJobSearchUrl } from "./analysis.js";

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
  if(name!=="summary")element(name+"-form").addEventListener("reset",()=>clear(name+"-result"));
}
if(location.hash==="#summary")choose("summary");
let uploadRevision=0;
const uploadStatus=element("upload-status");
const uploadButton=element<HTMLButtonElement>("load-resume");
const fileInput=element<HTMLInputElement>("resume-file");
const findJobs=element<HTMLButtonElement>("find-jobs");
element("match-form").addEventListener("reset",()=>{uploadRevision++;uploadStatus.textContent="PDF, DOCX or TXT · Up to 4 MB";uploadButton.disabled=false;findJobs.disabled=false;});
fileInput.addEventListener("change",()=>{uploadRevision++;uploadStatus.textContent="";uploadButton.disabled=false;if(fileInput.files?.length){element<HTMLTextAreaElement>("resume").value="";clear("match-result");uploadButton.click();}});
uploadButton.addEventListener("click",async()=>{
  const file=fileInput.files?.[0];
  if(!file||!file.size||file.size>4*1024*1024){findJobs.disabled=false;uploadStatus.textContent="Choose a PDF, DOCX or TXT file up to 4 MB.";return;}
  const current=++uploadRevision;uploadButton.disabled=true;findJobs.disabled=true;uploadStatus.textContent="Extracting text…";
  try{
    let text:string,limited=false;
    if(file.name.toLowerCase().endsWith(".txt")){text=await file.text();limited=text.length>50000;text=text.slice(0,50000);}
    else if(/\.(pdf|docx)$/i.test(file.name)){
      const response=await fetch("/api/resume-text",{method:"POST",headers:{"Content-Type":file.name.toLowerCase().endsWith(".docx")?"application/vnd.openxmlformats-officedocument.wordprocessingml.document":"application/pdf"},body:file,credentials:"omit",signal:AbortSignal.timeout(30000)});
      const data=await response.json();
      if(!response.ok||typeof data.text!=="string")throw new Error(typeof data.error==="string"?data.error:"Document extraction failed");
      text=data.text;limited=Boolean(data.limited);
    }else throw new Error("Supported formats are PDF, DOCX and TXT. Export other documents to PDF or paste their text.");
    if(text.trim().length<30)throw new Error("No readable résumé text. Try a text-based document or paste the text.");
    if(current!==uploadRevision)return;
    element<HTMLTextAreaElement>("resume").value=text.trim();clear("match-result");
    uploadStatus.textContent=(limited?"Text shortened at the extraction limit. ":"")+"Résumé extracted. Your suggested LinkedIn searches are ready.";renderJobSearches();
  }catch(error){if(current===uploadRevision)uploadStatus.textContent=error instanceof Error?error.message:"Document extraction failed.";}
  finally{if(current===uploadRevision){uploadButton.disabled=false;findJobs.disabled=false;}}
});
type Match=ReturnType<typeof matchJob>;
function renderMatch(out:HTMLElement,j:Match){
  const card=document.createElement("article");out.append(card);add(card,"h3",j.title);
  add(card,"p",j.classification);
  add(card,"p","Named skill overlap: "+(j.skillOverlap===null?"Not enough information":j.skillOverlap+"% of recognized job skills"));
  add(card,"p","Matching skills: "+(j.matches.join(", ")||"None detected"));
  add(card,"p","Skills not detected in résumé: "+(j.missing.join(", ")||"None detected"));
  add(card,"p","Experience: "+(j.candidateExperience||"Not explicitly stated")+" / job: "+(j.requiredExperience||"Not explicitly stated"));
  add(card,"p",j.experienceComparison);
  add(card,"p","Company: "+(j.company||"Not stated")+" · Location: "+(j.location||"Not stated")+" · Pay: "+(j.salary||"Not stated"));
}


function renderJobSearches(showValidation=false):string|null{
  const resume=value("resume"),preferred=value("preferred-role"),location=value("job-location");
  if(resume.length<30||resume.length>50000){
    if(showValidation)add(result("match-result"),"p","Upload a readable résumé or paste at least 30 characters of résumé text. No job descriptions are required.");
    else clear("match-result");
    return null;
  }
  const out=result("match-result");
  if((preferred&&!linkedinJobSearchUrl(preferred,location))||(!preferred&&location&&!linkedinJobSearchUrl("Job",location))){add(out,"p","Use a role title and city or region, not an email address, phone number or link.");return null;}
  const profile=recommendLinkedInRoles(resume,preferred);
  const valid=profile.roles.flatMap(role=>{const url=linkedinJobSearchUrl(role.title,location);return url?[{...role,url}]:[];});
  add(out,"h2","Suggested LinkedIn job searches");
  const details=add(out,"div","");details.className="job-profile";
  add(details,"strong","Your résumé profile");
  if(profile.experience)add(details,"p","Stated experience: "+profile.experience);
  if(profile.skills.length){
    const chips=add(details,"div","");chips.className="job-skills";
    for(const skill of profile.skills.slice(0,24))add(chips,"span",skill).className="job-skill";
    if(profile.skills.length>24)add(chips,"span","+"+(profile.skills.length-24)+" more").className="job-skill";
  }else add(details,"p","No recognized skill names; suggestions use role titles found in the résumé.");
  if(!valid.length){add(out,"p","No clear job title or role-specific skills were detected. Enter a preferred job title above and try again.");return null;}
  add(out,"p","Open any recommended search to see currently available jobs on LinkedIn. These are role recommendations, not a list of vacancies or a prediction of hiring eligibility.");
  const grid=add(out,"div","");grid.className="job-role-grid";
  for(const [index,role] of valid.entries()){
    const card=add(grid,"article","");
    add(card,"p",index===0?"Top suggested search · "+role.basis:role.basis).className="basis";
    add(card,"h3",role.title);
    if(role.basis==="Résumé title")add(card,"p","Role title detected in the uploaded résumé.").className="subtle";
    else if(role.basis==="Skill-based suggestion")add(card,"p","Relevant skills: "+(role.evidence.join(", ")||"based on available résumé text")).className="subtle";
    else add(card,"p","Your requested job search.").className="subtle";
    if(location)add(card,"p","Location: "+location).className="subtle";
    else add(card,"p","Location: LinkedIn's default / choose on LinkedIn").className="subtle";
    const link=add(card,"a","View live jobs on LinkedIn ↗") as HTMLAnchorElement;
    link.href=role.url;link.target="_blank";link.rel="noopener noreferrer";link.className="button";
  }
  return valid[0].url;
}
for(const id of ["resume","preferred-role","job-location"]){element(id).addEventListener("change",()=>renderJobSearches());}
element("match-form").addEventListener("submit",e=>{
  e.preventDefault();
  const url=renderJobSearches(true);
  if(url)window.open(url,"_blank","noopener,noreferrer");
});
element("compare-jobs").addEventListener("click",()=>{
  const out=result("match-result");
  const resume=value("resume"),raw=value("jobs");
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
  for(const j of matches)renderMatch(out,j);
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
