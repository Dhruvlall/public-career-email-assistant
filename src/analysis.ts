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



export type RecommendedRole = { title:string; basis:"Résumé title"|"Skill-based suggestion"|"Your preference"; evidence:string[] };
type RoleFamily={title:string;intern:string;skills:string[];signals?:RegExp;minimum?:number};
const ROLE_FAMILIES:RoleFamily[]=[
  {title:"Software Engineer",intern:"Software Engineering Intern",skills:["Python","Java","JavaScript","TypeScript","C++","C#","React","Node.js","REST APIs","Git","Spring Boot","Django","Flask"],signals:/\b(?:software engineering|software development|computer science|computer engineering|full[- ]stack|web development)\b/i,minimum:2},
  {title:"Frontend Developer",intern:"Frontend Developer Intern",skills:["JavaScript","TypeScript","React","UX design"],signals:/\b(?:front[- ]end|frontend development)\b/i,minimum:2},
  {title:"Backend Developer",intern:"Backend Developer Intern",skills:["Node.js","Python","Java","SQL","REST APIs","Django","Flask","Spring Boot","PostgreSQL"],signals:/\b(?:back[- ]end|backend development)\b/i,minimum:3},
  {title:"Data Scientist",intern:"Data Science Intern",skills:["Data science","Python","Machine learning","Data analysis","Pandas","NumPy","Scikit-learn","SQL","Research"],signals:/\bdata science\b/i,minimum:3},
  {title:"Machine Learning Engineer",intern:"Machine Learning Intern",skills:["Machine learning","Deep learning","Artificial intelligence","TensorFlow","PyTorch","Scikit-learn","Python"],signals:/\b(?:machine learning|deep learning|artificial intelligence)\b/i,minimum:2},
  {title:"Data Analyst",intern:"Data Analyst Intern",skills:["Data analysis","SQL","Excel","Power BI","Tableau","Pandas"],signals:/\b(?:data analys[ti]s?|business intelligence|reporting analytics)\b/i,minimum:2},
  {title:"Data Engineer",intern:"Data Engineering Intern",skills:["Data engineering","ETL","Spark","Hadoop","SQL","Python","PostgreSQL"],signals:/\b(?:data engineering|data pipelines|etl)\b/i,minimum:2},
  {title:"DevOps Engineer",intern:"DevOps Intern",skills:["Docker","Kubernetes","CI/CD","Terraform","Linux","AWS","Azure","Google Cloud"],signals:/\b(?:devops|site reliability|cloud infrastructure)\b/i,minimum:3},
  {title:"Cloud Solutions Architect",intern:"Cloud Engineering Intern",skills:["Cloud architecture","AWS","Azure","Google Cloud","Terraform","Kubernetes","IT operations"],signals:/\b(?:cloud (?:solutions? )?architect|cloud architecture)\b/i,minimum:3},
  {title:"IT Infrastructure Manager",intern:"IT Infrastructure Intern",skills:["IT operations","Networking","ITIL","ServiceNow","Azure","AWS","Linux","Team leadership"],signals:/\b(?:it infrastructure|it operations|technology infrastructure|infrastructure services)\b/i,minimum:3},
  {title:"IT Support Specialist",intern:"IT Support Intern",skills:["IT support","Networking","Microsoft 365","Linux","ITIL","ServiceNow"],signals:/\b(?:help desk|service desk|technical support|it support)\b/i,minimum:2},
  {title:"Cybersecurity Analyst",intern:"Cybersecurity Intern",skills:["Cybersecurity","Networking","Linux"],signals:/\b(?:cybersecurity|cyber security|information security|security operations)\b/i,minimum:2},
  {title:"Project Manager",intern:"Project Management Intern",skills:["Project management","Agile","Stakeholder management","Team leadership","Budget management"],signals:/\b(?:project management|program management|pmp|scrum master)\b/i,minimum:2},
  {title:"Quality Assurance Engineer",intern:"Quality Assurance Intern",skills:["Quality assurance","Java","Python","CI/CD"],signals:/\b(?:quality assurance|software testing|test automation)\b/i,minimum:2},
  {title:"Financial Analyst",intern:"Finance Intern",skills:["Financial analysis","Financial reporting","Accounting","Excel","Budget management"],signals:/\b(?:financial analysis|financial planning|finance analyst)\b/i,minimum:2},
  {title:"Accountant",intern:"Accounting Intern",skills:["Accounting","Audit","Financial reporting","Excel"],signals:/\b(?:accounting|bookkeeping|accounts payable)\b/i,minimum:2},
  {title:"Digital Marketing Specialist",intern:"Digital Marketing Intern",skills:["Marketing","SEO","Content writing","Graphic design","Data analysis"],signals:/\b(?:digital marketing|search engine optimization|social media marketing)\b/i,minimum:2},
  {title:"Business Development Executive",intern:"Business Development Intern",skills:["Sales","Customer service","Salesforce","Communication"],signals:/\b(?:business development|account management|sales development|sales representative)\b/i,minimum:2},
  {title:"UX Designer",intern:"UX Design Intern",skills:["UX design","Graphic design","Research"],signals:/\b(?:ui\/ux|user experience|product design)\b/i,minimum:2},
  {title:"Graphic Designer",intern:"Graphic Design Intern",skills:["Graphic design","UX design","Marketing"],signals:/\b(?:graphic design|visual design|brand design)\b/i,minimum:2},
  {title:"Operations Manager",intern:"Operations Intern",skills:["Operations management","Supply chain","Team leadership","Project management"],signals:/\b(?:operations management|supply chain|procurement|logistics)\b/i,minimum:2},
  {title:"Human Resources Specialist",intern:"Human Resources Intern",skills:["Human resources","Team leadership","Communication"],signals:/\b(?:human resources|hr management|talent acquisition|recruitment)\b/i,minimum:2},
  {title:"Customer Support Specialist",intern:"Customer Support Intern",skills:["Customer service","Communication","Salesforce","IT support"],signals:/\b(?:customer support|customer service|customer success)\b/i,minimum:2},
  {title:"Technical Writer",intern:"Technical Writing Intern",skills:["Technical writing","Content writing","Communication"],signals:/\b(?:technical writing|documentation specialist)\b/i,minimum:2},
  {title:"Research Assistant",intern:"Research Intern",skills:["Research","Data analysis","Teaching"],signals:/\b(?:research assistant|research methods|research project)\b/i,minimum:2}
];
const ROLE_WORD=/\b(?:engineer|developer|analyst|scientist|architect|manager|director|consultant|specialist|coordinator|executive|officer|associate|assistant|designer|administrator|auditor|technician|researcher|professor|teacher|accountant|nurse|intern|supervisor|head|lead|advisor|strategist|representative|recruiter|writer|editor|planner|controller|programmer|operator|trainer|counsellor|counselor|technologist|leader|vice president|vp|svp|avp|chief|product owner|scrum master|software development engineer|sde|ceo|cto|cio|cfo)\b/i;
const NON_TITLE=/\b(?:responsible for|responsibilities|worked on|working with|implemented|developed|managed|led a|supported|delivered|achieved|collaborated|assisted|demonstrated|experience in|years of|proficient in|currently pursuing|pursuing|seeking a|looking for|proven track|knowledge of|certified in|certification|certificate|project description|sample project|team of|contact|email|phone|references|highly motivated)\b/i;
const CONTACT=/@|https?:|www\.|\b\d{6,}\b|[+]\d[\d ()-]{7,}/i;
const SECTION=/^(?:professional |work |career |employment |relevant )?(?:experience|history|summary|profile|objective|skills|education|achievements|certifications|projects|awards|interests|references|contact|qualifications)(?:\s*:)?$/i;
function titleKey(title:string){return title.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();}
function cleanTitle(value:string):string|null{
  let line=value.trim().replace(/^[•●▪*–—-]\s*/,"").replace(/^(?:current job title|job title|designation|position|current role|role|professional title|headline)\s*:\s*/i,"");
  line=line.replace(/^(?:former|previous|current)\s+/i,"").replace(/\s+(?:at|with|@|using|specializing in|focused on)\s+.+$/i,"").replace(/\s*\([^)]*(?:\b(?:19|20)\d{2}\b|present|current)[^)]*\)\s*$/i,"");
  line=line.replace(/\s+(?:[-–—]\s*)?(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)?\s*(?:19|20)\d{2}\b.*$/i,"").trim();
  // A title may include a domain after a dash. Strip clearly identifiable company suffixes only.
  line=line.replace(/\s+[-–—]\s+[^-–—]*(?:Ltd\.?|Limited|Inc\.?|Corp\.?|Corporation|LLC|Pvt\.?|Technologies|Solutions Private)\s*$/i,"").trim();
  if(/^(?:technical |key |core |professional )?(?:skills|experience|responsibilities|education|certifications|projects|summary|objective)\s*:/i.test(line))return null;
  if(line.length<3||line.length>100||line.split(/\s+/).length>11||CONTACT.test(line)||SECTION.test(line)||NON_TITLE.test(line)||!ROLE_WORD.test(line)||/[!?;]|\.{2,}/.test(line))return null;
  // Avoid headings ending in a generic plural role or activity.
  if(/\b(?:skills|experience|duties|responsibilities|certification|coursework|projects|summary|profile|team members)\s*$/i.test(line))return null;
  return line.replace(/\s+/g," ").replace(/[-–—,: ]+$/,"").trim();
}
function declaredTitles(resume:string):string[]{
  const out:string[]=[];
  for(const raw of resume.slice(0,RESUME_MAX).split(/\r?\n/).slice(0,500)){
    for(const part of raw.split(/\s{3,}|\s*\|\s*/)){
      const title=cleanTitle(part);
      if(title&&!out.some(t=>titleKey(t)===titleKey(title)))out.push(title);
      if(out.length>=12)return out;
    }
  }
  return out;
}
/** Local, evidence-based role recommendations; no job listings or personal identifiers invented. */
export function recommendLinkedInRoles(resume:string,preferredRole=""){
  const text=resume.slice(0,RESUME_MAX),skills=extractSkills(text),titles=declaredTitles(text);
  const explicitExperience=statedExperience(text);
  const student=/\b(?:student|undergraduate|fresher|b\.?\s*tech|bachelor(?:s|'s)? of (?:technology|engineering)|currently pursuing|seeking an internship)\b/i.test(text)&&!titles.some(t=>!/\b(?:intern|student|trainee|volunteer|assistant)\b/i.test(t))&&!(explicitExperience&&explicitExperience.years>=2);
  const seniorLeader=titles.some(t=>/\b(?:director|head|vice president|vp|svp|avp|chief|cio|cto|cfo|ceo|senior manager)\b/i.test(t))||Boolean(explicitExperience&&explicitExperience.years>=12&&/\b(?:senior|leadership|management|executive)\b/i.test(text)&&skills.some(x=>["Team leadership","Project management","IT operations","Operations management"].includes(x)));
  const roles:RecommendedRole[]=[];
  const push=(role:RecommendedRole)=>{if(role.title.trim()&&!roles.some(x=>titleKey(x.title)===titleKey(role.title)))roles.push(role);};
  const requested=preferredRole.trim().replace(/\s+/g," ").slice(0,100);
  if(requested&&!CONTACT.test(requested))push({title:requested,basis:"Your preference",evidence:[]});
  for(const title of titles.slice(0,4))push({title,basis:"Résumé title",evidence:[title]});
  const families=ROLE_FAMILIES.map(f=>{
    const matching=f.skills.filter(skill=>skills.includes(skill));
    const signal=Boolean(f.signals?.test(text));
    return {f,matching,signal,score:matching.length*2+(signal?5:0)};
  }).filter(({f,matching,signal})=>matching.length>=(f.minimum??2)||(signal&&matching.length>0))
    .sort((a,b)=>b.score-a.score);
  for(const {f,matching} of families){
    if(roles.length>=6)break;
    if(seniorLeader&&!/\b(?:manager|architect|director|head)\b/i.test(f.title))continue;
    push({title:student?f.intern:f.title,basis:"Skill-based suggestion",evidence:matching.slice(0,5)});
  }
  if(!roles.length&&skills.length)push({title:skills.slice(0,2).join(" "),basis:"Skill-based suggestion",evidence:skills.slice(0,2)});
  return {skills,roles:roles.slice(0,6),experience:explicitExperience?.label??null};
}
/** Open LinkedIn's own live search, not a scraped or fabricated listing. */
export function linkedinJobSearchUrl(role:string,location=""){
  const keys=role.trim().replace(/\s+[-–—]\s+/g," ").slice(0,100),place=location.trim().slice(0,100);
  if(!keys||CONTACT.test(keys)||(place&&CONTACT.test(place)))return null;
  const url=new URL("https://www.linkedin.com/jobs/search/");
  url.searchParams.set("keywords",keys);
  if(place&&!CONTACT.test(place))url.searchParams.set("location",place);
  return url.href;
}

/** Experience filters use indexed wording, not a verified LinkedIn seniority field. */
export const JOB_EXPERIENCE_FILTERS = [
  {id:"any",label:"Any experience",terms:[]},
  {id:"internship",label:"Internship / fresher",terms:["internship","intern","fresher","trainee","graduate","no experience"]},
  {id:"0-2",label:"0–2 years",terms:["0-2 years","0 to 2 years","1 year","2 years","entry level","fresher","junior"]},
  {id:"3-5",label:"3–5 years",terms:["3-5 years","3 to 5 years","3 years","4 years","5 years"]},
  {id:"6-10",label:"6–10 years",terms:["6-10 years","6 to 10 years","6 years","7 years","8 years","9 years","10 years"]},
  {id:"10-plus",label:"10+ years",terms:["10+ years","10 years","11 years","12 years","15 years","20 years","25 years"]}
] as const;

export function buildLinkedInJobSearch(role:string,location="",experience="any"){
  const url=linkedinJobSearchUrl(role,location);
  const filter=JOB_EXPERIENCE_FILTERS.find(item=>item.id===experience);
  if(!url||!filter)return null;
  const terms=new URL(url).searchParams;
  const keywords=terms.get("keywords")??"";
  const place=terms.get("location")??"";
  const base=[keywords,place].filter(Boolean).join(" ");
  // Keep the engine's LinkedIn-only URL restriction and add phrase alternatives.
  const query=filter.terms.length?base+" ("+filter.terms.map(term=>'"'+term+'"').join(" OR ")+")":base;
  return {url,query,role:keywords,location:place,experience:filter.id,experienceLabel:filter.label};
}
