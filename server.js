import express from 'express';
import path from 'path';
import fs from 'fs';
import bodyParser from 'body-parser';
import cookieParser from 'cookie-parser';
import { fileURLToPath } from 'url';
import { customAlphabet } from 'nanoid';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(bodyParser.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const nano = customAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 8);

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify({
  users: [{id:'u1', name:'Demo User', email:'demo@rb.app', city:'Moscow'}],
  partners: [{id:'p1', name:'Cafe Demo', city:'Moscow', inn:'7700000000', status:'approved'}],
  rentals: [],
  redemptions: [],
  transactions: [{id:'t1', user_id:'u1', kind:'earn', amount:5000, created_at:new Date().toISOString(), meta:{source:'seed'}}]
}, null, 2));

function load(){ return JSON.parse(fs.readFileSync(DB_FILE, 'utf-8')); }
function save(db){ fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); }
function balanceOf(db, uid){
  const earn = db.transactions.filter(t=>t.user_id===uid && t.kind==='earn').reduce((a,b)=>a+b.amount,0);
  const red = db.transactions.filter(t=>t.user_id===uid && t.kind==='redeem').reduce((a,b)=>a+b.amount,0);
  return earn-red;
}

app.get('/api/health', (req,res)=> res.json({ok:true}));
app.get('/api/partners', (req,res)=> { const db=load(); res.json(db.partners.filter(p=>p.status!=='disabled')); });

// Rentals
app.post('/api/rentals', (req,res)=>{
  const db = load();
  const { user_id='u1', amount, rent_month, file_url='mock://file' } = req.body||{};
  if (!amount || !rent_month) return res.status(400).json({error:'amount & rent_month required'});
  if (db.rentals.find(r=>r.user_id===user_id && r.rent_month===rent_month)) return res.status(400).json({error:'already uploaded for this month'});
  const id = 'r'+nano();
  db.rentals.push({id, user_id, amount, rent_month, file_url, status:'pending', created_at: new Date().toISOString()});
  save(db);
  res.json({ok:true, id});
});

// Admin review
app.post('/api/admin/rentals/:id/review', (req,res)=>{
  const db = load();
  const { id } = req.params;
  const { decision='approve' } = req.body||{};
  const r = db.rentals.find(x=>x.id===id);
  if (!r) return res.status(404).json({error:'not found'});
  if (r.status!=='pending') return res.status(400).json({error:'already reviewed'});
  r.status = decision==='approve' ? 'approved' : 'rejected';
  r.reviewed_at = new Date().toISOString();
  if (r.status==='approved'){
    db.transactions.push({id:'t'+nano(), user_id:r.user_id, partner_id:null, kind:'earn', amount:r.amount, created_at:new Date().toISOString(), meta:{rental_id:r.id}});
  }
  save(db);
  res.json({ok:true, status:r.status});
});

app.get('/api/dev/rentals', (req,res)=>{ const db=load(); res.json(db.rentals); });

// Balance
app.get('/api/balance', (req,res)=>{ const db=load(); res.json({balance: balanceOf(db, 'u1')}); });
app.get('/api/transactions', (req,res)=>{ const db=load(); res.json(db.transactions.filter(t=>t.user_id==='u1')); });

// Redemptions
app.post('/api/redemptions', (req,res)=>{
  const db = load();
  const { partner_id, amount } = req.body||{};
  if (!partner_id || !amount) return res.status(400).json({error:'partner_id & amount required'});
  const bal = balanceOf(db,'u1');
  if (bal < 200) return res.status(400).json({error:'min threshold 200'});
  if (amount > bal) return res.status(400).json({error:'insufficient balance'});
  const code = nano().slice(0,4) + '-' + nano().slice(0,4);
  const id = 'rd'+nano();
  const expires_at = new Date(Date.now()+10*60*1000).toISOString();
  db.redemptions.push({id, user_id:'u1', partner_id, amount, code, expires_at, status:'pending', created_at:new Date().toISOString()});
  save(db);
  res.json({id, code, expires_at, amount, partner_id});
});

app.post('/api/partners/confirm', (req,res)=>{
  const db = load();
  const { code } = req.body||{};
  const r = db.redemptions.find(x=>x.code===code);
  if (!r) return res.status(404).json({error:'not found'});
  if (new Date(r.expires_at).getTime() < Date.now()) return res.status(400).json({error:'expired'});
  if (r.status!=='pending') return res.status(400).json({error:'already used'});
  r.status='confirmed';
  db.transactions.push({id:'t'+nano(), user_id:r.user_id, partner_id:r.partner_id, kind:'redeem', amount:r.amount, created_at:new Date().toISOString(), meta:{redemption_id:r.id}});
  save(db);
  res.json({ok:true});
});

// UI routes
app.get('/', (req,res)=> res.sendFile(path.join(__dirname,'public','index.html')));
app.get('/user', (req,res)=> res.sendFile(path.join(__dirname,'public','user.html')));
app.get('/partner', (req,res)=> res.sendFile(path.join(__dirname,'public','partner.html')));
app.get('/admin', (req,res)=> res.sendFile(path.join(__dirname,'public','admin.html')));

const PORT = process.env.PORT || 8080;
app.listen(PORT, ()=> console.log('RENTBACK demo on http://localhost:'+PORT));
