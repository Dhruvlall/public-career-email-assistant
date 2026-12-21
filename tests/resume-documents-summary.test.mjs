import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {extractResumeDocument} from "../dist/career.js";
import {summaryMailQuery} from "../dist/gmail.js";
test("extracts DOCX and TXT and rejects malformed documents",async()=>{
 const sample="Dhruv Example: Python developer with data analysis projects and coursework.";
 const doc=spawnSync("python3",["-c", "import io, zipfile, sys; b=io.BytesIO(); z=zipfile.ZipFile(b,'w'); z.writestr('word/document.xml','<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body><w:p><w:r><w:t>'+sys.argv[1]+'</w:t></w:r></w:p></w:body></w:document>'); z.close(); sys.stdout.buffer.write(b.getvalue())",sample]);
 assert.equal(doc.status,0);
 assert.equal((await extractResumeDocument(doc.stdout,"resume.docx")).text,sample);
 assert.equal((await extractResumeDocument(Buffer.from(sample),"resume.txt")).text,sample);
 await assert.rejects(extractResumeDocument(Buffer.from("bad file"),"resume.docx"));
});
test("summarizes common natural-language mailbox searches",()=>{
 assert.equal(summaryMailQuery("Summarize all unread emails"),"is:unread");
 assert.equal(summaryMailQuery("Summarize emails from recruiter@example.com"),"from:recruiter@example.com");
 assert.equal(summaryMailQuery("Summarize all emails I received today"),"newer_than:1d");
 assert.equal(summaryMailQuery("Summarize emails about interviews last week"),"interviews newer_than:7d");
 assert.equal(summaryMailQuery("subject:interview"),"subject:interview");
});
