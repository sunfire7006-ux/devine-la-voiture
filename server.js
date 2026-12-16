import http from 'node:http';
import fs from 'node:fs';
import { TikTokLiveConnection } from 'tiktok-live-connector';

const PORT = process.env.PORT || 3000;
const KEY = process.env.ADMIN_KEY;
const SCORES = (process.env.DATA_DIR || '.') + '/scores.json';
const ROUND_S = 40;

// Bibliothèque : constructeurs automobiles uniquement. "Nom|alias|alias"
const BRANDS = `Abarth;Acura;Alfa Romeo|alfa;Alpine;Aston Martin|aston;Audi;Bentley;BMW;Bugatti;Buick;BYD;Cadillac;Chevrolet|chevy;Chrysler;Citroën;Cupra;Dacia;Dodge;DS Automobiles|ds;Ferrari;Fiat;Ford;Genesis;GMC;Honda;Hyundai;Infiniti;Jaguar;Jeep;Kia;Koenigsegg;Lamborghini|lambo;Lancia;Land Rover;Lexus;Lincoln;Lotus;Maserati;Mazda;McLaren;Mercedes-Benz|mercedes|benz;MG;Mini;Mitsubishi;Nissan;Opel;Pagani;Peugeot;Porsche;Renault;Rolls-Royce|rolls;Seat;Škoda;Smart;Subaru;Suzuki;Tesla;Toyota;Volkswagen|vw;Volvo`
  .split(';').map(s => s.split('|'));

const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Logos : fichiers à la racine du dépôt, ex. bmw.png, alfa-romeo.png. Les autres noms sont ignorés.
const LOGOS = fs.readdirSync('.').flatMap(file => {
  const m = file.match(/^(.+)\.(png|jpe?g|webp|svg)$/i);
  const b = m && BRANDS.find(b => b.some(n => norm(n) === norm(m[1])));
  return b ? [{ file, brand: b }] : [];
});

let scores = {};
try { scores = JSON.parse(fs.readFileSync(SCORES)); } catch {}
let round = null, deck = [], n = 0, auto = true, timer, tiktok, status = 'Non connecté';
const clients = new Set();

const state = () => {
  const r = round;
  const name = r?.brand[0];
  return {
    id: r?.id, over: r?.over, winner: r?.winner, status, total: LOGOS.length,
    progress: r ? (r.over ? 1 : Math.min(0.95, (Date.now() - r.start) / 1000 / ROUND_S + r.boost)) : 0,
    answer: r?.over ? name : null,
    hint: r ? [...name].map((c, i) => (r.over || r.shown.has(i) || !/\p{L}/u.test(c) ? c : '_')).join('') : '',
    top: Object.values(scores).sort((a, b) => b.pts - a.pts).slice(0, 5),
    last: r?.last
  };
};
const push = () => { const d = `data: ${JSON.stringify(state())}\n\n`; clients.forEach(c => c.write(d)); };

function next() {
  clearTimeout(timer);
  if (!LOGOS.length) return;
  if (!deck.length) deck = [...LOGOS].sort(() => Math.random() - 0.5);
  round = { ...deck.pop(), id: ++n, start: Date.now(), boost: 0, shown: new Set() };
  timer = setTimeout(() => end(null), ROUND_S * 1000);
  push();
}
function end(winner) {
  if (!round || round.over) return;
  clearTimeout(timer);
  Object.assign(round, { over: true, winner });
  if (auto) timer = setTimeout(next, 7000);
  push();
}
function hint() {
  if (!round || round.over) return;
  const hidden = [...round.brand[0]].map((c, i) => i).filter(i => /\p{L}/u.test(round.brand[0][i]) && !round.shown.has(i));
  if (hidden.length > 1) round.shown.add(hidden[Math.floor(Math.random() * hidden.length)]);
}
function chat(id, nick, text) {
  if (!round || round.over || !round.brand.some(b => norm(b) === norm(text))) return;
  const pts = Math.max(20, Math.round(100 * (1 - state().progress)));
  const p = (scores[id] ||= { nick, pts: 0 });
  p.nick = nick; p.pts += pts;
  fs.writeFile(SCORES, JSON.stringify(scores), () => {});
  end({ nick, pts });
}
function gift(nick, coins) {
  if (!round || round.over) return;
  round.boost += coins >= 10 ? 0.2 : 0.08;
  if (coins >= 10) hint();
  round.last = `${nick} a offert un coup de pouce`;
  push();
}

async function connect(user) {
  tiktok?.disconnect();
  const t = (tiktok = new TikTokLiveConnection(user, { enableExtendedGiftInfo: true, processInitialData: false, signApiKey: process.env.SIGN_API_KEY }));
  const who = d => [d.user?.uniqueId || d.uniqueId, d.user?.nickname || d.nickname || d.user?.uniqueId || d.uniqueId];
  t.on('chat', d => chat(...who(d), d.comment));
  t.on('gift', d => {
    const g = d.giftDetails || d;
    if (g.giftType === 1 && !d.repeatEnd) return; // attend la fin de la série
    gift(who(d)[1], (g.diamondCount || 1) * (d.repeatCount || 1));
  });
  t.on('disconnected', () => { status = 'Déconnecté'; push(); });
  t.on('error', e => console.error(e));
  try { await t.connect(); status = `Connecté à @${user}`; }
  catch (e) { status = `Échec : ${e.message}. Vérifie que le live est lancé.`; }
  push();
}

const head = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;800&display=swap" rel="stylesheet">
<style>*{box-sizing:border-box}body{margin:0;font:500 22px 'Barlow Condensed',sans-serif;color:#fff}`;

const OVERLAY = head + `
body{width:100vw;max-width:56.25vh;margin:auto;padding:3vh 5%;text-align:center;background:#14213a}
h1{font:800 6vh 'Barlow Condensed';margin:0}
canvas{width:80%;aspect-ratio:1;background:#fff;border-radius:50%;border:1vh solid #aab4c4;margin:2vh 0}
#rev{height:1.4vh;background:#ffffff22}#rev i{display:block;height:100%;background:linear-gradient(90deg,#4cc9f0 70%,#ef233c 70%);background-size:80vw}
#plate{margin:2vh 0;background:#fff;color:#111;border-inline:1.6em solid #1d4ed8;border-radius:8px;font:800 4.5vh 'Barlow Condensed';letter-spacing:.2em;white-space:pre}
li{display:flex;justify-content:space-between;border-bottom:1px solid #fff3;padding:.3vh}ol{padding:0;font-size:2.6vh}#msg{font-size:3vh;min-height:4vh}</style>
<h1>Devine la marque auto</h1><canvas width="600" height="600"></canvas><div id="rev"><i></i></div><div id="plate">?</div><div id="msg">Écris la marque dans le chat</div><ol></ol>
<script>
const $=s=>document.querySelector(s),x=$('canvas').getContext('2d'),tiny=document.createElement('canvas');let id,img,S={};
function draw(){if(!img?.complete||!img.width)return;const p=S.progress,s=Math.round(8+Math.pow(p,2)*392);tiny.width=tiny.height=s;
const t=tiny.getContext('2d'),k=Math.min(s/img.width,s/img.height)*.7,w=img.width*k,h=img.height*k;t.drawImage(img,(s-w)/2,(s-h)/2,w,h);
x.clearRect(0,0,600,600);x.imageSmoothingEnabled=p>=1;x.drawImage(tiny,0,0,600,600)}
new EventSource('/events').onmessage=e=>{S=JSON.parse(e.data);if(S.id&&S.id!==id){id=S.id;img=new Image();img.onload=draw;img.src='/logo?'+id}
draw();$('#rev i').style.width=S.progress*100+'%';$('#plate').textContent=S.hint||'?';
$('#msg').textContent=S.over?(S.winner?S.winner.nick+' trouve : +'+S.winner.pts:'Personne n’a trouvé'):(S.last||'Écris la marque dans le chat');
$('ol').replaceChildren(...S.top.map((p,i)=>{const l=document.createElement('li');for(const v of [i+1+'. '+p.nick,p.pts+' pts']){const b=document.createElement('span');b.textContent=v;l.append(b)}return l}))}
</script>`;

const ADMIN = head + `body{padding:20px;max-width:480px;margin:auto;background:#14213a}input,button{font:inherit;width:100%;padding:12px;margin:5px 0;border-radius:8px;border:0}button{background:#4cc9f0;color:#111}</style>
<h1>Administration</h1><input id="key" type="password" placeholder="Clé admin"><input id="v" placeholder="Pseudo TikTok ou réponse de test">
<div></div><p></p><script>
for(const [a,l] of [['connect','Connecter au live'],['next','Manche suivante'],['hint','Donner un indice'],['reveal','Révéler'],['auto','Enchaînement auto : oui/non'],['test','Tester une réponse'],['gift','Tester un cadeau'],['reset','Remettre le classement à zéro']]){
const b=document.createElement('button');b.textContent=l;b.onclick=async()=>{const r=await fetch('/admin',{method:'POST',body:JSON.stringify({a,key:key.value,v:v.value})});document.querySelector('p').textContent=await r.text()};document.querySelector('div').append(b)}
</script>`;

const actions = {
  connect: v => { connect(v.replace('@', '').trim()); return 'Connexion en cours…'; },
  next, reveal: () => end(null), hint: () => { hint(); push(); },
  auto: () => `Enchaînement auto : ${(auto = !auto) ? 'oui' : 'non'}`,
  test: v => chat('test', 'Testeur', v), gift: () => gift('Testeur', 10),
  reset: () => { scores = {}; fs.writeFile(SCORES, '{}', () => {}); push(); }
};

http.createServer((req, res) => {
  const path = req.url.split('?')[0];
  const send = (body, type = 'text/html; charset=utf-8', code = 200) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
  if (path === '/') return send(OVERLAY);
  if (path === '/admin' && req.method === 'GET') return send(ADMIN);
  if (path === '/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }); clients.add(res); req.on('close', () => clients.delete(res)); return push(); }
  if (path === '/logo' && round) {
    const ext = round.file.split('.').pop().toLowerCase();
    return send(fs.readFileSync(round.file), ext === 'svg' ? 'image/svg+xml' : `image/${ext}`);
  }
  if (path === '/admin') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 2000) req.destroy(); });
    req.on('end', () => {
      try {
        const { a, key, v } = JSON.parse(body);
        if (!KEY || key !== KEY) return send('Clé refusée (variable ADMIN_KEY)', 'text/plain; charset=utf-8', 403);
        const out = actions[a]?.(v || '');
        send(out || (LOGOS.length ? `OK. ${status}` : 'Aucun logo trouvé dans le dépôt'), 'text/plain; charset=utf-8');
      } catch { send('Requête invalide', 'text/plain', 400); }
    });
    return;
  }
  send('Introuvable', 'text/plain', 404);
}).listen(PORT);

setInterval(() => { if (round && !round.over) push(); }, 500);
