import { spawn } from "node:child_process";
import { RESUME_MAX, PDF_MAX } from "./analysis.js";
export * from "./analysis.js";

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
