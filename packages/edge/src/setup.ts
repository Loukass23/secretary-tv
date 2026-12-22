/** The sign-in page. It holds nothing secret: the key is typed in and stays in the tab. */
export const SETUP = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Secretary Edge</title>
<style>body{font:16px/1.5 system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem;color:#eee;background:#15171c}input,button,a.b{font:inherit;padding:.6rem .9rem;border-radius:.6rem;border:1px solid #444;background:#22252c;color:#eee;text-decoration:none;display:inline-block}section{margin:1.5rem 0}p{margin:.5rem 0}</style>
<h1>Secretary Edge</h1><form id="f"><input id="k" type="password" placeholder="Setup key" aria-label="Setup key" autocomplete="off"> <button>Open</button></form>
<main hidden><section><h2>Nuvio</h2><p id="nuvio"></p></section><section><h2>Simkl</h2><p id="simkl"></p></section><section><h2>MDBList</h2><p id="mdblist"></p></section></main><p id="e" role="alert"></p>
<script>
const $=i=>document.getElementById(i);let key="";
const api=async(p,m="POST")=>{const r=await fetch("/admin/"+p,{method:m,headers:{authorization:"Bearer "+key}});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||r.status);return j};
const wait=async(s,id)=>{for(;;){await new Promise(r=>setTimeout(r,5000));const j=await api(s+"/check");if(j.done)return show();if(["expired","cancelled","used","denied"].includes(j.status)){$(id).textContent="That sign-in "+j.status+". Reload to try again.";return}}};
const start=async s=>{try{const j=await api(s+"/start");if(j.done)return show();const a=document.createElement("a");a.className="b";a.href=j.url;a.target="_blank";a.rel="noreferrer";a.textContent="Approve"+(j.code?" (code "+j.code+")":"");$(s).replaceChildren(a," Waiting…");wait(s,s).catch(fail)}catch(e){fail(e)}};
const fail=e=>{$("e").textContent=e.message};
async function show(){const s=await api("status","GET");document.querySelector("main").hidden=false;$("f").hidden=true;
for(const n of["nuvio","simkl"]){if(s[n])$(n).textContent="Connected"+(n==="nuvio"?": "+s.nuvio.map(p=>p.name).join(", "):"");else if(!$(n).firstChild){const b=document.createElement("button");b.textContent="Connect";b.onclick=()=>start(n);$(n).replaceChildren(b)}}
$("mdblist").textContent=s.mdblist?"Key found":"The key stored in Nuvio is used, if there is one."}
$("f").onsubmit=e=>{e.preventDefault();key=$("k").value.trim();$("e").textContent="";show().catch(fail)};
</script></html>`;
