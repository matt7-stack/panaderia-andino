'use strict';
// Synthetic, checksum-valid retail barcodes; no business or customer data.
const l=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const invert=p=>[...p].map(v=>v==='1'?'0':'1').join('');
const r=l.map(invert),g=r.map(p=>[...p].reverse().join(''));
const parity=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
function ean13(code){return '101'+[...code.slice(1,7)].map((n,i)=>(parity[Number(code[0])][i]==='L'?l:g)[Number(n)]).join('')+'01010'+[...code.slice(7)].map(n=>r[Number(n)]).join('')+'101';}
function ean8(code){return '101'+[...code.slice(0,4)].map(n=>l[Number(n)]).join('')+'01010'+[...code.slice(4)].map(n=>r[Number(n)]).join('')+'101';}
function code128(s,z){
 const codes=[104,...[...s].map(c=>c.charCodeAt(0)-32)];
 codes.push(codes.reduce((sum,v,i)=>sum+v*(i||1),0)%103,106);
 return codes.flatMap(value=>Array.from(z.Code128Reader.CODE_PATTERNS[value]).map((width,i)=>(i%2?'0':'1').repeat(width))).join('');
}
function image(pattern,{scale=4,margin=14,height=240}={}){
 const bits='0'.repeat(margin)+pattern+'0'.repeat(margin),width=bits.length*scale,data=new Uint8ClampedArray(width*height*4).fill(255);
 for(let y=25;y<height-25;y++)for(let i=0;i<bits.length;i++)if(bits[i]==='1')for(let x=i*scale;x<(i+1)*scale;x++){const p=(y*width+x)*4;data[p]=data[p+1]=data[p+2]=0;}
 return {data,width,height};
}
module.exports={ean13,ean8,code128,image};
