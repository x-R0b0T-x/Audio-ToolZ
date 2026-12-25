import React,{useEffect,useRef} from 'react';
const GRID=48;
export const ParticleField:React.FC<{fireworksActive?:boolean}>=({fireworksActive=true})=>{
 const canvas=useRef<HTMLCanvasElement>(null);
 const fireworksRef=useRef(fireworksActive);
 fireworksRef.current=fireworksActive;
 useEffect(()=>{
  const node=canvas.current,ctx=node?.getContext('2d');if(!node||!ctx)return;
  type Spark={x:number;y:number;vx:number;vy:number;life:number;total:number;color:string;size:number};
  type Rocket={x:number;y:number;vx:number;vy:number;targetX:number;targetY:number;color:string};
  type GridOrb={x:number;y:number;vx:number;vy:number;color:string;radius:number;trail:Array<[number,number]>};
  const fireworkColors=['#39ff14','#b34dff','#ff5ce1','#ffd166','#ff7b54','#5de8ff'];
  const orbColors=['#ffd166','#ff8c42','#ff5c8a','#ff5ce1','#39ff14','#b34dff','#ffb703'];
  let sparks:Spark[]=[],rockets:Rocket[]=[],orbs:GridOrb[]=[],w=1,h=1,frame=0,last=0,cornerAt=0,cornerIdx=0,grandBurstFired=false,flashAlpha=0;
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const spawnOrb=(color:string):GridOrb=>{
   const cols=Math.max(2,Math.floor(w/GRID)),rows=Math.max(2,Math.floor(h/GRID));
   const x=Math.floor(Math.random()*cols)*GRID,y=Math.floor(Math.random()*rows)*GRID;
   const horiz=Math.random()<.5,dir=Math.random()<.5?1:-1,speed=125+Math.random()*115;
   return {x,y,vx:horiz?dir*speed:0,vy:horiz?0:dir*speed,color,radius:3.5+Math.random()*1.8,trail:[[x,y]]};
  };
  const initOrbs=()=>{
   orbs=[];
   for(let i=0;i<36;i++)orbs.push(spawnOrb(orbColors[i%orbColors.length]));
  };
  const size=()=>{
   w=window.innerWidth;h=window.innerHeight;
   const d=Math.min(1.5,window.devicePixelRatio||1);
   node.width=Math.round(w*d);node.height=Math.round(h*d);
   ctx.setTransform(d,0,0,d,0,0);
   if(!orbs.length)initOrbs();
  };
  const burst=(x:number,y:number,primary?:string)=>{
   const c1=primary??fireworkColors[Math.floor(Math.random()*fireworkColors.length)];
   const c2=fireworkColors[(fireworkColors.indexOf(c1)+2)%fireworkColors.length];
   const count=84;
   for(let i=0;i<count;i++){
    const angle=(Math.PI*2*i)/count+(Math.random()-.5)*.12;
    const speed=120+Math.random()*360;
    const life=1.05+Math.random()*1.35;
    sparks.push({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed-40,life,total:life,color:i%4===0?'#ffffff':i%2?c1:c2,size:i%3===0?3.4:2.3});
   }
   for(let i=0;i<28;i++){
    const angle=Math.random()*Math.PI*2,speed=50+Math.random()*150,life=.75+Math.random()*.8;
    sparks.push({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life,total:life,color:i%2?c1:c2,size:2.9});
   }
   if(sparks.length>900)sparks=sparks.slice(-900);
  };
  const launchCornerRocket=(corner:number)=>{
   const sx=corner%2===0?14:w-14,sy=corner<2?14:h-14;
   const tx=w*(.18+Math.random()*.64),ty=h*(.16+Math.random()*.58);
   const travel=.48+Math.random()*.28;
   const color=fireworkColors[Math.floor(Math.random()*fireworkColors.length)];
   rockets.push({x:sx,y:sy,vx:(tx-sx)/travel,vy:(ty-sy)/travel,targetX:tx,targetY:ty,color});
  };
  const paint=(now:number)=>{
   frame=requestAnimationFrame(paint);
   if(now-last<24)return;
   const dt=last?Math.min(.04,(now-last)/1000):.024;last=now;
   ctx.clearRect(0,0,w,h);
   ctx.globalCompositeOperation='lighter';

   // 1. Plusieurs pastilles chaudes, vertes et violettes suivant aleatoirement la grille blanche
   for(const orb of orbs){
    const prevX=orb.x,prevY=orb.y;
    orb.x+=orb.vx*dt;orb.y+=orb.vy*dt;
    if(orb.vx!==0){
     const stepPrev=Math.floor(prevX/GRID),stepNow=Math.floor(orb.x/GRID);
     if(stepNow!==stepPrev){
      const gx=(orb.vx>0?stepNow:stepPrev)*GRID;
      if(gx>=0&&gx<=w&&Math.random()<.55){
       orb.x=gx;const speed=Math.abs(orb.vx);
       orb.vx=0;orb.vy=(Math.random()<.5?1:-1)*speed;
      }
     }
    }else if(orb.vy!==0){
     const stepPrev=Math.floor(prevY/GRID),stepNow=Math.floor(orb.y/GRID);
     if(stepNow!==stepPrev){
      const gy=(orb.vy>0?stepNow:stepPrev)*GRID;
      if(gy>=0&&gy<=h&&Math.random()<.55){
       orb.y=gy;const speed=Math.abs(orb.vy);
       orb.vy=0;orb.vx=(Math.random()<.5?1:-1)*speed;
      }
     }
    }
    if(orb.x<-GRID)orb.x=Math.floor(w/GRID)*GRID;else if(orb.x>w+GRID)orb.x=0;
    if(orb.y<-GRID)orb.y=Math.floor(h/GRID)*GRID;else if(orb.y>h+GRID)orb.y=0;
    orb.trail.push([orb.x,orb.y]);if(orb.trail.length>15)orb.trail.shift();
    for(let t=1;t<orb.trail.length;t++){
     const [ax,ay]=orb.trail[t-1],[bx,by]=orb.trail[t];
     if(Math.hypot(bx-ax,by-ay)>GRID*2)continue;
     ctx.strokeStyle=orb.color;ctx.globalAlpha=(t/orb.trail.length)*.62;ctx.lineWidth=3.8*(t/orb.trail.length);
     ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.stroke();
    }
    ctx.fillStyle=orb.color;
    ctx.globalAlpha=.28;ctx.beginPath();ctx.arc(orb.x,orb.y,orb.radius*3.4,0,Math.PI*2);ctx.fill();
    ctx.globalAlpha=.65;ctx.beginPath();ctx.arc(orb.x,orb.y,orb.radius*1.8,0,Math.PI*2);ctx.fill();
    ctx.globalAlpha=1;ctx.beginPath();ctx.arc(orb.x,orb.y,orb.radius,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#ffffff';ctx.beginPath();ctx.arc(orb.x,orb.y,orb.radius*.48,0,Math.PI*2);ctx.fill();
   }

   // 2. Feux d'artifice lances au moment du bouquet final et depuis les 4 coins
   if(fireworksRef.current&&!grandBurstFired){
    grandBurstFired=true;
    flashAlpha=.55;
    cornerAt=now+260;
    const salvo:[number,number,string][]=[[.20,.24,'#39ff14'],[.50,.16,'#ffd166'],[.80,.24,'#b34dff'],[.16,.56,'#ff5ce1'],[.84,.56,'#5de8ff'],[.50,.74,'#ff7b54']];
    for(const [rx,ry,col]of salvo)burst(w*rx,h*ry,col);
    for(let c=0;c<4;c++)launchCornerRocket(c);
   }
   if(flashAlpha>.01){
    const grad=ctx.createRadialGradient(w*.5,h*.5,10,w*.5,h*.5,Math.max(w,h)*.65);
    grad.addColorStop(0,`rgba(255,255,255,${flashAlpha.toFixed(3)})`);
    grad.addColorStop(.35,`rgba(57,255,20,${(flashAlpha*.55).toFixed(3)})`);
    grad.addColorStop(1,'rgba(179,77,255,0)');
    ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
    flashAlpha=Math.max(0,flashAlpha-dt*1.6);
   }
   if(fireworksRef.current&&now>=cornerAt){
    launchCornerRocket(cornerIdx%4);
    launchCornerRocket((cornerIdx+2)%4);
    cornerIdx++;
    cornerAt=now+360;
   }
   for(let i=rockets.length-1;i>=0;i--){
    const rk=rockets[i];
    const prevDist=Math.hypot(rk.targetX-rk.x,rk.targetY-rk.y);
    rk.x+=rk.vx*dt;rk.y+=rk.vy*dt;
    const nextDist=Math.hypot(rk.targetX-rk.x,rk.targetY-rk.y);
    ctx.strokeStyle=rk.color;ctx.globalAlpha=.88;ctx.lineWidth=3.4;
    ctx.beginPath();ctx.moveTo(rk.x-rk.vx*.04,rk.y-rk.vy*.04);ctx.lineTo(rk.x,rk.y);ctx.stroke();
    ctx.fillStyle='#ffffff';ctx.globalAlpha=1;ctx.beginPath();ctx.arc(rk.x,rk.y,3.2,0,Math.PI*2);ctx.fill();
    if(nextDist>prevDist||nextDist<18){burst(rk.x,rk.y,rk.color);rockets.splice(i,1);}
   }

   sparks=sparks.filter(s=>s.life>0);
   for(const s of sparks){
    s.life-=dt;s.vy+=95*dt;s.vx*=.99;s.x+=s.vx*dt;s.y+=s.vy*dt;
    const alpha=Math.max(0,s.life/s.total);
    ctx.strokeStyle=s.color;ctx.fillStyle=s.color;
    ctx.globalAlpha=alpha*.38;ctx.lineWidth=8.5;
    ctx.beginPath();ctx.moveTo(s.x-s.vx*.095,s.y-s.vy*.095);ctx.lineTo(s.x,s.y);ctx.stroke();
    ctx.globalAlpha=alpha;ctx.lineWidth=2.8;
    ctx.beginPath();ctx.moveTo(s.x-s.vx*.08,s.y-s.vy*.08);ctx.lineTo(s.x,s.y);ctx.stroke();
    ctx.beginPath();ctx.arc(s.x,s.y,s.size,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#ffffff';ctx.globalAlpha=alpha*.95;ctx.beginPath();ctx.arc(s.x,s.y,s.size*.48,0,Math.PI*2);ctx.fill();
   }
   ctx.globalAlpha=1;
  };
  size();window.addEventListener('resize',size);
  if(reduced){
   for(let i=0;i<48;i++){ctx.fillStyle=orbColors[i%orbColors.length];ctx.beginPath();ctx.arc(Math.floor(Math.random()*Math.max(1,w/GRID))*GRID,Math.floor(Math.random()*Math.max(1,h/GRID))*GRID,3.8,0,Math.PI*2);ctx.fill();}
  }else frame=requestAnimationFrame(paint);
  return()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',size);sparks=[];rockets=[];orbs=[];};
 },[]);
 return <canvas ref={canvas} aria-hidden="true"/>;
};
