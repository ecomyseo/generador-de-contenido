/**
 * test-buscar.js — buscar y reemplazar, y estimacion de coste.
 *
 * Lo que mas se vigila aqui es el REEMPLAZO, porque sobre 200 planos no tiene
 * vuelta atras: que simular no toque nada, que el punto se busque literal (o
 * "1.2" encontraria "132"), y sobre todo que avise de los planos cuya voz YA
 * ESTA GENERADA — cambiar el texto no cambia el audio, y ese plano seguiria
 * sonando como antes sin que nada lo diga.
 *
 * No gasta API ni toca disco.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const buscar=require('./server/buscar');
const costes=require('./server/costes');
let ok=0,mal=0;
const c=(t,x,d)=>{ if(x){ok++;console.log('  OK  '+t);} else {mal++;console.log('  !!  '+t+(d?'  '+d:''));} };

const ep={shots:[
 {id:'a',key:'1.1',narration:['El rey Alfonso llego. El rey se fue.'],titles:['El rey'],imagePrompt:'a king',voiceFile:'v.mp3'},
 {id:'b',key:'1.2',narration:['Sin nada que ver.'],titles:[],imagePrompt:'a field'},
]};
const r=buscar.buscar(ep,'rey');
c('encuentra todas las apariciones', r.total===3, 'total='+r.total);
c('las agrupa por plano', r.planos.length===1&&r.planos[0].key==='1.1');
c('avisa de que ese plano ya tiene voz', r.planos[0].tieneVoz===true);
c('busca sin distinguir mayusculas', buscar.buscar(ep,'REY').total===3);
c('con sensible SI distingue', buscar.buscar(ep,'REY',{sensible:true}).total===0);
c('palabra entera no caza dentro de otra', buscar.buscar(ep,'re',{palabraEntera:true}).total===0);
c('el punto se busca literal, no como comodin', buscar.buscar(ep,'1.2').total===0);
c('se puede limitar a un campo', buscar.buscar(ep,'rey',{campos:['titles']}).total===1);

const copia=JSON.parse(JSON.stringify(ep));
const sim=buscar.reemplazar(copia,'rey','conde',{simular:true});
c('simular NO toca nada', copia.shots[0].narration[0].includes('rey'));
c('simular cuenta bien', sim.cambios===3, 'cambios='+sim.cambios);
c('simular avisa de la voz desfasada', sim.vozDesfasada.length===1);
const real=buscar.reemplazar(copia,'rey','conde',{});
c('reemplaza de verdad', copia.shots[0].narration[0]==='El conde Alfonso llego. El conde se fue.', copia.shots[0].narration[0]);
c('y avisa igual de la voz', real.vozDesfasada.length===1);

const s={providers:{image:'gemini',video:'gemini',voice:'elevenlabs',upscale:'freepik',text:'claude'},
 style:{variantsPerShot:3},languages:{subtitles:['es','en']}};
const im=costes.estimar({operacion:'imagenes',episode:ep,settings:s,soloFaltantes:false});
c('estima imagenes (2 planos x 3)', im.unidades===6, 'unidades='+im.unidades);
/* Animar exige tener imagen elegida: sin ella el coste es CERO, que es lo
   correcto y merece su propia comprobacion. */
c('sin imagen elegida, animar no cuesta nada',
  costes.estimar({operacion:'video',episode:ep,settings:s,soloFaltantes:false}).total===0);
const conImg={shots:ep.shots.map(x=>Object.assign({},x,{selectedImage:'i.jpg'}))};
const vi=costes.estimar({operacion:'video',episode:conImg,settings:s,soloFaltantes:false});
c('el video sale mas caro que las imagenes', vi.total>im.total, 'video='+vi.total+' img='+im.total);
c('un proveedor local sale gratis',
  costes.estimar({operacion:'imagenes',episode:ep,settings:Object.assign({},s,{providers:Object.assign({},s.providers,{image:'comfyui'})}),soloFaltantes:false}).total===0);
c('euros() no dice "0 centimos"', !/^~0 /.test(costes.euros(0.004)), costes.euros(0.004));
const todo=costes.estimarTodo({episode:ep,settings:s,soloFaltantes:false});
c('el total suma las partes', Math.abs(todo.total-todo.partes.reduce((a,p)=>a+p.total,0))<1e-9);
console.log(mal?'\n  '+mal+' FALLAN':'\n  '+ok+' bien, 0 mal');
process.exit(mal?1:0);
