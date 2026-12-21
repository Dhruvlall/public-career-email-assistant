import {test} from "node:test";
import assert from "node:assert/strict";
import {extractAlert, extractPdf, extractSkills, htmlToText, rankJobs, summarizeEmail} from "../dist/career.js";

function makePdf(text) {
  // A synthetic, text-only PDF with valid cross-reference offsets.
  const stream="BT /F1 12 Tf 72 700 Td ("+text.replace(/[\\()]/g,"\\$&")+") Tj ET";
  const objects=[
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length "+Buffer.byteLength(stream)+" >>\nstream\n"+stream+"\nendstream"
  ];
  let pdf="%PDF-1.4\n";const offsets=[0];
  for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+" 0 obj\n"+objects[i]+"\nendobj\n";}
  const start=Buffer.byteLength(pdf);
  pdf+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n";
  return Buffer.from(pdf);
}
test("actual PDF extraction preserves candidate's senior experience and skills",async()=>{
  const result=await extractPdf(makePdf("Senior professional with 25+ years of IT experience. Python SQL AWS Azure project management."));
  assert.match(result.text,/25\+ years of IT experience/);
  assert.match(result.text,/Python SQL AWS Azure/);
  assert.equal(result.limited,false);
  await assert.rejects(()=>extractPdf(Buffer.from("not a pdf")));
});
test("email summary is extractive, retains dates and action requests, strips unsafe HTML",()=>{
  const html='<html><head><style>hidden</style></head><body><p>Interview is scheduled for December 22 at 10:00 am.</p><p>Please confirm your attendance by December 21.</p><script>doNotInclude()</script><p>Unsubscribe from alerts.</p></body></html>';
  const text=htmlToText(html);
  assert.doesNotMatch(text,/doNotInclude|hidden/);
  const summary=summarizeEmail(text,"Interview");
  assert.ok(summary.bullets.some(s=>s.includes("Interview is scheduled")));
  assert.ok(summary.actionLines.some(s=>s.includes("Please confirm")));
  assert.ok(summary.dateLines.some(s=>s.includes("December 22")));
  assert.ok(!summary.bullets.some(s=>s.includes("Unsubscribe")));
});
test("actual candidate experience, named skill overlap and verified job URL evidence",()=>{
  const resume="Senior IT professional with 25+ years of IT experience. Python, SQL, AWS, Azure, project management. Led technology teams.";
  const html='<a href="https://www.linkedin.com/comm/jobs/view/senior-engineer-123456?trk=tracking">Senior Cloud Engineer</a><div>Company: Example Co</div><div>Location: Delhi</div><div>Minimum 10 years of experience. Python, SQL, AWS, Azure.</div><a href="https://www.linkedin.com/jobs/view/222222">Junior Designer</a><div>Figma and graphic design.</div><a href="https://linkedin.com.evil.example/jobs/view/999999">Fake</a>';
  const jobs=extractAlert({id:"message1",subject:"Jobs for you",text:"",html,date:"Dec 21"});
  assert.equal(jobs.length,2);
  assert.equal(jobs[0].url,"https://www.linkedin.com/jobs/view/123456/");
  assert.equal(jobs[0].title,"Senior Cloud Engineer");
  assert.doesNotMatch(jobs[0].context,/Junior Designer|Figma/);
  const ranked=rankJobs(resume,jobs);
  assert.equal(ranked[0].title,"Senior Cloud Engineer");
  assert.equal(ranked[0].classification,"Strong visible skill overlap");
  assert.match(ranked[0].candidateExperience,/25\+/);
  assert.match(ranked[0].requiredExperience,/10 years/);
  assert.equal(ranked[0].company,"Example Co");
  assert.equal(ranked[0].location,"Delhi");
  assert.equal(ranked[0].salary,null);
  assert.equal(rankJobs(resume,extractAlert({id:"m2",subject:"Weekly jobs",text:"Interesting new opportunities.",html:"",date:""}))[0].classification,"Insufficient information");
  assert.ok(!extractSkills("JavaScript").includes("Java"));
});
