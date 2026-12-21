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

/** DOCX: bounded, local extraction of the main Word document; never extract files to disk. */
export async function extractDocx(document:Uint8Array):Promise<{text:string;limited:boolean}> {
  if(!document.length||document.length>PDF_MAX||Buffer.from(document.subarray(0,4)).toString("hex")!=="504b0304")throw new Error("Expected DOCX up to 4 MB");
  const program = "import sys, io, zipfile, xml.etree.ElementTree as ET\nwith zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as archive:\n    info = archive.getinfo(\"word/document.xml\")\n    if info.file_size > 2000000:\n        raise ValueError(\"document too large\")\n    with archive.open(info) as entry:\n        xml = entry.read(2000001).decode(\"utf-8-sig\")\n    if len(xml) > 2000000 or \"<!DOCTYPE\" in xml.upper() or \"<!ENTITY\" in xml.upper():\n        raise ValueError(\"unsupported XML\")\n    root = ET.fromstring(xml)\n    ns = \"{http://schemas.openxmlformats.org/wordprocessingml/2006/main}\"\n    if root.tag != ns + \"document\":\n        raise ValueError(\"not a Word document\")\n    lines = [\"\".join(t.text or \"\" for t in p.iter(ns+\"t\")) for p in root.iter(ns+\"p\")]\n    sys.stdout.buffer.write(\"\\n\".join(lines).encode(\"utf-8\")[:250000])\n";
  return await new Promise((resolve,reject)=>{
    const child=spawn("python3",["-I","-c",program],{stdio:["pipe","pipe","ignore"]});
    const chunks:Buffer[]=[];let size=0;let settled=false;
    const finish=(error?:Error,result?:{text:string;limited:boolean})=>{
      if(settled)return;settled=true;clearTimeout(timer);
      if(error)reject(error);else resolve(result!);
    };
    const timer=setTimeout(()=>{child.kill("SIGKILL");finish(new Error("DOCX extraction timed out"));},10000);
    child.on("error",()=>finish(new Error("DOCX extraction unavailable")));
    child.stdin.on("error",()=>{});
    child.stdout.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>250000){child.kill("SIGKILL");finish(new Error("DOCX exceeds safe extraction size"));}else chunks.push(chunk);});
    child.on("close",code=>{
      if(code!==0){finish(new Error("Could not extract DOCX text"));return;}
      const text=Buffer.concat(chunks).toString("utf8").replace(/\0/g,"").trim();
      if(text.length<30){finish(new Error("No readable DOCX text"));return;}
      finish(undefined,{text:text.slice(0,RESUME_MAX),limited:text.length>RESUME_MAX||size>=250000});
    });
    child.stdin.end(document);
  });
}
export async function extractResumeDocument(document:Uint8Array, filename:string) {
  const name=filename.toLowerCase();
  if(!document.length||document.length>PDF_MAX)throw new Error("Document must be 4 MB or smaller");
  if(name.endsWith(".pdf"))return extractPdf(document);
  if(name.endsWith(".docx"))return extractDocx(document);
  if(name.endsWith(".txt")){
    const text=new TextDecoder("utf-8",{fatal:true}).decode(document).trim();
    if(text.length<30||text.includes("\0"))throw new Error("No readable TXT résumé text");
    return {text:text.slice(0,RESUME_MAX),limited:text.length>RESUME_MAX};
  }
  throw new Error("Choose PDF, DOCX or TXT");
}
