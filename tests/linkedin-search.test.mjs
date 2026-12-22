import {test} from "node:test";
import assert from "node:assert/strict";
import {recommendLinkedInRoles,linkedinJobSearchUrl} from "../dist/analysis.js";

test("senior résumé keeps its actual roles and prioritizes manager/architect suggestions",()=>{
  const resume="Alex Example\nalex@example.test\n+91 9999999999\nSenior Director - IT Infrastructure\nProfessional Experience\nIT Infrastructure Manager at Example Ltd\n20 years of IT experience\nSkills: IT operations, networking, cloud architecture, Azure, AWS, project management, ITIL, stakeholder management, team leadership";
  const profile=recommendLinkedInRoles(resume);
  assert.equal(profile.roles[0].title,"Senior Director - IT Infrastructure");
  assert.equal(profile.roles[1].title,"IT Infrastructure Manager");
  assert.ok(profile.roles.some(role=>role.title==="Cloud Solutions Architect"));
  assert.ok(!profile.roles.some(role=>/\b(?:intern|IT Support Specialist)\b/i.test(role.title)));
  assert.match(profile.experience,/20 years/);
  const url=new URL(linkedinJobSearchUrl(profile.roles[0].title,"Delhi, India"));
  assert.equal(url.hostname,"www.linkedin.com");
  assert.equal(url.pathname,"/jobs/search/");
  assert.equal(url.searchParams.get("keywords"),"Senior Director IT Infrastructure");
  assert.equal(url.searchParams.get("location"),"Delhi, India");
  assert.doesNotMatch(url.href,/Alex|example\.test|9999999999|Example\+Ltd/);
});
test("student data-science résumé finds relevant internship searches without job-description input",()=>{
  const resume="Sample Student\nstudent@example.test\nEducation: B.Tech Computer Science (Data Science)\nFirst-year undergraduate student\nProjects\nBuilt a sentiment classifier with Python, Pandas, Scikit-learn, machine learning and SQL.\nSkills: Python, Pandas, NumPy, machine learning, data science, SQL";
  const profile=recommendLinkedInRoles(resume);
  assert.equal(profile.roles[0].title,"Data Science Intern");
  assert.ok(profile.roles.some(role=>role.title==="Machine Learning Intern"));
  assert.ok(profile.skills.includes("Python"));
  assert.ok(profile.roles.every(role=>role.title.endsWith("Intern")));
});
test("non-technical role extraction and an optional user preference are supported",()=>{
  const resume="Casey Sample\nFormer Clinical Research Coordinator at Example Organization\nResearch methods, patient care, documentation, clinical care.\n2 years of work experience";
  assert.equal(recommendLinkedInRoles(resume).roles[0].title,"Clinical Research Coordinator");
  assert.equal(recommendLinkedInRoles(resume,"Clinical Data Analyst").roles[0].title,"Clinical Data Analyst");
  assert.equal(recommendLinkedInRoles(resume,"Clinical Data Analyst").roles[0].basis,"Your preference");
});
test("insufficient evidence and contact details are not made into job searches",()=>{
  const resume="Example Name\nEmail: person@example.test\nMobile: +91 9999999999\nEducation\nHobbies and interests";
  assert.deepEqual(recommendLinkedInRoles(resume).roles,[]);
  assert.equal(linkedinJobSearchUrl("person@example.test"),null);
  assert.equal(linkedinJobSearchUrl("Data Analyst","+91 9999999999"),null);
  assert.equal(linkedinJobSearchUrl("Data Analyst"),"https://www.linkedin.com/jobs/search/?keywords=Data+Analyst");
});
