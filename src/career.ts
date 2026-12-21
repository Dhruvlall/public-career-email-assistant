import { spawn } from "node:child_process";

export const RESUME_MAX = 50000;
export const PDF_MAX = 4 * 1024 * 1024;
const STOP = new Set("a an and are as at be been but by can could did do does for from had has have how i if in into is it its may me my of on or our please so than that the their them then there these they this to up us was we were what when where which who will with would you your".split(" "));

function decodeEntities(value: string) {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", bull: "•" };
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (raw, code: string) => {
    const lower = code.toLowerCase();
    if (!lower.startsWith("#")) return named[lower] ?? raw;
    const n = lower.startsWith("#x") ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
    return Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : " ";
  });
}

export function htmlToText(html: string) {
  return decodeEntities(html.slice(0, 300000)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(?:script|style|head|noscript|svg)\b[^>]*>[\s\S]*?<\/\s*(?:script|style|head|noscript|svg)\s*>/gi, " ")
    .replace(/<(?:br|hr)\b[^>]*>|<\/(?:p|div|tr|td|th|li|h[1-6]|table|section|article|a)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " "))
    .replace(/[\t\u00a0 ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const words = (value: string) => (value.toLowerCase().match(/[a-z][a-z0-9+#.-]{1,}/g) ?? []).filter(w => !STOP.has(w));
const boilerplate = /^(?:unsubscribe|manage (?:your )?(?:preferences|alerts)|view in browser|privacy policy|copyright|all rights reserved|this email was intended for|linkedin corporation|sent from my|see all jobs|show more|view all jobs|download the app)\b/i;

export function summarizeEmail(body: string, subject = "", limit = 4) {
  const clean = body.replace(/\r/g, "").replace(/\u0000/g, "").slice(0, 24000);
  let segments = clean.split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map(s => s.replace(/\s+/g, " ").trim())
    .filter(s => s.length >= 15 && !boilerplate.test(s) && !/^https?:\/\/\S+$/.test(s))
    .slice(0, 160);
  segments = [...new Set(segments)];
  if (!segments.length) return { bullets: [], actionLines: [], dateLines: [], note: "Not enough readable text to summarize." };
  const sets = segments.map(s => new Set(words(s)));
  const subjectWords = new Set(words(subject));
  const frequency = new Map<string, number>();
  for (const set of sets) for (const w of set) frequency.set(w, (frequency.get(w) ?? 0) + 1);
  // A bounded extractive NLP ranker. It selects evidence sentences rather than generating claims.
  const ranked = segments.map((sentence, index) => {
    const terms = [...sets[index]];
    const subjectScore = terms.filter(w => subjectWords.has(w)).length;
    const centrality = terms.reduce((total, w) => total + Math.log1p(frequency.get(w) ?? 0), 0) / Math.sqrt(Math.max(1, terms.length));
    const action = /\b(?:please|action required|deadline|due by|reply|respond|confirm|submit|schedule|interview|register|apply by)\b/i.test(sentence);
    return { index, sentence, score: centrality + subjectScore * 1.4 + (action ? 1.25 : 0) + 1 / (index + 1) };
  }).sort((a,b)=>b.score-a.score);
  const chosen: typeof ranked = [];
  for (const item of ranked) {
    if (chosen.length >= limit) break;
    const terms = sets[item.index];
    const redundant = chosen.some(prev => {
      const other = sets[prev.index];
      const same = [...terms].filter(w => other.has(w)).length;
      return same / Math.max(1, Math.min(terms.size, other.size)) > .82;
    });
    if (!redundant) chosen.push(item);
  }
  const clip = (s: string) => s.length > 450 ? s.slice(0, 450) + "…" : s;
  return {
    bullets: chosen.sort((a,b)=>a.index-b.index).map(x=>clip(x.sentence)),
    actionLines: segments.filter(s=>/\b(?:please|action required|deadline|due by|reply by|respond by|confirm|submit|schedule|apply by)\b/i.test(s)).slice(0,4).map(clip),
    dateLines: segments.filter(s=>/\b(?:\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d{4}-\d{2}-\d{2}|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}|\d{1,2}:\d{2}\s*(?:am|pm)?)\b/i.test(s)).slice(0,3).map(clip),
    note: "Extractive summary: sentences selected from the supplied text; not a generative model. Review the original message."
  };
}

type Skill = { label: string; aliases: string[] };
const SKILLS: Skill[] = [
  ["Python","python"],["Java","java"],["JavaScript","javascript","js"],["TypeScript","typescript"],["C++","c++"],["C#","c#"],["SQL","sql"],["React","react","reactjs"],["Node.js","node.js","nodejs"],["Django","django"],["Flask","flask"],["Spring Boot","spring boot"],["REST APIs","rest api","restful","rest apis"],["Git","git","github","gitlab"],["Docker","docker"],["Kubernetes","kubernetes","k8s"],["AWS","aws","amazon web services"],["Azure","azure"],["Google Cloud","google cloud","gcp"],["Linux","linux"],["CI/CD","ci/cd","continuous integration","continuous delivery"],["Terraform","terraform"],["PostgreSQL","postgresql","postgres"],["MySQL","mysql"],["MongoDB","mongodb"],["Redis","redis"],["Data analysis","data analysis","data analytics"],["Data science","data science"],["Machine learning","machine learning","ml"],["Deep learning","deep learning"],["Artificial intelligence","artificial intelligence","ai"],["TensorFlow","tensorflow"],["PyTorch","pytorch"],["Pandas","pandas"],["NumPy","numpy"],["Scikit-learn","scikit-learn","sklearn"],["Power BI","power bi"],["Tableau","tableau"],["Excel","excel"],["Spark","apache spark","spark"],["Hadoop","hadoop"],["ETL","etl"],["Data engineering","data engineering"],["Cybersecurity","cybersecurity","cyber security","information security"],["Networking","networking","network administration"],["IT support","it support","technical support","help desk","service desk"],["Cloud architecture","cloud architecture","solutions architect","solution architect"],["IT operations","it operations","it infrastructure"],["Project management","project management","program management","pmp"],["Agile","agile","scrum"],["Stakeholder management","stakeholder management"],["Team leadership","team leadership","team management","people management"],["Budget management","budget management","budgeting"],["Financial analysis","financial analysis"],["Accounting","accounting","bookkeeping"],["Financial reporting","financial reporting"],["Audit","audit","auditing"],["Sales","sales","business development"],["Customer service","customer service","customer support"],["Marketing","marketing","digital marketing"],["SEO","seo","search engine optimization"],["Content writing","content writing","copywriting"],["Graphic design","graphic design","figma","adobe illustrator"],["UX design","ux design","user experience design","ui design"],["Supply chain","supply chain","logistics","procurement"],["Operations management","operations management"],["Human resources","human resources","hr management"],["Teaching","teaching","curriculum development"],["Clinical care","clinical care","patient care"],["Research","research","research methods"],["Quality assurance","quality assurance","software testing","qa"],["SAP","sap"],["Oracle","oracle"],["ServiceNow","servicenow"],["Salesforce","salesforce"],["Microsoft 365","microsoft 365","office 365"],["ERP","erp","enterprise resource planning"],["ITIL","itil"],["Technical writing","technical writing"],["Communication","communication skills","written communication"]
].map(([label,...aliases])=>({label,aliases}));
const quoteRegex=(value:string)=>value.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&");
const hasAlias=(text:string, alias:string)=>new RegExp("(^|[^a-z0-9_])"+quoteRegex(alias)+"(?=$|[^a-z0-9_])","i").test(text);
export function extractSkills(value: string) { return SKILLS.filter(s=>s.aliases.some(a=>hasAlias(value,a))).map(s=>s.label); }

function statedExperience(text: string) {
  const match = text.match(/\b(\d{1,2})\s*(\+|plus)?\s*years?\s+(?:of\s+)?(?:(?:overall|total|professional|work|industry|IT|relevant)\s+){0,3}experience\b/i);
  return match ? { years:Number(match[1]), label:match[0] } : null;
}
function requiredExperience(text: string) {
  const m = text.match(/\b(?:minimum(?: of)?\s+|at least\s+|requires?\s+)?(\d{1,2})(?:\s*(?:-|–|to)\s*\d{1,2}|\s*\+)?\s*years?\s+(?:of\s+)?(?:(?:relevant|professional|work|industry|prior)\s+){0,2}experience\b/i);
  return m ? { years:Number(m[1]), label:m[0] } : null;
}

export type JobEvidence = { sourceId: string; title: string; url: string | null; context: string; sourceDate: string; sourceKind:"job"|"alert" };
function linkedinUrl(raw: string) {
  try {
    const url = new URL(decodeEntities(raw.trim()));
    if (url.protocol !== "https:" || (url.hostname !== "linkedin.com" && !url.hostname.endsWith(".linkedin.com")) || url.username || url.password) return null;
    const id = url.pathname.match(/^\/(?:comm\/)?jobs\/view\/(?:[a-z0-9%_-]*-)?(\d{4,})\/?$/i)?.[1];
    return id ? "https://www.linkedin.com/jobs/view/" + id + "/" : null;
  } catch { return null; }
}
const genericTitle = /^(?:view(?: job| details)?|apply(?: now)?|see(?: job)?|learn more|open|job|jobs|easy apply|linkedin|see more|view on linkedin|view job details)$/i;
function compact(text: string) {
  return text.split(/\n+/).map(x=>x.trim()).filter(x=>x && !boilerplate.test(x) && !/^https?:\/\/\S+$/.test(x)).join("\n").slice(0,3200);
}

export function extractAlert(input: {id:string; subject:string; text:string; html:string; date:string}): JobEvidence[] {
  const seen = new Map<string, JobEvidence>();
  const html = input.html.slice(0, 300000).replace(/<!--[\s\S]*?-->/g,"").replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/\s*(?:script|style)\s*>/gi,"");
  const anchors = [...html.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi)].slice(0,500)
    .map(m=>({url:linkedinUrl(m[1]??m[2]??m[3]??""), title:htmlToText(m[4]).replace(/\s+/g," ").trim(), start:m.index??0}))
    .filter(a=>a.url);
  for (let i=0;i<anchors.length && seen.size<30;i++) {
    const a=anchors[i];
    const url=a.url!;
    const next=anchors.slice(i+1).find(x=>x.url!==url);
    const end=Math.min(next?.start??html.length,a.start+6000);
    const title=a.title.length>=3 && a.title.length<=180 && !genericTitle.test(a.title) ? a.title : "";
    const previous=seen.get(url);
    const context=compact(htmlToText(html.slice(a.start,end)));
    if (previous) {
      if (title && previous.title.startsWith("LinkedIn listing #")) previous.title=title;
      if (context.length>previous.context.length) previous.context=context;
    } else {
      seen.set(url,{sourceId:input.id,title:title||"LinkedIn listing #"+url.split("/").filter(Boolean).at(-1),url,context,sourceDate:input.date,sourceKind:"job"});
    }
  }
  // Plain-text link matches: no guessed company or title; the alert excerpt is the evidence.
  const plain=input.text.slice(0,24000);
  for (const match of plain.matchAll(/https:\/\/[^\s<>"']+/gi)) {
    if (seen.size>=30) break;
    const url=linkedinUrl(match[0].replace(/[),.;]+$/,""));
    if (!url || seen.has(url)) continue;
    const idx=match.index??0;
    const context=compact(plain.slice(Math.max(0,idx-320),Math.min(plain.length, idx+match[0].length+180)));
    seen.set(url,{sourceId:input.id,title:"LinkedIn listing #"+url.split("/").filter(Boolean).at(-1),url,context,sourceDate:input.date,sourceKind:"job"});
  }
  if (seen.size) return [...seen.values()];
  return [{sourceId:input.id,title:input.subject||"LinkedIn job alert",url:null,context:compact(plain||htmlToText(html)),sourceDate:input.date,sourceKind:"alert"}];
}

function labeledField(text:string,label:string) { const m=text.match(new RegExp("(?:^|\\n)\\s*"+label+"\\s*:\\s*([^\\n]{2,150})","i")); return m?.[1].trim()??null; }
export function matchJob(resume:string, job:JobEvidence) {
  const resumeSkills=extractSkills(resume);
  const evidence=job.title+"\n"+job.context;
  const jobSkills=extractSkills(evidence);
  const matches=jobSkills.filter(s=>resumeSkills.includes(s));
  const missing=jobSkills.filter(s=>!resumeSkills.includes(s));
  const experience=statedExperience(resume), requirement=requiredExperience(evidence);
  const skillOverlap=jobSkills.length ? Math.round(matches.length/jobSkills.length*100) : null;
  const titleWords=words(job.title).filter(w=>!["linkedin","listing","alert","job","jobs"].includes(w));
  const resumeWords=new Set(words(resume));
  const titleMatches=[...new Set(titleWords.filter(w=>resumeWords.has(w)))].slice(0,10);
  const hasDetails=job.sourceKind==="job" && (jobSkills.length>=2 || requirement!==null);
  const experienceGap=experience!==null&&requirement!==null&&experience.years<requirement.years;
  const classification=!hasDetails?"Insufficient information":experienceGap?"Experience requirement needs review":skillOverlap!==null&&skillOverlap>=65&&matches.length>=2?"Strong visible skill overlap":matches.length||titleMatches.length?"Partial visible overlap":"Limited visible overlap";
  const score=(hasDetails?30:0)+(skillOverlap??0)/2+Math.min(15,titleMatches.length*3)+(experience&&requirement&&experience.years>=requirement.years?10:0)-(experienceGap?25:0);
  return {
    ...job, matches, missing, titleMatches, skillOverlap, classification, score,
    candidateExperience:experience?.label??null,
    requiredExperience:requirement?.label??null,
    experienceComparison:requirement ? experience ? (experienceGap?"Explicit résumé experience is below the visible minimum; verify against the full posting.":"Explicit résumé experience meets this visible number; role relevance still needs review."):"Résumé does not explicitly state overall years; review employment history.":"Not stated explicitly in the alert.",
    company:labeledField(job.context,"company"),
    location:labeledField(job.context,"location"),
    salary:labeledField(job.context,"(?:salary|pay|compensation)"),
    note:"Job-alert evidence is not a full live posting. Only supplied text was compared; check original listing for responsibilities, seniority and application status."
  };
}
export function rankJobs(resume:string, jobs:JobEvidence[]) {
  const unique = new Map<string,JobEvidence>();
  for(const job of jobs) {
    const key=job.url??"alert:"+job.sourceId;
    const old=unique.get(key);
    if(!old||job.context.length>old.context.length) unique.set(key,job);
  }
  return [...unique.values()].map(job=>matchJob(resume,job)).sort((a,b)=>b.score-a.score);
}

export async function extractPdf(pdf:Uint8Array): Promise<{text:string; limited:boolean}> {
  if(!pdf.length || pdf.length>PDF_MAX || Buffer.from(pdf.subarray(0,5)).toString()!=="%PDF-") throw new Error("Expected PDF up to 4 MB");
  return await new Promise((resolve,reject)=>{
    const child=spawn("pdftotext",["-enc","UTF-8","-layout","-f","1","-l","30","-","-"],{stdio:["pipe","pipe","ignore"]});
    const chunks:Buffer[]=[];let size=0;let settled=false;
    const finish=(err?:Error,result?:{text:string;limited:boolean})=>{
      if(settled)return; settled=true;clearTimeout(timer);
      if(err)reject(err);else resolve(result!);
    };
    const timer=setTimeout(()=>{child.kill("SIGKILL");finish(new Error("PDF extraction timed out"));},10000);
    child.on("error",()=>finish(new Error("PDF extraction unavailable")));
    child.stdin.on("error",()=>{ /* the child may reject a malformed PDF early */ });
    child.stdout.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>250000){child.kill("SIGKILL");finish(new Error("PDF text exceeds safe extraction size; paste selected text instead"));}else chunks.push(chunk);});
    child.on("close",code=>{
      if(code!==0){finish(new Error("Could not extract PDF text"));return;}
      const value=Buffer.concat(chunks).toString("utf8").replace(/\0/g,"").trim();
      if(value.length<30){finish(new Error("No readable PDF text; paste text from a text-based or OCR-processed résumé"));return;}
      finish(undefined,{text:value.slice(0,RESUME_MAX),limited:value.length>RESUME_MAX});
    });
    child.stdin.end(pdf);
  });
}
