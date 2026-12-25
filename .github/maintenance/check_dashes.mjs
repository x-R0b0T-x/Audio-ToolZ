import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const DASH='\u2014';
const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean)
  .filter(p=>/\.(?:[cm]?js|tsx?|css|html|json|rs|toml|md|ya?ml|py)$/i.test(p))
  .filter(p=>!/(?:^|\/)(?:node_modules|target|dist|vendor|third_party)\//.test(p))
  .filter(p=>!/(?:package-lock\.json|Cargo\.lock)$/.test(p))
  .filter(p=>!/\.test\.(?:mjs|ts)$/.test(p))
  .filter(p=>p!=='.github/maintenance/check_dashes.mjs');
const hits=[];
for(const path of files){
  if(!existsSync(path))continue;
  const lines=readFileSync(path,'utf8').split(/\r?\n/);
  lines.forEach((line,i)=>{if(line.includes(DASH))hits.push({path,line:i+1,text:line.trim().slice(0,160)});});
}
mkdirSync('audit-output',{recursive:true});
writeFileSync('audit-output/dashes.json',JSON.stringify({filesScanned:files.length,hits},null,2));
console.log(`Long dash scan: ${files.length} files, ${hits.length} occurrence(s)`);
for(const hit of hits){
  console.log(`${hit.path}:${hit.line}: ${hit.text}`);
  if(process.env.GITHUB_ACTIONS==='true')console.log(`::warning file=${hit.path},line=${hit.line},title=Long dash::${hit.text.replace(/[%\r\n]/g,' ')}`);
}
if(hits.length)process.exitCode=1;
