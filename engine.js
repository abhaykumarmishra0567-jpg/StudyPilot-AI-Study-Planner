"use strict";
const Pilot = (() => {
    const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
    const day = (date=new Date()) => [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
    const shift=(d,n)=>{const x=new Date(d+"T12:00:00");x.setDate(x.getDate()+n);return day(x);};
    const distance=(a,b)=>Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/86400000);
    const remaining=t=>Math.max(0,t.minutes-t.done);
    function priority(t,s,date,left=remaining(t)){
        const days=Math.max(1,distance(date,s.exam));
        const pressure=clamp(left/(days*90),0,1);
        return 100*(.35*(1-Math.min(days,30)/30)+.15*(s.difficulty/5)+.25*(1-t.mastery/100)+.25*pressure);
    }
    function schedule(state,start=day(),horizon=14,capacity=state.settings.daily){
        const subjects=new Map(state.subjects.map(s=>[s.id,s])),left=new Map(state.topics.map(t=>[t.id,remaining(t)]));
        const plan=[], block=state.settings.block;
        const usedToday=state.logs.filter(l=>l.date===start).reduce((sum,l)=>sum+l.minutes,0);
        for(let d=0;d<horizon;d++){
            const date=shift(start,d), sessions=[];
            let budget=Math.max(0,capacity-(d===0?usedToday:0));
            let lastSubject=null;
            while(budget>0){
                let t=null,best=-Infinity;
                for(const candidate of state.topics){
                    const s=subjects.get(candidate.subject);
                    if(!left.get(candidate.id)||!s||date>=s.exam)continue;
                    const score=priority(candidate,s,date,left.get(candidate.id))+(candidate.subject===lastSubject?-8:0);
                    if(score>best||(score===best&&t&&(s.exam<subjects.get(t.subject).exam||(s.exam===subjects.get(t.subject).exam&&candidate.id<t.id)))){t=candidate;best=score;}
                }
                if(!t)break;
                const s=subjects.get(t.subject),minutes=Math.min(block,budget,left.get(t.id));
                sessions.push({date,subject:s.name,topic:t.name,topicId:t.id,minutes,priority:Math.round(priority(t,s,date,left.get(t.id)))});
                left.set(t.id,left.get(t.id)-minutes);budget-=minutes;lastSubject=t.subject;
            }
            plan.push({date,sessions,minutes:sessions.reduce((a,s)=>a+s.minutes,0)});
        }
        return {days:plan,unscheduled:[...left.values()].reduce((a,b)=>a+b,0),total:plan.reduce((a,d)=>a+d.minutes,0)};
    }
    function review(card,quality,date=day()){
        const q=clamp(quality,0,5);
        let ease=Math.max(1.3,card.ease+.1-(5-q)*(.08+(5-q)*.02));
        let reps=card.reps,interval=card.interval;
        if(q<3){reps=0;interval=1;}else{reps++;interval=reps===1?1:reps===2?6:Math.max(1,Math.round(interval*ease));}
        interval=Math.min(interval,365);
        return {...card,ease,reps,interval,due:shift(date,interval),reviews:card.reviews+1,correct:card.correct+(q>=3?1:0),last:date};
    }
    function streak(logs,today=day()){
        const dates=new Set(logs.filter(l=>l.minutes>0).map(l=>l.date));
        let date=dates.has(today)?today:shift(today,-1),n=0;
        while(dates.has(date)){n++;date=shift(date,-1);}
        return n;
    }
    return {day,shift,distance,remaining,priority,schedule,review,streak};
})();
if(typeof module!=="undefined")module.exports=Pilot;
