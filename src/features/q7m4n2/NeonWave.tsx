import React,{useEffect,useRef} from 'react';
import type {RefObject} from 'react';
const WAVE_POINTS=220;
export function NeonWave({samples,pulse}:{samples:RefObject<Float32Array|null>;pulse:RefObject<number>}){
 const canvas=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  const smooth=new Float32Array(WAVE_POINTS);
  let frame=0,last=0,phase=0;
  const draw=(now:number)=>{
   const node=canvas.current,ctx=node?.getContext('2d');
   if(node&&ctx&&now-last>=1000/50){
    const dt=last?Math.min(.08,(now-last)/1000):1/50;
    last=now;
    const r=node.getBoundingClientRect(),dpr=Math.min(1.5,window.devicePixelRatio||1),w=Math.max(1,r.width),h=Math.max(1,r.height);
    if(node.width!==Math.round(w*dpr)||node.height!==Math.round(h*dpr)){
     node.width=Math.round(w*dpr);node.height=Math.round(h*dpr);
     ctx.setTransform(dpr,0,0,dpr,0,0);
     ctx.clearRect(0,0,w,h);
    }else{
     ctx.setTransform(dpr,0,0,dpr,0,0);
     if(reduced.matches){ctx.clearRect(0,0,w,h);}
     else{
      const fade=Math.min(.85,1-Math.exp(-dt*28));
      ctx.save();
      ctx.globalCompositeOperation='destination-out';
      ctx.fillStyle=`rgba(0,0,0,${fade.toFixed(3)})`;
      ctx.fillRect(0,0,w,h);
      ctx.restore();
     }
    }
    const source=samples.current,beat=reduced.matches?0:Math.max(0,Math.min(1,pulse.current));
    phase+=dt*(3.4+5.5*beat);

    const pts:Array<[number,number]>=[];
    for(let i=0;i<smooth.length;i++){
     const frac=i/(smooth.length-1);
     const raw=reduced.matches?0:source?.[Math.min((source?.length??1)-1,Math.floor(frac*(source?.length??1)))]??0;
     smooth[i]+=(raw-smooth[i])*.38;
     const edge=Math.sin(Math.PI*frac);
     const ripple=reduced.matches?0:Math.sin(frac*Math.PI*6-phase)*(.022+.055*beat);
     const y=h/2-(smooth[i]*(.38+.26*beat)+ripple)*h*edge;
     pts.push([frac*w,y]);
    }

    ctx.beginPath();
    ctx.moveTo(pts[0][0],pts[0][1]);
    for(let i=1;i<pts.length-1;i++){
     const mx=(pts[i][0]+pts[i+1][0])/2,my=(pts[i][1]+pts[i+1][1])/2;
     ctx.quadraticCurveTo(pts[i][0],pts[i][1],mx,my);
    }
    ctx.lineTo(pts[pts.length-1][0],pts[pts.length-1][1]);

    ctx.save();
    ctx.globalCompositeOperation='lighter';
    ctx.lineJoin='round';
    ctx.lineCap='round';
    ctx.shadowColor='#39ff14';
    ctx.shadowBlur=28+10*beat;
    ctx.strokeStyle=`rgba(57,255,20,${(.72+.22*beat).toFixed(2)})`;
    ctx.lineWidth=4.8+1.8*beat;
    ctx.stroke();
    ctx.stroke();

    ctx.shadowBlur=14+5*beat;
    ctx.strokeStyle='#6dff4f';
    ctx.lineWidth=2.4;
    ctx.stroke();

    ctx.shadowColor='#ffffff';
    ctx.shadowBlur=4;
    ctx.strokeStyle='#ffffff';
    ctx.lineWidth=1.05;
    ctx.stroke();
    ctx.restore();
   }
   frame=requestAnimationFrame(draw);
  };
  frame=requestAnimationFrame(draw);
  return()=>cancelAnimationFrame(frame);
 },[samples,pulse]);
 return <canvas ref={canvas} className="zonyx-party-wave" aria-hidden="true"/>;
}
