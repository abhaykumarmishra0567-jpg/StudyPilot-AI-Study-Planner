const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const uid=()=>crypto.randomUUID();
const today=()=>Pilot.day();
const initial=()=>({version:1,settings:{daily:180,block:25},subjects:[],topics:[],cards:[],logs:[]});
let state=initial(), db, saving=Promise.resolve(), plan, revealed=false, activeCard=null;
let timer={remaining:1500,deadline:0,running:false,complete:false,topic:null,total:25};
const integer=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
const text=(value,max)=>typeof value==="string"&&value.trim().length>0&&value.length<=max;
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
function validate(s){
    if(!s||s.version!==1||!s.settings||!integer(s.settings.daily,15,720)||!integer(s.settings.block,5,120))throw Error("Invalid backup settings.");
    for(const [key,max] of [["subjects",80],["topics",500],["cards",1500],["logs",10000]])if(!Array.isArray(s[key])||s[key].length>max||s[key].some(x=>!x||!text(x.id,100))||new Set(s[key].map(x=>x.id)).size!==s[key].length)throw Error("Invalid "+key+" list.");
    const subs=new Set(s.subjects.map(x=>x.id)),topics=new Set(s.topics.map(x=>x.id));
    if(s.subjects.some(x=>!text(x.name,80)||!date(x.exam)||!integer(x.difficulty,1,5)))throw Error("Invalid subject.");
    if(s.topics.some(x=>!subs.has(x.subject)||!text(x.name,120)||!integer(x.minutes,5,6000)||!integer(x.done,0,x.minutes)||!integer(x.mastery,0,100)))throw Error("Invalid topic.");
    if(s.cards.some(x=>!topics.has(x.topic)||!text(x.question,500)||!text(x.answer,1500)||!date(x.due)||!Number.isFinite(x.ease)||x.ease<1.3||x.ease>100||!integer(x.reps,0,100000)||!integer(x.interval,0,365)||!integer(x.reviews,0,100000)||!integer(x.correct,0,x.reviews)))throw Error("Invalid flashcard.");
    if(s.logs.some(x=>!text(x.topicName,120)||!date(x.date)||!integer(x.minutes,1,720)||!text(x.subjectName,80)))throw Error("Invalid study log.");
    return s;
}
function status(message,error=false){$("status").textContent=message;$("status").classList.toggle("error",error);}
function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open("studypilot",1);r.onupgradeneeded=()=>r.result.createObjectStore("workspace");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function load(){return new Promise((resolve,reject)=>{const r=db.transaction("workspace").objectStore("workspace").get("main");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function save(){
    if(!db){status("Storage unavailable. Export a backup before leaving.",true);return;}
    const snapshot=structuredClone(state);
    saving=saving.catch(()=>{}).then(()=>new Promise((resolve,reject)=>{const tx=db.transaction("workspace","readwrite");tx.objectStore("workspace").put(snapshot,"main");tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error("Storage aborted."));})).catch(()=>status("Local save failed. Export a backup.",true));
}
function changed(message){save();render();if(message)status(message);}
function button(label,fn){const b=el("button",label);b.type="button";b.onclick=fn;return b;}
function empty(target,message){target.replaceChildren(el("div",message,"empty"));}
function options(id,items){
    const select=$(id),previous=select.value;select.replaceChildren();
    if(!items.length){const o=el("option","Add a topic or subject first");o.value="";select.append(o);}
    for(const [value,name] of items){const o=el("option",name);o.value=value;select.append(o);}
    if([...select.options].some(o=>o.value===previous))select.value=previous;
}
const topic=id=>state.topics.find(t=>t.id===id);
const subject=id=>state.subjects.find(s=>s.id===id);
const pretty=d=>new Date(d+"T12:00:00").toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"});
const dueCards=()=>state.cards.filter(c=>c.due<=today()).sort((a,b)=>a.due.localeCompare(b.due)||(a.correct/Math.max(1,a.reviews))-(b.correct/Math.max(1,b.reviews)));
function stats(){
    const total=state.topics.reduce((s,t)=>s+t.minutes,0),done=state.topics.reduce((s,t)=>s+t.done,0);
    const items=[["Syllabus progress",total?Math.round(done/total*100)+"%":"0%"],["Studied today",state.logs.filter(l=>l.date===today()).reduce((a,l)=>a+l.minutes,0)+" min"],["Due flashcards",dueCards().length],["Study streak",Pilot.streak(state.logs)+" days"]];
    $("stats").replaceChildren(...items.map(([name,value])=>{const n=el("div",undefined,"stat");n.append(el("span",name),el("strong",String(value)));return n;}));
}
function renderPlan(){
    const cap=Number($("capacity").value);
    if(!integer(cap,15,720)){plan=null;$("forecast").textContent="";empty($("schedule"),"Enter a valid daily capacity.");status("Daily preview must be 15–720 minutes.",true);return;}
    plan=Pilot.schedule(state,today(),Number($("horizon").value),cap);
    const un=plan.unscheduled, total=plan.total;
    $("forecast").textContent=total+" min scheduled in this preview · "+un+" min unfinished beyond the available plan. Exam day is excluded.";
    $("schedule").replaceChildren();
    for(const day of plan.days){
        if(!day.sessions.length)continue;
        const box=el("details",undefined,"day");box.open=day.date===today()||!$("schedule").children.length;
        box.append(el("summary",pretty(day.date)+" · "+day.minutes+" min"));
        for(const s of day.sessions){
            const row=el("div",undefined,"session"),labels=el("div");
            labels.append(el("strong",s.topic),el("small",s.subject+" · "+s.minutes+" min · priority "+s.priority));
            row.append(labels);
            if(day.date===today()){
                const actions=el("div",undefined,"actions");
                actions.append(button("Focus",()=>{if(timer.running||timer.complete){status("Reset or record your current timer first.",true);return;}$("focusTopic").value=s.topicId;$("timerMinutes").value=s.minutes;resetTimer();status("Focus timer ready.");}),
                    button("Done",()=>{if(confirm("Log "+s.minutes+" minutes as completed?"))record(s.topicId,s.minutes);}));
                row.append(actions);
            }
            box.append(row);
        }
        $("schedule").append(box);
    }
    if(!plan.total)empty($("schedule"),"No eligible study sessions. Add topics and future exam dates.");
    const list=state.topics.filter(t=>Pilot.remaining(t)>0&&subject(t.subject).exam>today()).sort((a,b)=>Pilot.priority(b,subject(b.subject),today())-Pilot.priority(a,subject(a.subject),today()));
    $("priorities").replaceChildren();
    for(const t of list.slice(0,6)){const r=el("div",undefined,"item"),a=el("div");a.append(el("strong",t.name),el("small",subject(t.subject).name+" · "+Pilot.remaining(t)+" min left"));r.append(a,el("strong",Math.round(Pilot.priority(t,subject(t.subject),today()))+"/100"));$("priorities").append(r);}
    if(!list.length)empty($("priorities"),"No unfinished topics with upcoming exams.");
}
function renderSubjects(){
    $("subjects").replaceChildren();
    for(const s of state.subjects){
        const box=el("div",undefined,"subject"),head=el("div",undefined,"heading"),ts=state.topics.filter(t=>t.subject===s.id);
        head.append(el("h3",s.name),button("Edit",()=>editSubject(s)),button("Remove",()=>removeSubject(s)));
        const total=ts.reduce((a,t)=>a+t.minutes,0),done=ts.reduce((a,t)=>a+t.done,0);
        const progress=el("progress");progress.max=100;progress.value=total?done/total*100:0;
        box.append(head,el("p","Exam: "+pretty(s.exam)+" · difficulty "+s.difficulty+"/5 · "+Math.max(0,Pilot.distance(today(),s.exam))+" days left"),progress);
        for(const t of ts){const r=el("div",undefined,"item"),a=el("div"),acts=el("div",undefined,"actions");a.append(el("strong",t.name),el("small",t.done+"/"+t.minutes+" min · mastery "+t.mastery+"%"));acts.append(button("Edit",()=>editTopic(t)),button("Remove",()=>removeTopic(t)));r.append(a,acts);box.append(r);}
        $("subjects").append(box);
    }
    if(!state.subjects.length)empty($("subjects"),"Create your first subject and topic.");
}
function editSubject(s){
    const name=prompt("Subject name",s.name);if(name===null)return;const exam=prompt("Exam date (YYYY-MM-DD)",s.exam);if(exam===null)return;const raw=prompt("Difficulty (1–5)",s.difficulty);if(raw===null)return;const difficulty=Number(raw);
    if(!text(name,80)||!date(exam)||!integer(difficulty,1,5)){status("Invalid subject values.",true);return;}
    Object.assign(s,{name:name.trim(),exam,difficulty});changed("Subject updated.");
}
function editTopic(t){
    const name=prompt("Topic name",t.name);if(name===null)return;const raw=prompt("Estimated minutes (5–6000)",t.minutes);if(raw===null)return;const masteryRaw=prompt("Mastery (0–100)",t.mastery);if(masteryRaw===null)return;
    const minutes=Number(raw),mastery=Number(masteryRaw);
    if(!text(name,120)||!integer(minutes,5,6000)||!integer(mastery,0,100)){status("Invalid topic values.",true);return;}
    Object.assign(t,{name:name.trim(),minutes,done:Math.min(t.done,minutes),mastery});changed("Topic updated.");
}
function removeTopic(t){
    if(!confirm("Remove this topic and its flashcards? Study history is retained."))return;
    if(timer.topic===t.id)resetTimer();
    state.topics=state.topics.filter(x=>x.id!==t.id);state.cards=state.cards.filter(c=>c.topic!==t.id);changed("Topic removed.");
}
function removeSubject(s){
    if(!confirm("Remove this subject, its topics and flashcards? Study history is retained."))return;
    const ids=new Set(state.topics.filter(t=>t.subject===s.id).map(t=>t.id));
    if(ids.has(timer.topic))resetTimer();
    state.subjects=state.subjects.filter(x=>x.id!==s.id);state.topics=state.topics.filter(t=>!ids.has(t.id));state.cards=state.cards.filter(c=>!ids.has(c.topic));changed("Subject removed.");
}
function renderReview(){
    const due=dueCards(),card=due[0];$("dueCount").textContent="("+due.length+")";
    if(activeCard!==card?.id){activeCard=card?.id;revealed=false;}
    const box=$("reviewCard");box.replaceChildren();
    if(!card)box.append(el("div","No cards due today. Create cards or come back tomorrow.","empty"));
    else{
        box.append(el("p",topic(card.topic).name),el("div",card.question,"flash"));
        if(!revealed)box.append(button("Reveal answer",()=>{revealed=true;renderReview();}));
        else{
            box.append(el("div",card.answer,"flash answer"));
            const actions=el("div",undefined,"actions");
            for(const [label,q] of [["Again",1],["Hard",3],["Good",4],["Easy",5]])actions.append(button(label,()=>{
                const next=Pilot.review(card,q);state.cards=state.cards.map(c=>c.id===card.id?next:c);
                const t=topic(card.topic);t.mastery=Math.round(t.mastery*.8+(q>=3?100:0)*.2);
                revealed=false;changed("Next review: "+pretty(next.due)+".");
            }));
            box.append(actions);
        }
    }
    $("cards").replaceChildren();
    for(const c of state.cards){const r=el("div",undefined,"item"),a=el("div");a.append(el("strong",c.question),el("small","Due "+pretty(c.due)+" · "+Math.round(c.correct/Math.max(1,c.reviews)*100)+"% correct"));r.append(a,button("Remove",()=>{if(confirm("Delete this flashcard?")){state.cards=state.cards.filter(x=>x.id!==c.id);changed("Flashcard removed.");}}));$("cards").append(r);}
    if(!state.cards.length)empty($("cards"),"No flashcards yet.");
}
function renderHistory(){
    const days=Array.from({length:7},(_,i)=>Pilot.shift(today(),i-6)),counts=days.map(date=>state.logs.filter(l=>l.date===date).reduce((a,l)=>a+l.minutes,0)),max=Math.max(1,...counts);
    $("chart").replaceChildren(...days.map((date,i)=>{const r=el("div",undefined,"chartrow"),track=el("div",undefined,"track"),fill=el("div",undefined,"fill");fill.style.width=(100*counts[i]/max)+"%";track.append(fill);r.append(el("span",pretty(date)),track,el("span",counts[i]+" min"));return r;}));
    $("history").replaceChildren();
    for(const l of [...state.logs].reverse().slice(0,100)){const r=el("div",undefined,"item"),a=el("div");a.append(el("strong",l.topicName),el("small",l.subjectName+" · "+pretty(l.date)));r.append(a,el("strong",l.minutes+" min"));$("history").append(r);}
    if(!state.logs.length)empty($("history"),"No sessions recorded.");
}
function render(){
    const subjects=state.subjects.map(s=>[s.id,s.name]),topics=state.topics.map(t=>[t.id,subject(t.subject).name+" · "+t.name]);
    options("topicSubject",subjects);for(const id of ["focusTopic","cardTopic","logTopic"])options(id,topics);
    stats();renderPlan();renderSubjects();renderReview();renderHistory();
}
function record(id,minutes,mastery){
    const t=topic(id);if(!t||!integer(minutes,1,720)){status("Select a valid topic and duration.",true);return false;}
    if(state.logs.length>=10000){status("Study log limit reached. Export a backup.",true);return false;}
    t.done=Math.min(t.minutes,t.done+minutes);if(mastery!==undefined)t.mastery=mastery;
    state.logs.push({id:uid(),date:today(),topicName:t.name,subjectName:subject(t.subject).name,minutes});changed("Recorded "+minutes+" minutes. Plan adjusted.");return true;
}
$("subjectForm").onsubmit=e=>{e.preventDefault();const name=$("subjectName").value.trim(),exam=$("examDate").value,difficulty=Number($("difficulty").value);if(!text(name,80)||!date(exam)||state.subjects.length>=80){status("Enter a valid name and exam date (maximum 80 subjects).",true);return;}state.subjects.push({id:uid(),name,exam,difficulty});$("subjectName").value="";changed("Subject added.");};
function addTopic(name,minutes,mastery,sid){if(!subject(sid)||!text(name,120)||!integer(minutes,5,6000)||!integer(mastery,0,100)||state.topics.length>=500)return false;state.topics.push({id:uid(),subject:sid,name:name.trim(),minutes,done:0,mastery});return true;}
$("topicForm").onsubmit=e=>{e.preventDefault();if(!addTopic($("topicName").value,Number($("estimate").value),Number($("mastery").value),$("topicSubject").value)){status("Check the topic fields (maximum 500 topics).",true);return;}$("topicName").value="";changed("Topic added.");};
$("cardForm").onsubmit=e=>{e.preventDefault();const t=$("cardTopic").value,q=$("question").value.trim(),a=$("answer").value.trim();if(!topic(t)||!text(q,500)||!text(a,1500)||state.cards.length>=1500){status("Check flashcard fields (maximum 1,500 cards).",true);return;}state.cards.push({id:uid(),topic:t,question:q,answer:a,ease:2.5,reps:0,interval:0,due:today(),reviews:0,correct:0});$("question").value=$("answer").value="";changed("Flashcard saved.");};
$("logForm").onsubmit=e=>{e.preventDefault();const raw=$("logMastery").value,m=raw===""?undefined:Number(raw);if(m!==undefined&&!integer(m,0,100)){status("Mastery must be 0–100.",true);return;}record($("logTopic").value,Number($("logMinutes").value),m);};
$("settingsForm").onsubmit=e=>{e.preventDefault();const daily=Number($("daily").value),block=Number($("block").value);if(!integer(daily,15,720)||!integer(block,5,120))return;state.settings={daily,block};$("capacity").value=daily;changed("Preferences saved.");};
$("horizon").onchange=$("capacity").onchange=renderPlan;
function timerUI(){
    $("clock").textContent=String(Math.floor(timer.remaining/60)).padStart(2,"0")+":"+String(timer.remaining%60).padStart(2,"0");
    $("startTimer").disabled=timer.running||timer.complete;
    $("pauseTimer").disabled=!timer.running;
    $("logTimer").disabled=!timer.complete;
    $("focusTopic").disabled=timer.running||timer.complete||timer.topic!==null;
    $("timerMinutes").disabled=$("focusTopic").disabled;
}
function resetTimer(){
    const n=Number($("timerMinutes").value);
    timer={remaining:(integer(n,1,120)?n:25)*60,deadline:0,running:false,complete:false,topic:null,total:integer(n,1,120)?n:25};timerUI();
}
function tick(){
    if(!timer.running)return;
    timer.remaining=Math.max(0,Math.ceil((timer.deadline-Date.now())/1000));
    if(timer.remaining===0){timer.running=false;timer.complete=true;status("Focus session complete. Record it to update your plan.");}
    timerUI();
}
setInterval(tick,250);
$("timerMinutes").onchange=resetTimer;$("resetTimer").onclick=resetTimer;
$("startTimer").onclick=()=>{
    if(timer.running||timer.complete)return;
    if(!timer.topic){const n=Number($("timerMinutes").value);if(!integer(n,1,120)||!topic($("focusTopic").value)){status("Choose a topic and 1–120 minutes.",true);return;}timer.topic=$("focusTopic").value;timer.total=n;timer.remaining=n*60;}
    timer.deadline=Date.now()+timer.remaining*1000;timer.running=true;timerUI();
};
$("pauseTimer").onclick=()=>{tick();timer.running=false;timerUI();};
$("logTimer").onclick=()=>{if(timer.complete&&record(timer.topic,timer.total))resetTimer();};
async function extract(file){
    if(file.size>15*1024*1024)throw Error("Syllabus file exceeds 15 MiB.");
    if(!/\.pdf$/i.test(file.name))return (await file.text()).slice(0,100000);
    const pdfjs=await import("./vendor/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc=new URL("./vendor/pdf.worker.min.mjs",import.meta.url).href;
    const base=new URL("./vendor/",import.meta.url).href;
    const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),cMapUrl:base+"cmaps/",cMapPacked:true,standardFontDataUrl:base+"standard_fonts/",wasmUrl:base+"wasm/",iccUrl:base+"iccs/",isEvalSupported:false});
    try{
        const pdf=await task.promise;if(pdf.numPages>100)throw Error("PDF exceeds 100 pages.");
        let out="";
        for(let i=1;i<=pdf.numPages;i++){const page=await pdf.getPage(i),content=await page.getTextContent();out+=content.items.filter(x=>typeof x.str==="string").map(x=>x.str+(x.hasEOL?"\n":" ")).join("")+"\n";page.cleanup();if(out.length>100000)break;}
        if(!out.trim())throw Error("No text layer found. Scanned PDFs need OCR.");
        return out.slice(0,100000);
    }finally{await task.destroy();}
}
$("syllabus").onchange=async()=>{
    const file=$("syllabus").files[0];if(!file)return;
    $("syllabus").disabled=true;$("import").disabled=true;status("Reading syllabus…");
    try{
        const raw=await extract(file),lines=raw.split(/\r?\n/).map(x=>x.trim()).filter(x=>x.length>=4&&x.length<=120);
        const units=lines.filter(x=>/^(unit|module|chapter|topic|section)\b/i.test(x));
        const suggestions=[...new Set(units.length>=2?units:lines)].slice(0,100);
        $("importTopics").value=suggestions.join("\n");status("Review "+suggestions.length+" suggested lines before importing.");
    }catch(e){status(e.message,true);}
    finally{$("syllabus").disabled=false;$("import").disabled=false;$("syllabus").value="";}
};
$("import").onclick=()=>{
    const mins=Number($("importMinutes").value),sid=$("topicSubject").value;
    if(!subject(sid)||!integer(mins,5,6000)){status("Choose a subject and valid estimated minutes.",true);return;}
    const names=[...new Set($("importTopics").value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean))];
    if(!names.length||names.length>100||names.some(n=>!text(n,120))||state.topics.length+names.length>500){status("Use 1–100 valid lines, at most 120 characters each, within the topic limit.",true);return;}
    for(const n of names)addTopic(n,mins,0,sid);
    $("importTopics").value="";changed(names.length+" topics added.");
};
function download(name,data,type){const url=URL.createObjectURL(new Blob([data],{type})),a=el("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function csv(v){let s=String(v);if(typeof v==="string"&&/^\s*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
$("exportPlan").onclick=()=>{if(!plan)return;const rows=[["Date","Subject","Topic","Minutes","Priority"],...plan.days.flatMap(d=>d.sessions.map(s=>[s.date,s.subject,s.topic,s.minutes,s.priority]))];download("studypilot-plan.csv",rows.map(r=>r.map(csv).join(",")).join("\r\n"),"text/csv;charset=utf-8");};
$("backup").onclick=()=>download("studypilot-backup.json",JSON.stringify(state,null,2),"application/json");
$("restore").onclick=()=>$("backupFile").click();
function preferences(){$("daily").value=state.settings.daily;$("block").value=state.settings.block;$("capacity").value=state.settings.daily;}
$("backupFile").onchange=async()=>{
    const f=$("backupFile").files[0];if(!f)return;
    try{if(f.size>10*1024*1024)throw Error("Backup exceeds 10 MiB.");const candidate=validate(JSON.parse(await f.text()));if(confirm("Replace the current workspace with this backup?")){state=candidate;resetTimer();preferences();changed("Backup restored.");}}catch(e){status(e.message,true);}finally{$("backupFile").value="";}
};
$("clearData").onclick=()=>{if(confirm("Erase all local study data? Export a backup first if needed.")){state=initial();resetTimer();preferences();changed("Workspace cleared.");}};
$("demo").onclick=()=>{
    if(state.subjects.length||state.topics.length||state.cards.length||state.logs.length){status("Sample plan is available only for an empty workspace.",true);return;}
    const samples=[["Data structures",7,5,[["Trees",120,40],["Graphs",150,25],["Sorting",90,65]]],["DBMS",12,4,[["Transactions",100,30],["SQL joins",100,50],["Normalization",90,35]]],["Statistics",18,3,[["Probability",120,20],["Bayes theorem",80,45]]]];
    for(const [name,days,difficulty,items] of samples){const sid=uid();state.subjects.push({id:sid,name,exam:Pilot.shift(today(),days),difficulty});for(const [n,m,q] of items)addTopic(n,m,q,sid);}
    const t=state.topics[0];state.cards.push({id:uid(),topic:t.id,question:"What is the difference between BFS and DFS?",answer:"BFS explores level by level using a queue. DFS explores deeply before backtracking, using a stack or recursion.",ease:2.5,reps:0,interval:0,due:today(),reviews:0,correct:0});
    changed("Sample plan loaded.");
};
const views={plan:["Your study plan","Automatically prioritize upcoming exams and unfinished topics."],subjects:["Subjects & topics","Manage exam dates, estimated effort and mastery."],review:["Flashcards","Review due cards with adaptive spaced repetition."],history:["Study history","Track actual study time and daily consistency."],settings:["Settings & backup","Customize daily capacity and keep a local backup."]};
document.querySelectorAll("nav button").forEach(b=>b.onclick=()=>{const v=b.dataset.view;for(const key of Object.keys(views))$(key+"View").hidden=key!==v;document.querySelectorAll("nav button").forEach(x=>{x.classList.toggle("active",x===b);x.setAttribute("aria-pressed",x===b);});$("title").textContent=views[v][0];$("subtitle").textContent=views[v][1];});
function theme(v){document.documentElement.dataset.theme=v;$("theme").textContent=v==="light"?"Dark mode":"Light mode";try{localStorage.setItem("studypilot-theme",v);}catch{}}
$("theme").onclick=()=>theme(document.documentElement.dataset.theme==="light"?"dark":"light");
try{theme(localStorage.getItem("studypilot-theme")==="light"?"light":"dark");}catch{}
let installPrompt;
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();installPrompt=e;$("install").hidden=false;});
$("install").onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$("install").hidden=true;}};
window.addEventListener("appinstalled",()=>{$("install").hidden=true;});
if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{});
try{db=await openDB();const saved=await load();if(saved)state=validate(saved);status("Ready. Add subjects or load the sample plan.");}catch(e){status("Local storage could not be loaded: "+e.message,true);}
$("examDate").value=Pilot.shift(today(),7);preferences();resetTimer();render();
