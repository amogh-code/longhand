import sharp from 'sharp';
import { load } from './debug.mjs';
import { measureInk } from '../src/engine/engine.js';
const f=process.argv[2]; const im=await load(f.includes("/")?f:`/tmp/data/gnhk/pages/${f}.jpg`); const m=measureInk(im.data,im.w,im.h);
const c=m.coarse; console.log(f,{s:c.s,noise:c.noise,ink:c.ink,xh:m.xhCoarse*m.k1,tilt:c.tilt, across:c.across&&{n:c.across.rules.length,lined:c.across.lined,gap:c.across.gap,level:c.across.level}, down:c.down&&{n:c.down.rules.length,lined:c.down.lined,gap:c.down.gap}, outline:m.outline.quad.map(p=>p.map(Math.round)), sides:m.outline.sides});
const rgb=Buffer.alloc(c.w*c.h*3); for(let i=0;i<c.w*c.h;i++){const v=255-255*Math.min(1,c.D[i]*1.5); rgb[i*3]=v; rgb[i*3+1]=v; rgb[i*3+2]=v; if(c.comps.labels[i]){rgb[i*3]=200;rgb[i*3+1]=20;rgb[i*3+2]=20;}}
if(c.across) for(const r of c.across.rules) for(let x=0;x<c.w;x++){const y=Math.round(c.across.pathAt(r,x)); if(y>=0&&y<c.h){const p=(y*c.w+x)*3; rgb[p]=0;rgb[p+1]=140;rgb[p+2]=255;}}
await sharp(rgb,{raw:{width:c.w,height:c.h,channels:3}}).jpeg().toFile(`/tmp/work/c_${f.split("/").pop().replace(".jpg","")}.jpg`);
