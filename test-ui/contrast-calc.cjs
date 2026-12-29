function hex(h){h=h.replace('#','');if(h.length===3)h=h.split('').map(c=>c+c).join('');const n=parseInt(h,16);return [(n>>16)&255,(n>>8)&255,n&255];}
function lin(v){v/=255;return v<=0.04045?v/12.92:Math.pow((v+0.055)/1.055,2.4);}
function lum(rgb){const [r,g,b]=rgb.map(lin);return 0.2126*r+0.7152*g+0.0722*b;}
function cr(a,b){const l1=lum(a),l2=lum(b);return ((Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05));}
function mix(a,b,w){return a.map((v,i)=>v*w+b[i]*(1-w));}
function over(fg,alpha,bg){return fg.map((v,i)=>v*alpha+bg[i]*(1-alpha));}
function css(rgb){return '#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');}
const themes={milk:{theme:'#4d4ed8',capsule:'#5b5ce6',card:'#ffffff',base:'#f7f6fc',primary:'#1d1f40',caption:'#565c82',secondary:'#474d78',rail:'#eeecf8'},jade:{theme:'#2e478c',capsule:'#2e478c',card:'#fdfcf8',base:'#f5f4ef',primary:'#1b1f2a',caption:'#545c72',secondary:'#4a5268',rail:'#ebe8de'}};
for(const [n,t] of Object.entries(themes)){
  const card=hex(t.card);
  const line=mix(hex(t.theme),card,0.72);
  const oldLine=over(hex(t.capsule),0.14,card);
  console.log(n, 'error light #c0362c',cr(hex('#c0362c'),card).toFixed(2),'| before #ff9b9b',cr(hex('#ff9b9b'),card).toFixed(2),'#ffb3b3',cr(hex('#ffb3b3'),card).toFixed(2));
  console.log('  control border', css(line), cr(line,card).toFixed(2)+':1','| before capsule alpha .14',css(oldLine),cr(oldLine,card).toFixed(2)+':1');
  console.log('  text: primary',cr(hex(t.primary),card).toFixed(2),'secondary',cr(hex(t.secondary),card).toFixed(2),'caption',cr(hex(t.caption),card).toFixed(2),'theme',cr(hex(t.theme),card).toFixed(2));
  const base=hex(t.base); const oldText=over(hex(t.caption),0.72,base); console.log('  introSkip old(caption@.72 over base)',cr(oldText,base).toFixed(2),'| new(primary over 88% base over black wallpaper)', cr(hex(t.primary), mix(base,[0,0,0],0.88)).toFixed(2), '| new over base', cr(hex(t.primary),base).toFixed(2));
  const rail=hex(t.rail); const sec=hex(t.secondary); console.log('  quick old(secondary@.82 over rail)',cr(over(sec,0.82,rail),rail).toFixed(2),'| new',cr(sec,rail).toFixed(2));
}
console.log('dark err #ffb3b3 on menu #1d1327', cr(hex('#ffb3b3'),hex('#1d1327')).toFixed(2), '| import #ff9b9b', cr(hex('#ff9b9b'),hex('#1d1327')).toFixed(2));
console.log('dark control border rgba(245,143,171,.46) over #1d1327', cr(over(hex('#f58fab'),0.46,hex('#1d1327')),hex('#1d1327')).toFixed(2));
console.log('white on light primary buttons milk #5b5ce6', cr(hex('#ffffff'),hex('#5b5ce6')).toFixed(2), '#4d4ed8', cr(hex('#ffffff'),hex('#4d4ed8')).toFixed(2), '| jade #2e478c', cr(hex('#ffffff'),hex('#2e478c')).toFixed(2));
