import { matchJob, recommendLinkedInRoles, linkedinJobSearchUrl, JOB_EXPERIENCE_FILTERS, buildLinkedInJobSearch } from "./analysis.js";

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
    uploadStatus.textContent=(limited?"Text shortened at the extraction limit. ":"")+"Résumé extracted. Select Find LinkedIn jobs to display matching postings.";renderJobSearches();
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


// The search frame has an opaque origin. Accept only bounded layout updates
// from the current frame's exact window; no data or actions other than sizing.
window.addEventListener("message",event=>{
  const frame=document.querySelector<HTMLIFrameElement>("iframe.job-search-frame");
  if(!frame||event.source!==frame.contentWindow||event.origin!=="null")return;
  const data=event.data;
  if(!data||typeof data!=="object"||data.type!=="job-results-height"||typeof data.height!=="number"||!Number.isFinite(data.height))return;
  frame.style.height=Math.min(2600,Math.max(160,Math.ceil(data.height)))+"px";
});
const embeddedSearchEnabled=document.querySelector('meta[name="job-search-enabled"]')?.getAttribute("content")==="true";
function renderJobSearches(showValidation=false,startSearch=false):string|null{
  const resume=value("resume"),preferred=value("preferred-role"),location=value("job-location"),experience=element<HTMLSelectElement>("job-experience").value;
  if(resume.length<30||resume.length>50000){
    if(showValidation)add(result("match-result"),"p","Upload a readable résumé or paste at least 30 characters of résumé text. No job descriptions are required.");
    else clear("match-result");
    return null;
  }
  const out=result("match-result");
  if((preferred&&!linkedinJobSearchUrl(preferred,location))||(!preferred&&location&&!linkedinJobSearchUrl("Job",location))){add(out,"p","Use a role title and city or region, not an email address, phone number or link.");return null;}
  const profile=recommendLinkedInRoles(resume,preferred);
  const valid=profile.roles.flatMap(role=>{const url=linkedinJobSearchUrl(role.title,location);return url?[{...role,url}]:[];});
  add(out,"h2","LinkedIn job finder");
  const details=add(out,"div","");details.className="job-profile";
  add(details,"strong","Your résumé profile");
  if(profile.experience)add(details,"p","Stated experience: "+profile.experience);
  if(profile.skills.length){
    const chips=add(details,"div","");chips.className="job-skills";
    for(const skill of profile.skills.slice(0,24))add(chips,"span",skill).className="job-skill";
    if(profile.skills.length>24)add(chips,"span","+"+(profile.skills.length-24)+" more").className="job-skill";
  }else add(details,"p","No recognized skill names; suggestions use role titles found in the résumé.");
  if(!valid.length){add(out,"p","No clear job title or role-specific skills were detected. Enter a preferred job title above and try again.");return null;}
  const panel=add(out,"section","");panel.className="job-search-panel";
  const top=add(panel,"div","");top.className="job-search-top";
  const heading=add(top,"h3","Matching LinkedIn postings");
  const liveLink=add(top,"a","Open live search ↗") as HTMLAnchorElement;
  liveLink.className="live-search";liveLink.href=valid[0].url;liveLink.target="_blank";liveLink.rel="noopener noreferrer";
  const filters=add(panel,"form","") as HTMLFormElement;filters.className="job-filterbar";filters.setAttribute("aria-label","Filter LinkedIn job postings");filters.autocomplete="off";
  function field(label:string,id:string,tag:"input"|"select"){
    const wrap=add(filters,"div","");
    const lab=add(wrap,"label",label) as HTMLLabelElement;lab.htmlFor=id;
    const input=document.createElement(tag);input.id=id;wrap.append(input);return input;
  }
  const filterRole=field("Job role","result-role-filter","input") as HTMLInputElement;
  filterRole.maxLength=100;filterRole.required=true;filterRole.placeholder="e.g. ServiceNow Developer";filterRole.value=valid[0].title;
  const choices=document.createElement("datalist");choices.id="result-role-suggestions";
  for(const role of valid){const option=document.createElement("option");option.value=role.title;choices.append(option);}
  filters.append(choices);filterRole.setAttribute("list",choices.id);
  const filterLocation=field("Location","result-location-filter","input") as HTMLInputElement;
  filterLocation.maxLength=100;filterLocation.placeholder="Any city or region";filterLocation.value=location;
  const filterExperience=field("Experience","result-experience-filter","select") as HTMLSelectElement;
  for(const item of JOB_EXPERIENCE_FILTERS){const option=document.createElement("option");option.value=item.id;option.textContent=item.label;filterExperience.append(option);}
  filterExperience.value=experience;
  const actions=add(filters,"div","");actions.className="job-filter-actions";
  const resetFilters=add(actions,"button","Reset filters") as HTMLButtonElement;resetFilters.type="button";resetFilters.className="secondary";
  const applyFilters=add(actions,"button","Apply filters") as HTMLButtonElement;applyFilters.type="submit";
  const error=add(panel,"p","");error.className="job-filter-status";error.setAttribute("role","status");
  const summary=add(panel,"div","");summary.className="job-filter-summary";summary.setAttribute("aria-label","Applied filters");
  const instructions=add(panel,"p",embeddedSearchEnabled?"Choose filters and apply them, or select a recommended role.":"Embedded listings are not yet configured. You can still open the live LinkedIn search above.");
  instructions.className="subtle";
  const show=()=>{
    const search=buildLinkedInJobSearch(filterRole.value,filterLocation.value,filterExperience.value);
    if(!search){
      error.textContent="Enter a job title and an optional city or region, not a contact detail or link.";
      return;
    }
    error.textContent="";
    element<HTMLInputElement>("preferred-role").value=search.role;
    element<HTMLInputElement>("job-location").value=search.location;
    element<HTMLSelectElement>("job-experience").value=search.experience;
    heading.textContent="Matching LinkedIn postings · "+search.role;
    liveLink.href=search.url;
    summary.replaceChildren();
    for(const label of [search.role,search.location||"Any location",search.experienceLabel])add(summary,"span",label).className="job-skill";
    panel.querySelector("iframe")?.remove();
    if(!embeddedSearchEnabled){instructions.textContent="Embedded listings are unavailable until the search engine is configured. Use the live LinkedIn link above.";return;}
    instructions.textContent=search.experience==="any"?"Google-indexed listings · Check availability and requirements on LinkedIn. Ads may appear.":"Experience filters use indexed wording, not verified requirements. Check the original posting; ads may appear. The live LinkedIn link opens the role and location.";
    // The query uses only user-selected role/location and public filter keywords.
    const frame=document.createElement("iframe");
    frame.className="job-search-frame";
    frame.title="LinkedIn job postings for "+search.role;
    frame.sandbox.add("allow-scripts","allow-popups","allow-popups-to-escape-sandbox");
    frame.referrerPolicy="no-referrer";
    frame.src="/job-search-results?"+new URLSearchParams({q:search.query});
    panel.append(frame);
  };
  filters.addEventListener("submit",e=>{e.preventDefault();show();});
  resetFilters.addEventListener("click",()=>{filterRole.value=valid[0].title;filterLocation.value="";filterExperience.value="any";show();});
  add(out,"h3","Recommended roles");
  const grid=add(out,"div","");grid.className="job-role-grid";
  for(const [index,role] of valid.entries()){
    const card=add(grid,"article","");
    add(card,"p",index===0?"Top suggested search · "+role.basis:role.basis).className="basis";
    add(card,"h3",role.title);
    if(role.basis==="Résumé title")add(card,"p","Role title detected in the uploaded résumé.").className="subtle";
    else if(role.basis==="Skill-based suggestion")add(card,"p","Relevant skills: "+(role.evidence.join(", ")||"based on available résumé text")).className="subtle";
    else add(card,"p","Your requested job search.").className="subtle";
    if(embeddedSearchEnabled){
      const button=add(card,"button","Show matching jobs") as HTMLButtonElement;
      button.type="button";button.addEventListener("click",()=>{filterRole.value=role.title;show();panel.scrollIntoView({block:"start",behavior:"smooth"});});
    }else{
      const link=add(card,"a","View live jobs on LinkedIn ↗") as HTMLAnchorElement;
      link.href=role.url;link.target="_blank";link.rel="noopener noreferrer";link.className="button";
    }
  }
  if(startSearch)show();
  return valid[0].url;
}
for(const id of ["resume","preferred-role","job-location","job-experience"]){element(id).addEventListener("change",()=>renderJobSearches());}
element("match-form").addEventListener("submit",e=>{
  e.preventDefault();
  renderJobSearches(true,true);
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
