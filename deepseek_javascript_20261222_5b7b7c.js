// ========== SUPABASE CONFIG ==========
const SUPABASE_URL = 'https://ytihobstbiztqrxhpmhe.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_pGOd1W4iSCR8Vk7fPT3BFw_oMoz8jwO';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const LS = { dark:'bs_dark' };
const SHOP = 'MS Glowing';
const DISTRICTS = ['Ampara','Anuradhapura','Badulla','Batticaloa','Colombo','Galle','Gampaha','Hambantota','Jaffna','Kalutara','Kandy','Kegalle','Kilinochchi','Kurunegala','Mannar','Matale','Matara','Monaragala','Mullaitivu','Nuwara Eliya','Polonnaruwa','Puttalam','Ratnapura','Trincomalee','Vavuniya'];

const state = {
  user:null,
  orders:[], items:[], ranges:[], couriers:[], customers:[], logs:[], roles:[],
  settings: { order_number:{next:1000,prefix:''}, courier:{default_name:'',default_charge:0}, messages:{confirm:'',dispatch:'',delivered:''} },
  filter:'all', search:'', editingId:null, loading:false, selectedPending:new Set(),
  currentScreen:'login', editingItemId:null, formCart:[], stockEdits:{}
};
let qrScanner = null, modalOnSave = null, scanTarget = null;

const el = id => document.getElementById(id);
const num = n => Number(n)||0;
const esc = s => String(s==null?'':s).replace(/[&<>"']/g, m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const fmtRs = n => 'Rs ' + num(n).toLocaleString('en-US');
const fmtDate = iso => { if(!iso) return '-'; const d=new Date(iso); if(isNaN(d)) return '-'; return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}); };
const fmtDateTime = iso => { if(!iso) return '-'; const d=new Date(iso); if(isNaN(d)) return '-'; return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short'})+' '+d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}); };
const initials = n => { if(!n) return '?'; const p=String(n).trim().split(/\s+/); return (p[0][0]+(p[1]?p[1][0]:'')).toUpperCase(); };
const normPhone = p => String(p||'').replace(/\D/g,'').slice(-9);
function waNumber(p){ let d=String(p||'').replace(/\D/g,''); if(d.startsWith('0')) d='94'+d.slice(1); else if(!d.startsWith('94')) d='94'+d; return d; }
function waLink(phone, text){ return 'https://wa.me/'+waNumber(phone)+'?text='+encodeURIComponent(text||''); }
function formatPhoneForCourier(p){ let d=String(p||'').replace(/\D/g,''); if (d.length===10 && d.startsWith('0')) d=d.slice(1); return d; }

function toast(msg, type){ const t=el('toast'); t.textContent=msg; t.className='toast show '+(type||''); clearTimeout(t._t); t._t=setTimeout(()=>t.className='toast',2400); }
function setLoading(show, text){ state.loading=!!show; el('loading').classList.toggle('show', !!show); if(text) el('loadingText').textContent=text; }
function toggleTheme(){ const dark = document.documentElement.getAttribute('data-theme')==='dark'; if (dark){ document.documentElement.removeAttribute('data-theme'); localStorage.setItem(LS.dark,'0'); } else { document.documentElement.setAttribute('data-theme','dark'); localStorage.setItem(LS.dark,'1'); } updateThemeBtn(); }
function updateThemeBtn(){ if(el('themeBtn')) el('themeBtn').textContent = document.documentElement.getAttribute('data-theme')==='dark' ? '☀️' : '🌙'; }
function openModal(title, bodyHtml, onSave, saveText){ el('modalTitle').textContent=title; el('modalBody').innerHTML=bodyHtml; modalOnSave=onSave||null; el('modalSaveBtn').textContent=saveText||'Save'; el('modalOverlay').hidden=false; }
function closeModal(){ el('modalOverlay').hidden=true; modalOnSave=null; }
async function modalSaveClick(){ if(typeof modalOnSave!=='function'){ closeModal(); return; } const btn=el('modalSaveBtn'); btn.disabled=true; try{ await modalOnSave(); } catch(e){ toast(e.message||'Error','error'); } finally{ btn.disabled=false; } }

// ===== SUPABASE HELPERS =====
async function fetchCoreData(){
  const [orders, items, ranges, couriers, customers] = await Promise.all([
    sb.from('orders').select('*').order('created_at',{ascending:false}).limit(500),
    sb.from('items').select('*').order('name'),
    sb.from('waybill_ranges').select('*').order('created_at'),
    sb.from('couriers').select('*').order('name'),
    sb.from('customers').select('*').order('updated_at',{ascending:false}).limit(1000)
  ]);
  if (orders.error) throw orders.error;
  state.orders=orders.data||[]; state.items=items.data||[]; state.ranges=ranges.data||[];
  state.couriers=couriers.data||[]; state.customers=customers.data||[];
}
async function loadSettings(){
  const { data, error } = await sb.from('settings').select('*');
  if (error){ console.error(error); return; }
  (data||[]).forEach(s=>{
    if (s.key==='order_number') state.settings.order_number = s.value || { next:1000, prefix:'' };
    if (s.key==='courier') state.settings.courier = s.value || { default_name:'', default_charge:0 };
    if (s.key==='messages') state.settings.messages = s.value || { confirm:'', dispatch:'', delivered:'' };
  });
}
async function saveSettings(key, value){
  const { error } = await sb.from('settings').upsert({ key, value, updated_at:new Date().toISOString() }, { onConflict:'key' });
  if (error) throw error;
  state.settings[key] = value;
}
async function loadAdminData(){
  if (!state.user || state.user.role!=='admin') return;
  const [logs, roles] = await Promise.all([
    sb.from('activity_logs').select('*').order('timestamp',{ascending:false}).limit(100),
    sb.from('user_roles').select('*').order('username')
  ]);
  state.logs=logs.data||[]; state.roles=roles.data||[];
}
async function logActivity(action, details){
  try { await sb.from('activity_logs').insert({ username: state.user?state.user.email:'system', action, details: details||'' }); } catch(e){ console.error(e); }
}
async function upsertCustomer(data){
  const phone = String(data.receiver_phone||'').trim();
  if (!phone) return;
  try { await sb.from('customers').upsert({ phone, name:data.receiver_name||'', address:data.delivery_address||'', district:data.district||'', city:data.city||'', updated_at:new Date().toISOString() }, { onConflict:'phone' }); } catch(e){ console.error(e); }
}
async function adjustStock(itemId, delta){
  if (!itemId || !delta) return;
  const item = state.items.find(i=>String(i.id)===String(itemId));
  if (!item) return;
  const newStock = num(item.stock) + delta;
  await sb.from('items').update({ stock: newStock }).eq('id', itemId);
  item.stock = newStock;
}

// ===== AUTH =====
async function checkSession(){
  const { data: { session } } = await sb.auth.getSession();
  if (session && session.user){
    const email = session.user.email;
    const { data: roleData } = await sb.from('user_roles').select('*').eq('username', email).maybeSingle();
    state.user = { email, role: roleData?roleData.role:'user', name: roleData?roleData.full_name:email, id: session.user.id };
    return true;
  }
  return false;
}
async function doLogin(){
  const email = el('loginEmail').value.trim();
  const password = el('loginPass').value.trim();
  const errorBox = el('loginError');
  errorBox.style.display='none';
  if (!email || !password){ errorBox.textContent='⚠️ Enter email & password'; errorBox.style.display='block'; return; }
  setLoading(true,'Logging in...');
  try {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    const { data: roleData } = await sb.from('user_roles').select('*').eq('username', email).maybeSingle();
    state.user = { email, role: roleData?roleData.role:'user', name: roleData?roleData.full_name:email, id: data.user.id };
    await initApp();
  } catch(e){ errorBox.textContent='❌ '+e.message; errorBox.style.display='block'; toast('❌ '+e.message,'error'); }
  finally{ setLoading(false); }
}
async function logout(){ if (!confirm('Logout?')) return; await sb.auth.signOut(); state.user=null; location.reload(); }

async function changeMyPassword(){
  const p1 = el('myNewPass').value.trim();
  const p2 = el('myNewPass2').value.trim();
  if (!p1 || p1.length < 6){ toast('Password min 6 chars','error'); return; }
  if (p1 !== p2){ toast('Passwords do not match','error'); return; }
  setLoading(true,'Updating password...');
  try {
    const { error } = await sb.auth.updateUser({ password: p1 });
    if (error) throw error;
    el('myNewPass').value=''; el('myNewPass2').value='';
    await logActivity('password_change','Own password changed');
    toast('✅ Password updated');
  } catch(e){ toast('❌ '+e.message,'error'); }
  finally{ setLoading(false); }
}

function showScreen(name){
  state.currentScreen = name;
  document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));
  const s = el('screen-'+name); if (s) s.classList.add('active');
  const titles = { dashboard:'Home', form:'Add Order', orders:'Orders', detail:'Order', export:'Export', admin:'Admin' };
  if (el('headerTitle')) el('headerTitle').textContent = titles[name] || 'MS Glowing';
  document.querySelectorAll('.nav button').forEach(b=>b.classList.toggle('active', b.dataset.screen===name || (name==='detail'&&b.dataset.screen==='orders')));
  window.scrollTo({top:0,behavior:'smooth'});
  if (name==='export') renderExportPreview();
  if (name==='admin'){ const active = document.querySelector('#screen-admin .chip.active'); switchAdminTab(active?active.id.replace('atab-',''):'items'); }
}

async function initApp(){
  el('screen-login').classList.remove('active');
  el('mainHeader').hidden = false;
  el('bottomBar').hidden = false;
  el('fab').hidden = false;
  const admin = state.user.role === 'admin';
  el('headerSubtitle').textContent = state.user.name + ' (' + state.user.role + ')';
  el('navAdminBtn').innerHTML = '<span class="nav-icon">'+(admin?'⚙️':'📦')+'</span>'+(admin?'Admin':'Stock');
  ['ranges','couriers','users','customers','logs','settings','stock'].forEach(t=>{
    const btn = el('atab-'+t); if (btn) btn.style.display = admin ? '' : 'none';
  });
  setLoading(true,'Loading...');
  try {
    await loadSettings(); await fetchCoreData();
    if (admin) await loadAdminData();
    populateAllSelects(); renderAll(); renderSettingsForm();
    showScreen('dashboard');
  } catch(e){ toast('Load error: '+e.message,'error'); }
  finally{ setLoading(false); }
}
async function refreshData(){
  setLoading(true,'Refreshing...');
  try {
    await loadSettings(); await fetchCoreData();
    if (state.user.role==='admin') await loadAdminData();
    populateAllSelects(); renderAll(); renderSettingsForm();
    if (state.currentScreen==='export') renderExportPreview();
    if (state.currentScreen==='admin'){ const active = document.querySelector('#screen-admin .chip.active'); switchAdminTab(active?active.id.replace('atab-',''):'items'); }
    toast('✅ Refreshed');
  } catch(e){ toast(e.message,'error'); }
  finally{ setLoading(false); }
}

function previewNextOrderNumber(){ const cfg = state.settings.order_number||{next:1000,prefix:''}; return (cfg.prefix||'')+String(cfg.next); }
function fillTemplate(t, data){ return (t||'').replace(/{name}/g,data.name||'').replace(/{order_number}/g,data.order_number||'').replace(/{description}/g,data.description||'').replace(/{qty}/g,data.qty||'1').replace(/{cod}/g,data.cod||'0').replace(/{waybill}/g,data.waybill||'-').replace(/{courier}/g,data.courier||'-').replace(/{shop}/g,SHOP); }

function populateDistricts(){
  const sel = el('f_district');
  if (sel) sel.innerHTML = '<option value="">-- Select District --</option>' + DISTRICTS.map(d=>'<option value="'+d+'">'+d+'</option>').join('') + '<option value="__other__">➕ Other</option>';
}
function populateAllSelects(){
  const sel = el('f_itemSelect'); if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">-- Select item --</option>' + state.items.map(i=>'<option value="'+esc(i.id)+'">'+esc(i.name)+' (Stock: '+i.stock+' · Rs.'+(i.price)+')</option>').join('');
  if (cur) sel.value = cur;
  const rs = el('f_rangeSelect');
  if (rs){
    const curR = rs.value;
    rs.innerHTML = state.ranges.length ? state.ranges.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.label)+' ('+esc(r.start_code)+'-'+esc(r.end_code)+')</option>').join('') : '<option value="">No range</option>';
    if (curR) rs.value = curR;
    rs.hidden = !state.ranges.length;
    if (el('wbNextBtn')) el('wbNextBtn').hidden = !state.ranges.length;
  }
  if (el('courierList')) el('courierList').innerHTML = state.couriers.map(c=>'<option value="'+esc(c.name)+'">').join('');
  if (el('customerPhones')) el('customerPhones').innerHTML = state.customers.map(c=>'<option value="'+esc(c.phone)+'">').join('');
  const sc = el('set_courier_name');
  if (sc){
    const curSc = state.settings.courier?.default_name||'';
    sc.innerHTML = '<option value="">-- None --</option>' + state.couriers.map(c=>'<option value="'+esc(c.name)+'">'+esc(c.name)+' ('+fmtRs(c.charge||0)+')</option>').join('');
    if (curSc) sc.value = curSc;
  }
}
function onDistrictChange(){ const v=el('f_district').value; const o=el('f_districtOther'); if (v==='__other__'){ o.hidden=false; o.focus(); } else { o.hidden=true; o.value=''; } }
function getDistrictValue(){ const v=el('f_district').value; return v==='__other__'?el('f_districtOther').value.trim():v; }
function setDistrictValue(val){
  val = String(val||'').trim();
  const sel = el('f_district'), o = el('f_districtOther'); if (!sel) return;
  if (!val){ sel.value=''; o.hidden=true; o.value=''; return; }
  const match = DISTRICTS.find(d=>d.toLowerCase()===val.toLowerCase());
  if (match){ sel.value=match; o.hidden=true; o.value=''; } else { sel.value='__other__'; o.hidden=false; o.value=val; }
}

function renderFormCart(){
  const box = el('formCartList'), badge = el('cartCountBadge');
  if (!box) return;
  if (badge) badge.textContent = state.formCart.length;
  if (!state.formCart.length){ box.innerHTML = '<div style="font-size:12px;color:var(--faint);padding:8px;text-align:center">No items yet</div>'; return; }
  const total = state.formCart.reduce((s,c)=>s+num(c.price)*num(c.qty),0);
  box.innerHTML = state.formCart.map((c,idx)=>
    '<div class="cart-item-row"><div class="ci-name">'+esc(c.description)+'</div><div class="mini-sub">'+c.qty+' × '+fmtRs(c.price)+'</div><div style="font-weight:700">'+fmtRs(num(c.price)*num(c.qty))+'</div><button class="mini-btn danger" onclick="removeFormItem('+idx+')">✕</button></div>'
  ).join('') + '<div class="cart-total-line"><span>Total Items</span><span>'+fmtRs(total)+'</span></div>';
}
function addFormItem(){
  const desc = el('f_description').value.trim();
  const qty = Math.max(1, parseInt(el('f_quantity').value,10)||1);
  const price = num(el('f_price').value);
  const itemId = el('f_itemSelect').value||null;
  if (!desc){ toast('Description required','error'); return; }
  if (!price){ toast('Price required','error'); return; }
  const item = itemId?state.items.find(i=>String(i.id)===String(itemId)):null;
  state.formCart.push({ item_id:itemId, description:desc, qty, price, cost_price: item?num(item.cost):0 });
  el('f_description').value=''; el('f_itemSelect').value=''; el('f_quantity').value=1; el('f_price').value='';
  renderFormCart(); recalcValues();
  toast('✅ Added');
}
function removeFormItem(idx){ state.formCart.splice(idx,1); renderFormCart(); recalcValues(); }
function recalcValues(){
  if (!el('f_courierCharge')) return;
  const charge = parseFloat(el('f_courierCharge').value)||0;
  const total = state.formCart.reduce((s,c)=>s+num(c.price)*num(c.qty),0);
  el('f_actualValue').value = total;
  el('f_cod').value = total + charge;
}
function onItemSelect(){
  const id = el('f_itemSelect').value; if (!id) return;
  const it = state.items.find(i=>String(i.id)===String(id));
  if (it){
    el('f_description').value = it.name;
    const webPrice = num(it.price);
    const offerPrice = num(it.offer_price);
    const price = (offerPrice > 0 && offerPrice < webPrice) ? offerPrice : webPrice;
    el('f_price').value = price;
    recalcValues();
  }
}
function clearForm(){
  ['f_orderNumber','f_waybillId','f_receiverName','f_receiverPhone','f_deliveryAddress','f_city','f_postalCode','f_description','f_cod','f_actualValue','f_courier','f_courierCharge','f_price'].forEach(id=>{ if(el(id)) el(id).value=''; });
  if (el('f_itemSelect')) el('f_itemSelect').value='';
  if (el('f_quantity')) el('f_quantity').value='1';
  if (el('f_district')) el('f_district').value='';
  if (el('f_districtOther')){ el('f_districtOther').value=''; el('f_districtOther').hidden=true; }
  state.formCart = [];
  renderFormCart();
}
function startAdd(){
  state.editingId = null; clearForm();
  el('formTitle').textContent = '➕ Add New Order';
  el('saveBtn').textContent = '💾 Save Order';
  showScreen('form');
  setTimeout(()=>el('f_receiverName').focus(), 200);
  const cfg = state.settings.courier||{};
  if (cfg.default_name) el('f_courier').value = cfg.default_name;
  if (cfg.default_charge) el('f_courierCharge').value = cfg.default_charge;
  el('f_orderNumber').value = previewNextOrderNumber();
  autoFillWaybill();
  renderFormCart();
}
function startEdit(id){
  const o = state.orders.find(x=>x.id===id); if (!o) return;
  state.editingId = id;
  el('f_orderNumber').value = o.order_number||'';
  el('f_waybillId').value = o.waybill_id||'';
  el('f_receiverName').value = o.receiver_name||'';
  el('f_receiverPhone').value = o.receiver_phone||'';
  el('f_deliveryAddress').value = o.delivery_address||'';
  setDistrictValue(o.district||'');
  el('f_city').value = o.city||'';
  el('f_postalCode').value = o.postal_code||'';
  el('f_courier').value = o.courier||'';
  el('f_courierCharge').value = o.courier_charge||'';
  populateAllSelects();
  const qty = num(o.quantity)||1;
  const price = qty>0 ? num(o.actual_value)/qty : 0;
  state.formCart = [{ item_id:o.item_id||null, description:o.description||'', qty, price, cost_price:num(o.cost_price) }];
  renderFormCart();
  el('f_cod').value = o.cod||'';
  el('f_actualValue').value = o.actual_value||'';
  el('formTitle').textContent = '✏️ Edit Order — '+o.order_number;
  el('saveBtn').textContent = '💾 Update Order';
  showScreen('form');
}
function cancelForm(){ if (state.editingId) openDetail(state.editingId); else showScreen('dashboard'); }

async function saveOrder(){
  const name = el('f_receiverName').value.trim();
  const phone = el('f_receiverPhone').value.trim();
  if (!name || !phone){ toast('⚠️ Name & phone required','error'); return; }
  if (!state.formCart.length){
    const desc = el('f_description').value.trim();
    const price = num(el('f_price').value);
    if (desc && price){
      const itemId = el('f_itemSelect').value||null;
      const item = itemId?state.items.find(i=>String(i.id)===String(itemId)):null;
      state.formCart.push({ item_id:itemId, description:desc, qty:Math.max(1,parseInt(el('f_quantity').value,10)||1), price, cost_price:item?num(item.cost):0 });
    } else { toast('⚠️ Add at least one item','error'); return; }
  }
  const baseOrderNum = el('f_orderNumber').value.trim() || previewNextOrderNumber();
  const charge = parseFloat(el('f_courierCharge').value)||0;
  const now = new Date().toISOString();
  setLoading(true, state.editingId?'Updating...':'Saving...');
  try {
    if (state.editingId){
      const o = state.orders.find(x=>x.id===state.editingId);
      const c = state.formCart[0];
      if (!o||!c){ toast('Nothing to update','error'); return; }
      const oldQty = num(o.quantity), newQty = num(c.qty);
      if (o.stock_deducted && o.item_id && oldQty!==newQty) await adjustStock(o.item_id, oldQty-newQty);
      const data = {
        order_number: baseOrderNum, order_group: o.order_group || baseOrderNum,
        waybill_id: el('f_waybillId').value.trim()||null,
        receiver_name: name, receiver_phone: phone,
        delivery_address: el('f_deliveryAddress').value.trim()||null,
        district: getDistrictValue()||null, city: el('f_city').value.trim()||null,
        postal_code: el('f_postalCode').value.trim()||null,
        description: c.description, quantity: newQty,
        courier: el('f_courier').value.trim()||null, courier_charge: charge,
        actual_value: num(c.price)*newQty, cod: num(c.price)*newQty+charge,
        item_id: c.item_id, cost_price: num(c.cost_price), updated_at: now
      };
      const { error } = await sb.from('orders').update(data).eq('id', state.editingId);
      if (error) throw error;
      await upsertCustomer(data);
      await logActivity('order_edit','Order '+baseOrderNum);
      toast('✅ Updated');
      await fetchCoreData(); renderAll(); openDetail(state.editingId);
    } else {
      const combinedDescription = state.formCart.map(c =>
        (num(c.qty) > 1 ? num(c.qty) + 'x ' : '') + c.description
      ).join(', ');
      const totalQty = state.formCart.reduce((s, c) => s + num(c.qty), 0);
      const totalActual = state.formCart.reduce((s, c) => s + num(c.price) * num(c.qty), 0);
      const totalCost = state.formCart.reduce((s, c) => s + num(c.cost_price) * num(c.qty), 0);
      const primaryItemId = state.formCart.find(c => c.item_id)?.item_id || null;

      const row = {
        order_number: baseOrderNum, order_group: baseOrderNum,
        waybill_id: el('f_waybillId').value.trim()||null,
        receiver_name: name, receiver_phone: phone,
        delivery_address: el('f_deliveryAddress').value.trim()||null,
        district: getDistrictValue()||null, city: el('f_city').value.trim()||null,
        postal_code: el('f_postalCode').value.trim()||null,
        description: combinedDescription, quantity: totalQty,
        courier: el('f_courier').value.trim()||null, courier_charge: charge,
        actual_value: totalActual, cod: totalActual + charge,
        item_id: primaryItemId, cost_price: totalCost,
        status: 'pending', source: 'admin', created_by: state.user?.email||null,
        stock_deducted: false, created_at: now, updated_at: now
      };
      const { error } = await sb.from('orders').insert(row);
      if (error) throw error;
      const cfg = state.settings.order_number||{next:1000,prefix:''};
      const usedNum = parseInt(String(baseOrderNum).replace(/\D/g,''),10);
      const nextNum = (!isNaN(usedNum) && usedNum >= num(cfg.next)) ? usedNum+1 : num(cfg.next)+1;
      await saveSettings('order_number', { prefix:cfg.prefix||'', next:nextNum });
      await upsertCustomer(row);
      await logActivity('order_create','Order '+baseOrderNum+' ('+combinedDescription+')');
      toast('✅ Saved: '+baseOrderNum);
      clearForm();
      await fetchCoreData(); renderAll(); showScreen('orders');
    }
  } catch(e){ toast('❌ '+e.message,'error'); }
  finally{ setLoading(false); }
}

async function getNextWaybill(rangeId){
  let r = rangeId?state.ranges.find(x=>String(x.id)===String(rangeId)):state.ranges[0];
  if (!r) throw new Error('No waybill range');
  const m1 = r.start_code.match(/^(.*?)(\d+)$/), m2 = r.end_code.match(/^(.*?)(\d+)$/);
  if (!m1||!m2) throw new Error('Invalid range');
  const prefix=m1[1], startNum=parseInt(m1[2],10), endNum=parseInt(m2[2],10), pad=m1[2].length;
  let maxUsed = null;
  state.orders.forEach(o=>{
    if (!o.waybill_id) return;
    const info = o.waybill_id.match(/^(.*?)(\d+)$/); if (!info) return;
    if (info[1].toLowerCase()!==prefix.toLowerCase()) return;
    const n = parseInt(info[2],10);
    if (n>=startNum && n<=endNum && (maxUsed===null||n>maxUsed)) maxUsed = n;
  });
  const next = maxUsed===null?startNum:maxUsed+1;
  if (next>endNum) throw new Error('Range exhausted');
  return prefix + String(next).padStart(pad,'0');
}
async function autoFillWaybill(){ if (!state.ranges.length) return; try { const wb = await getNextWaybill(el('f_rangeSelect').value); if (wb) el('f_waybillId').value = wb; } catch(e){} }
async function nextWaybill(){ if (!state.ranges.length){ toast('Add waybill range first','error'); return; } try { const wb = await getNextWaybill(el('f_rangeSelect').value); el('f_waybillId').value = wb; toast('Waybill: '+wb); } catch(e){ toast(e.message,'error'); } }

function startScan(targetId){ scanTarget=targetId; el('scanModal').hidden=false; if (typeof Html5Qrcode==='undefined'){ toast('Scanner not loaded','error'); stopScan(); return; } try { qrScanner = new Html5Qrcode("qrReader"); qrScanner.start({facingMode:"environment"},{fps:10,qrbox:{width:260,height:140}},(text)=>{ if (scanTarget){ const t=el(scanTarget); if (t){ t.value=text; if (scanTarget==='homeSearch') homeSearchRun(); if (scanTarget==='searchInput') onSearch(); } } stopScan(); toast('📷 '+text); },()=>{}).catch(err=>{ toast('Camera error','error'); stopScan(); }); } catch(e){ toast('Error','error'); stopScan(); } }
function stopScan(){ if (qrScanner){ try { qrScanner.stop().then(()=>{ qrScanner.clear(); qrScanner=null; }).catch(()=>{ qrScanner=null; }); } catch(e){ qrScanner=null; } } el('scanModal').hidden=true; scanTarget=null; }

function homeSearchRun(){
  const q = el('homeSearch').value.trim().toLowerCase();
  const box = el('homeSearchResults');
  if (!q){ box.innerHTML=''; return; }
  const results = state.orders.filter(o =>
    String(o.receiver_name||'').toLowerCase().includes(q) ||
    String(o.receiver_phone||'').toLowerCase().includes(q) ||
    String(o.order_number||'').toLowerCase().includes(q) ||
    String(o.waybill_id||'').toLowerCase().includes(q) ||
    String(o.description||'').toLowerCase().includes(q)
  ).slice(0, 10);
  if (!results.length){ box.innerHTML='<div class="empty-state" style="padding:16px">No results</div>'; return; }
  box.innerHTML = results.map(o=>`
    <div class="search-result-item" onclick="openDetail('${o.id}')">
      <div class="order-avatar" style="width:36px;height:36px;font-size:13px">${esc(initials(o.receiver_name))}</div>
      <div style="flex:1;min-width:0"><div style="font-weight:600;font-size:13px">${esc(o.receiver_name)}</div><div style="font-size:11px;color:var(--muted)">${esc(o.order_number)} • ${esc(o.waybill_id||'No WB')}</div></div>
      <div style="text-align:right"><span class="badge badge-${o.status}">${o.status.replace('_',' ')}</span><div style="font-size:11px;font-weight:700;color:var(--primary)">${fmtRs(o.cod)}</div></div>
    </div>`).join('');
}

function parseWhatsAppOrder(raw){
  const text = String(raw||'').replace(/\r/g,'');
  const lines = text.split('\n').map(l=>l.trim()).filter(Boolean);
  const out = { receiver_name:'', receiver_phone:'', delivery_address:'', district:'', city:'', description:'', quantity:1, cod:'' };
  const map = [
    ['receiver_name', /^(?:name|full name|receiver)\s*[:\-=]\s*(.+)$/i],
    ['receiver_phone', /^(?:phone|tel|mobile|contact)\s*[:\-=]\s*(.+)$/i],
    ['delivery_address', /^(?:address|delivery address)\s*[:\-=]\s*(.+)$/i],
    ['district', /^district\s*[:\-=]\s*(.+)$/i],
    ['city', /^city\s*[:\-=]\s*(.+)$/i],
    ['description', /^(?:item|items|product|description)\s*[:\-=]\s*(.+)$/i],
    ['quantity', /^(?:qty|quantity)\s*[:\-=]\s*(.+)$/i],
    ['cod', /^(?:cod|amount|total)\s*[:\-=]\s*(.+)$/i]
  ];
  lines.forEach(line=>{
    for (const [k, re] of map){
      const m = line.match(re);
      if (m){
        const v = m[1].trim();
        if (k==='quantity'){ const q=parseInt(v.replace(/\D/g,''),10); if (q>0) out.quantity=q; }
        else if (k==='cod'){ const c=v.replace(/[^\d.]/g,''); if (c) out.cod=c; }
        else out[k]=v;
        return;
      }
    }
  });
  if (!out.receiver_phone || !/7\d{8}/.test(String(out.receiver_phone).replace(/\D/g,''))){
    const pm = text.replace(/[^\d]/g,'').match(/(?:\+?94|0)?7\d{8}/);
    if (pm) out.receiver_phone = pm[0];
  }
  if (out.receiver_phone){ let p = out.receiver_phone.replace(/\D/g,''); if (p.startsWith('94')&&p.length===11) p='0'+p.slice(2); else if (p.length===9&&p.startsWith('7')) p='0'+p; out.receiver_phone=p; }
  if (!out.district){ for (const d of DISTRICTS){ if (new RegExp('\\b'+d+'\\b','i').test(text)){ out.district=d; break; } } }
  return out;
}
function applyParsedOrder(p){
  let filled = 0;
  if (p.receiver_name){ el('f_receiverName').value = p.receiver_name; filled++; }
  if (p.receiver_phone){ el('f_receiverPhone').value = p.receiver_phone; filled++; }
  if (p.delivery_address){ el('f_deliveryAddress').value = p.delivery_address; filled++; }
  if (p.district){ setDistrictValue(p.district); filled++; }
  if (p.city){ el('f_city').value = p.city; filled++; }
  if (p.description){ el('f_description').value = p.description; filled++; }
  if (p.quantity){ el('f_quantity').value = p.quantity; }
  if (p.cod){ el('f_cod').value = p.cod; }
  toast(filled ? '✅ Parsed '+filled+' fields' : '⚠️ Fill manually', filled?'success':'error');
}
function openWhatsAppParser(){
  openModal('📋 Paste WhatsApp Order',
    '<div class="form-group"><textarea id="waPaste" class="form-textarea" rows="7" placeholder="Name: Nimal&#10;Phone: 0771234567&#10;Address: No 10&#10;Item: Handbag x2"></textarea></div>',
    function(){ const text = el('waPaste').value; if (!text.trim()){ toast('Paste first','error'); return; } applyParsedOrder(parseWhatsAppOrder(text)); closeModal(); }, '🔎 Parse');
}

function baseOrderNum(o){ if (!o) return ''; if (o.order_group) return o.order_group; return String(o.order_number||'').replace(/-\d+$/,''); }
function getSiblings(o){ const base = baseOrderNum(o); return state.orders.filter(x=>baseOrderNum(x)===base); }

function renderAll(){ renderDashboard(); renderOrders(); }

function renderDashboard(){
  const o = state.orders;
  const customerOrders = o.filter(x=>x.status==='customer_order');
  const pending = o.filter(x=>x.status==='pending');
  const ready = o.filter(x=>x.status==='ready');
  const dispatched = o.filter(x=>x.status==='dispatched');
  const completed = o.filter(x=>x.status==='completed');

  el('statPending').textContent = pending.length;
  el('statPendingBags').textContent = pending.reduce((s,x)=>s+num(x.quantity),0);
  el('statReady').textContent = ready.length;
  el('statDispatched').textContent = dispatched.length;
  el('statCompleted').textContent = completed.length;
  el('statTotalItems').textContent = o.reduce((s,x)=>s+num(x.quantity),0);

  const cc = el('customerOrdersCard');
  if (customerOrders.length > 0){
    cc.hidden = false;
    el('customerOrdersCount').textContent = customerOrders.length;
    el('customerOrdersList').innerHTML = customerOrders.slice(0,5).map(x=>{
      const sibs = getSiblings(x);
      const groupTag = sibs.length>1 ? ' <span class="badge badge-group">'+sibs.length+' items</span>' : '';
      return `<div class="list-mini-item" style="cursor:pointer" onclick="openDetail('${x.id}')">
        <div style="flex:1;min-width:0"><div style="font-weight:600;font-size:13px">${esc(x.receiver_name)}${groupTag}</div>
        <div class="mini-sub">${esc(x.description)} x${x.quantity} • ${esc(x.receiver_phone)}</div></div>
        <div style="text-align:right"><span class="badge badge-customer_order">NEW</span><div class="mini-sub">${fmtDateTime(x.created_at)}</div></div>
      </div>`;
    }).join('');
  } else { cc.hidden = true; }

  const badge = el('navOrdersBadge');
  if (badge){ if (customerOrders.length>0){ badge.hidden=false; badge.textContent=customerOrders.length; } else badge.hidden=true; }

  const totalCod = completed.reduce((s,x)=>s+num(x.cod),0);
  const totalProfit = completed.reduce((s,x)=>s+(num(x.cod) - num(x.courier_charge) - num(x.cost_price)*num(x.quantity)),0);
  el('mCod').textContent = fmtRs(totalCod);
  el('mProfit').textContent = fmtRs(totalProfit);
}

function viewAllCustomerOrders(){ showScreen('orders'); setFilter('customer_order', document.querySelector('#statusChips .chip[data-f="customer_order"]')); }
function onSearch(){ state.search = el('searchInput').value; renderOrders(); }
function setFilter(f, btn){ state.filter = f; document.querySelectorAll('#statusChips .chip').forEach(b=>b.classList.remove('active')); if (btn) btn.classList.add('active'); renderOrders(); }
function filteredOrders(){
  let list = state.orders.slice();
  if (state.filter!=='all') list = list.filter(o=>o.status===state.filter);
  if (state.search){ const q = state.search.toLowerCase(); list = list.filter(o=>[o.receiver_name,o.receiver_phone,o.order_number,o.waybill_id,o.description,o.city,o.postal_code].some(v=>String(v||'').toLowerCase().includes(q))); }
  list.sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
  return list;
}
function toggleSelect(ev, id){ ev.stopPropagation(); if (state.selectedPending.has(id)) state.selectedPending.delete(id); else state.selectedPending.add(id); renderOrders(); }
function selectAllPending(){ filteredOrders().filter(o=>o.status==='pending').forEach(o=>state.selectedPending.add(o.id)); renderOrders(); }
function clearSelection(){ state.selectedPending.clear(); renderOrders(); }
function updateBulkBar(){
  const bar = el('bulkReadyBar');
  const pendingInList = filteredOrders().filter(o=>o.status==='pending').length;
  if (pendingInList === 0){ bar.hidden = true; return; }
  bar.hidden = false;
  el('bulkReadyInfo').textContent = state.selectedPending.size + ' selected of ' + pendingInList;
}
async function bulkMarkReady(){
  const ids = Array.from(state.selectedPending);
  if (!ids.length){ toast('Select pending','error'); return; }
  if (!confirm('Mark '+ids.length+' as READY?')) return;
  setLoading(true,'Updating...');
  try {
    const now = new Date().toISOString();
    const { error } = await sb.from('orders').update({ status:'ready', ready_at:now, updated_at:now }).in('id', ids).eq('status','pending');
    if (error) throw error;
    state.selectedPending.clear();
    await fetchCoreData(); renderAll();
    toast('✅ Marked Ready');
  } catch(e){ toast(e.message,'error'); }
  finally{ setLoading(false); }
}

function orderCard(o){
  const isPending = o.status==='pending';
  const isCustomer = o.status==='customer_order';
  const checked = state.selectedPending.has(o.id);
  const codRecBadge = (o.status==='completed' && o.cod_received) ? ' <span class="badge badge-cod-rec">COD ✓</span>' : '';
  const sibs = getSiblings(o);
  const multiBadge = sibs.length>1 ? ' <span class="badge badge-group">'+sibs.length+' items</span>' : '';
  return '<div class="order-card'+(checked?' selected':'')+'" onclick="openDetail(\''+o.id+'\')">'
    +(isPending?'<input type="checkbox" class="order-check" '+(checked?'checked':'')+' onclick="toggleSelect(event,\''+o.id+'\')">':'')
    +'<div class="order-avatar '+(isCustomer?'customer':'')+'">'+esc(initials(o.receiver_name))+'</div>'
    +'<div class="order-info">'
    +'<div class="order-name">'+esc(o.receiver_name)+(isCustomer?' 🆕':'')+multiBadge+'</div>'
    +'<div class="order-desc">'+(o.quantity||1)+'x '+esc(o.description)+'</div>'
    +'<div class="order-meta">'+esc(o.order_number)+' • '+esc(o.waybill_id||'No WB')+'</div>'
    +'</div>'
    +'<div class="order-right"><span class="badge badge-'+o.status+'">'+o.status.replace('_',' ')+'</span>'+codRecBadge+'<div class="order-cod">'+fmtRs(o.cod)+'</div></div>'
    +'</div>';
}
function renderOrders(){
  const list = filteredOrders();
  const box = el('ordersList');
  if (!list.length){ box.innerHTML = '<div class="empty-state"><div class="empty-icon">📭</div><div>No orders</div></div>'; updateBulkBar(); return; }
  box.innerHTML = list.slice(0,200).map(orderCard).join('');
  updateBulkBar();
}

function openDetail(id){
  const o = state.orders.find(x=>x.id===id); if (!o) return;
  const isCustomerOrder = o.status === 'customer_order';
  const sibs = getSiblings(o);
  const isMulti = sibs.length > 1;
  const myIndex = sibs.findIndex(x=>x.id===o.id) + 1;
  const groupTotal = sibs.reduce((s,x)=>s+num(x.cod),0);
  const msgs = state.settings.messages||{};
  const msgData = { name:o.receiver_name, order_number:o.order_number, description:o.description, qty:o.quantity||1, cod:num(o.cod), waybill:o.waybill_id, courier:o.courier };
  const confirmMsg = fillTemplate(msgs.confirm||'Hi {name}, order {order_number}. COD Rs.{cod}. - {shop}', msgData);
  const dispatchMsg = fillTemplate(msgs.dispatch||'Hi {name}, order {order_number} dispatched. Waybill {waybill}. COD Rs.{cod}. - {shop}', msgData);
  const deliveredMsg = fillTemplate(msgs.delivered||'Hi {name}, order {order_number} delivered. - {shop}', msgData);
  const profit = num(o.cod) - num(o.courier_charge) - num(o.cost_price);
  const statusOptions = ['customer_order','pending','ready','dispatched','completed','returned','cancelled'];
  const statusSelect = isCustomerOrder ? '' : '<div class="form-group" style="margin-top:10px"><label class="form-label">Change Status</label><select class="form-select" onchange="if(this.value&&this.value!==\''+o.status+'\') updateStatus(\''+o.id+'\',this.value)">'+statusOptions.map(s=>'<option value="'+s+'"'+(s===o.status?' selected':'')+'>'+s.replace('_',' ')+'</option>').join('')+'</select></div>';
  const btns = [];
  if (isCustomerOrder){
    if (isMulti) btns.push('<button class="btn btn-success" onclick="approveGroup(\''+o.id+'\')">✅ Approve ALL '+sibs.length+' Items</button>');
    btns.push('<button class="btn btn-success" onclick="approveCustomerOrder(\''+o.id+'\')">✅ Approve This Only</button>');
    btns.push('<button class="btn btn-outline" onclick="startEdit(\''+o.id+'\')">✏️ Edit</button>');
    btns.push('<button class="btn btn-danger" onclick="rejectCustomerOrder(\''+o.id+'\')">❌ Reject & Delete</button>');
  } else {
    if (o.status==='pending') btns.push('<button class="btn btn-success" onclick="updateStatus(\''+o.id+'\',\'ready\')">✅ Mark Ready</button>');
    if (o.status==='ready') btns.push('<button class="btn btn-success" onclick="updateStatus(\''+o.id+'\',\'dispatched\')">🚚 Mark Dispatched</button>');
    if (o.status==='dispatched'){ btns.push('<button class="btn btn-purple" onclick="updateStatus(\''+o.id+'\',\'completed\')">📦 Mark Completed</button>'); btns.push('<button class="btn btn-outline" onclick="updateStatus(\''+o.id+'\',\'returned\')">↩ Returned</button>'); }
    if (o.status==='completed') btns.push('<button class="btn btn-outline" onclick="updateStatus(\''+o.id+'\',\'returned\')">↩ Returned</button>');
    if (o.status==='returned'||o.status==='cancelled') btns.push('<button class="btn btn-outline" onclick="updateStatus(\''+o.id+'\',\'pending\')">🔄 Re-open</button>');
  }
  const codReceivedSection = o.status==='completed' ? (o.cod_received?'<div class="detail-row"><div class="detail-label">COD Received</div><div class="detail-value"><span class="badge badge-cod-rec">RECEIVED ✓</span></div></div>':'<div class="detail-row"><div class="detail-label">COD Received</div><div class="detail-value" style="color:var(--warning)">⏳ Pending</div></div>') : '';
  const codBtn = o.status==='completed' ? (o.cod_received?'<button class="btn btn-outline" onclick="markCodReceived(\''+o.id+'\',false)">↩ Mark NOT Received</button>':'<button class="btn btn-success" onclick="markCodReceived(\''+o.id+'\',true)">💰 Mark COD Received</button>') : '';
  const customerBanner = isCustomerOrder ? '<div style="background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff;padding:12px 14px;border-radius:10px;margin-bottom:12px;font-size:13px;font-weight:600">🆕 New Customer Order</div>' : '';
  const siblingsCard = isMulti ? '<div class="card"><div class="card-title">🛍 All Items ('+sibs.length+') — Total '+fmtRs(groupTotal)+'</div>'
    + sibs.map(s=>{
      const isMe = s.id===o.id;
      return '<div class="list-mini-item" style="'+(isMe?'background:var(--primary-light);border-radius:8px;padding:8px':'')+'">'
        +'<div style="flex:1;min-width:0"><b>'+esc(s.description)+'</b><div class="mini-sub">'+esc(s.order_number)+' • x'+s.quantity+' • '+fmtRs(s.cod)+' • <span class="badge badge-'+s.status+'">'+s.status.replace('_',' ')+'</span></div></div>'
        +(isMe?'<span style="font-size:10px;color:var(--primary);font-weight:700">THIS ONE</span>':'<button class="mini-btn" onclick="openDetail(\''+s.id+'\')">View →</button>')
        +'</div>';
    }).join('')
    +'</div>' : '';

  el('detailContent').innerHTML =
    customerBanner
    +'<div class="card"><div class="detail-header"><div class="detail-avatar">'+esc(initials(o.receiver_name))+'</div><div style="flex:1"><div class="detail-name">'+esc(o.receiver_name)+'</div><div class="detail-order-num">'+esc(o.order_number)+(isMulti?' · '+myIndex+' / '+sibs.length:'')+'</div></div><span class="badge badge-'+o.status+'">'+o.status.replace('_',' ')+'</span></div>'
    +'<div class="detail-row"><div class="detail-label">Waybill</div><div class="detail-value">'+esc(o.waybill_id||'-')+'</div></div>'
    +'<div class="detail-row"><div class="detail-label">Courier</div><div class="detail-value">'+esc(o.courier||'-')+(o.courier_charge?' ('+fmtRs(o.courier_charge)+')':'')+'</div></div>'
    +'<div class="detail-row"><div class="detail-label">Phone</div><div class="detail-value copyable" onclick="copyText(\''+esc(o.receiver_phone)+'\')">'+esc(o.receiver_phone)+' 📋</div></div>'
    +'<div class="detail-row"><div class="detail-label">Address</div><div class="detail-value">'+esc(o.delivery_address||'-')+'</div></div>'
    +'<div class="detail-row"><div class="detail-label">District/City</div><div class="detail-value">'+esc(o.district||'-')+' / '+esc(o.city||'-')+'</div></div>'
    +'<div class="detail-row"><div class="detail-label">Description</div><div class="detail-value">'+esc(o.description)+'</div></div>'
    +'<div class="detail-row"><div class="detail-label">Quantity</div><div class="detail-value"><b>'+(o.quantity||1)+'</b></div></div>'
    +'<div class="detail-row"><div class="detail-label">COD</div><div class="detail-value" style="color:var(--primary);font-weight:700">'+fmtRs(o.cod)+'</div></div>'
    +'<div class="detail-row"><div class="detail-label">Actual Value</div><div class="detail-value">'+fmtRs(o.actual_value)+'</div></div>'
    +'<div class="detail-row"><div class="detail-label">Profit</div><div class="detail-value" style="color:var(--success);font-weight:700">'+fmtRs(profit)+'</div></div>'
    +(o.notes?'<div class="detail-row"><div class="detail-label">Note</div><div class="detail-value" style="color:var(--warning)">'+esc(o.notes)+'</div></div>':'')
    +codReceivedSection
    +'<div class="detail-row"><div class="detail-label">Created</div><div class="detail-value">'+fmtDateTime(o.created_at)+'</div></div>'
    +'</div>'
    + siblingsCard
    +(o.receiver_phone?'<div class="card"><div class="card-title">💬 WhatsApp</div><div class="action-group">'
      +'<a class="btn btn-wa" target="_blank" href="'+waLink(o.receiver_phone,confirmMsg)+'">✅ Send Confirm</a>'
      +'<a class="btn btn-wa" target="_blank" href="'+waLink(o.receiver_phone,dispatchMsg)+'">🚚 Send Dispatched</a>'
      +'<a class="btn btn-wa" target="_blank" href="'+waLink(o.receiver_phone,deliveredMsg)+'">📦 Send Delivered</a>'
      +'</div></div>':'')
    +'<div class="card"><div class="card-title">Actions</div><div class="action-group">'
    + btns.join('') + codBtn + statusSelect
    +(isCustomerOrder?'':'<div class="btn-row"><button class="btn btn-outline" onclick="startEdit(\''+o.id+'\')">✏️ Edit</button><button class="btn btn-danger" onclick="deleteOrder(\''+o.id+'\')">🗑 Delete</button></div>')
    +'<button class="btn btn-outline" onclick="showScreen(\'orders\')">← Back</button>'
    +'</div></div>';
  showScreen('detail');
}
function copyText(t){ if (navigator.clipboard) navigator.clipboard.writeText(t).then(()=>toast('📋 Copied')); }

async function approveGroup(id){
  const o = state.orders.find(x=>x.id===id); if (!o) return;
  const sibs = getSiblings(o).filter(s=>s.status==='customer_order');
  if (!sibs.length){ toast('Nothing to approve','error'); return; }
  if (!confirm('Approve ALL '+sibs.length+' items?')) return;
  setLoading(true,'Approving...');
  try {
    const cfg = state.settings.courier||{};
    for (let i=0;i<sibs.length;i++){
      const s = sibs[i];
      let actualVal = num(s.actual_value), costVal = num(s.cost_price);
      if ((!actualVal||!costVal) && s.item_id){
        const it = state.items.find(x=>String(x.id)===String(s.item_id));
        if (it){ if (!actualVal) actualVal = num(it.offer_price&&it.offer_price>0&&it.offer_price<it.price?it.offer_price:it.price)*num(s.quantity); if (!costVal) costVal = num(it.cost); }
      }
      const charge = i===0 ? num(s.courier_charge||cfg.default_charge||0) : 0;
      const data = { status:'pending', stock_deducted:true, actual_value:actualVal, cost_price:costVal, courier:s.courier||cfg.default_name||null, courier_charge:charge, cod:actualVal+charge, updated_at:new Date().toISOString() };
      if (s.item_id && s.quantity>0) await adjustStock(s.item_id, -num(s.quantity));
      const { error } = await sb.from('orders').update(data).eq('id', s.id);
      if (error) throw error;
    }
    await upsertCustomer(sibs[0]);
    await logActivity('group_approve','Order '+baseOrderNum(o)+' ('+sibs.length+')');
    await fetchCoreData(); renderAll(); openDetail(id);
    toast('✅ All approved');
  } catch(e){ toast(e.message,'error'); }
  finally{ setLoading(false); }
}
async function approveCustomerOrder(id){
  const o = state.orders.find(x=>x.id===id); if (!o) return;
  if (!confirm('Approve this order?')) return;
  setLoading(true,'Approving...');
  try {
    const data = { status:'pending', stock_deducted:true, updated_at:new Date().toISOString() };
    const cfg = state.settings.courier||{};
    if (!o.courier && cfg.default_name){ data.courier = cfg.default_name; data.courier_charge = cfg.default_charge||0; }
    let actualVal = num(o.actual_value), costVal = num(o.cost_price);
    if ((!actualVal||!costVal) && o.item_id){ const it = state.items.find(i=>String(i.id)===String(o.item_id)); if (it){ if (!actualVal) actualVal = num(it.offer_price&&it.offer_price>0&&it.offer_price<it.price?it.offer_price:it.price)*num(o.quantity); if (!costVal) costVal = num(it.cost); } }
    data.actual_value = actualVal; data.cost_price = costVal;
    const charge = data.courier_charge!==undefined?data.courier_charge:num(o.courier_charge);
    data.cod = actualVal + charge;
    if (o.item_id && o.quantity>0) await adjustStock(o.item_id, -num(o.quantity));
    const { error } = await sb.from('orders').update(data).eq('id', id);
    if (error) throw error;
    await upsertCustomer(o);
    await logActivity('order_approve','Order '+o.order_number);
    await fetchCoreData(); renderAll(); openDetail(id);
    toast('✅ Approved');
  } catch(e){ toast(e.message,'error'); }
  finally{ setLoading(false); }
}
async function rejectCustomerOrder(id){ if (!confirm('Reject & delete?')) return; setLoading(true,'Deleting...'); try { const o = state.orders.find(x=>x.id===id); const { error } = await sb.from('orders').delete().eq('id',id); if (error) throw error; await logActivity('order_reject','Order '+(o?.order_number||id)); await fetchCoreData(); renderAll(); showScreen('dashboard'); toast('🗑 Deleted'); } catch(e){ toast(e.message,'error'); } finally{ setLoading(false); } }
async function markCodReceived(id, received){ setLoading(true,'Updating...'); try { const { data, error } = await sb.from('orders').update({ cod_received:received, cod_received_at:received?new Date().toISOString():null, updated_at:new Date().toISOString() }).eq('id', id).select().single(); if (error) throw error; const idx = state.orders.findIndex(x=>x.id===id); if (idx!==-1) state.orders[idx]=data; renderAll(); openDetail(id); toast(received?'✅ COD received':'↩ Pending'); } catch(e){ toast(e.message,'error'); } finally{ setLoading(false); } }
async function updateStatus(id, status){
  const o = state.orders.find(x=>x.id===id); if (!o) return;
  const oldStatus = o.status;
  const data = { status, updated_at:new Date().toISOString() };
  if (oldStatus==='customer_order' && status==='pending'){ if (o.item_id && o.quantity>0) await adjustStock(o.item_id, -num(o.quantity)); data.stock_deducted=true; }
  else if (['pending','ready','dispatched','completed'].includes(oldStatus) && ['returned','cancelled'].includes(status)){ if (o.stock_deducted && o.item_id) await adjustStock(o.item_id, +num(o.quantity)); data.stock_deducted=false; }
  if (status==='ready' && !o.ready_at) data.ready_at = new Date().toISOString();
  if (status==='dispatched' && !o.dispatched_at) data.dispatched_at = new Date().toISOString();
  if (status==='completed' && !o.completed_at) data.completed_at = new Date().toISOString();
  setLoading(true,'Updating...');
  try {
    const { error } = await sb.from('orders').update(data).eq('id', id);
    if (error) throw error;
    await logActivity('status_change','Order '+o.order_number+': '+oldStatus+' → '+status);
    await fetchCoreData(); renderAll(); openDetail(id);
    toast('✅ Status: '+status);
  } catch(e){ toast(e.message,'error'); }
  finally{ setLoading(false); }
}
async function deleteOrder(id){
  if (!confirm('Delete permanently?')) return;
  setLoading(true,'Deleting...');
  try { const o = state.orders.find(x=>x.id===id); if (o && o.stock_deducted && o.item_id) await adjustStock(o.item_id, +num(o.quantity)); const { error } = await sb.from('orders').delete().eq('id',id); if (error) throw error; await logActivity('order_delete','Order '+(o?.order_number||id)); await fetchCoreData(); renderAll(); showScreen('orders'); toast('🗑 Deleted'); } catch(e){ toast(e.message,'error'); } finally{ setLoading(false); }
}

function switchAdminTab(tab){
  ['items','stock','ranges','couriers','users','customers','logs','settings'].forEach(t=>{
    const panel = el('admin-'+t); if (panel) panel.hidden = (t!==tab);
    const chip = el('atab-'+t); if (chip) chip.classList.toggle('active', t===tab);
  });
  if (tab==='items') renderAdminItems();
  if (tab==='stock') renderStockList();
  if (tab==='ranges') renderRangesList();
  if (tab==='couriers') renderCouriersList();
  if (tab==='users') renderUsersList();
  if (tab==='customers') renderCustomersList();
  if (tab==='logs') renderLogsList();
  if (tab==='settings') renderSettingsForm();
}

async function handleImageUpload(input, previewId){
  const file = input.files[0]; if (!file) return;
  if (file.size > 3*1024*1024){ toast('Max 3MB','error'); input.value=''; return; }
  const preview = el(previewId);
  preview.innerHTML = '<div style="color:var(--primary);font-size:10px">Uploading...</div>';
  try {
    const filename = Date.now()+'-'+Math.random().toString(36).slice(2,6)+'-'+file.name.replace(/[^a-zA-Z0-9.-]/g,'');
    const { data, error } = await sb.storage.from('product-images').upload(filename, file);
    if (error) throw error;
    const { data: urlData } = sb.storage.from('product-images').getPublicUrl(data.path);
    preview.innerHTML = '<img src="'+urlData.publicUrl+'">';
    preview.dataset.url = urlData.publicUrl;
    toast('✅ Uploaded');
  } catch(e){ preview.innerHTML = '❌'; toast(e.message,'error'); }
}
async function saveItem(){
  const name = el('it_name').value.trim();
  if (!name){ toast('Name required','error'); return; }
  const price = num(el('it_price').value);
  if (!price){ toast('Price required','error'); return; }
  const offerPrice = num(el('it_offer').value) || null;
  const costPrice = num(el('it_cost').value) || 0;
  const img1 = el('it_image_preview').dataset.url || null;
  const img2 = el('it_image_2_preview').dataset.url || null;
  const img3 = el('it_image_3_preview').dataset.url || null;
  const payload = {
    name, category: el('it_category').value.trim()||null,
    description: el('it_description').value.trim()||null,
    price, offer_price: offerPrice, cost: costPrice,
    stock: num(el('it_stock').value)||0, low_stock: num(el('it_low').value)||0,
    image_url: img1, image_url_2: img2, image_url_3: img3, active: true
  };
  setLoading(true, state.editingItemId?'Updating...':'Adding...');
  try {
    if (state.editingItemId){
      const { error } = await sb.from('items').update(payload).eq('id', state.editingItemId);
      if (error) throw error;
      await logActivity('item_edit', name);
      toast('✅ Updated');
    } else {
      const { error } = await sb.from('items').insert(payload);
      if (error) throw error;
      await logActivity('item_add', name);
      toast('✅ Added');
    }
    cancelItemEdit();
    await fetchCoreData(); populateAllSelects(); renderAdminItems(); renderDashboard();
  } catch(e){ toast(e.message,'error'); }
  finally{ setLoading(false); }
}
function editItem(id){
  const it = state.items.find(i=>String(i.id)===String(id)); if (!it) return;
  state.editingItemId = id;
  el('itemFormTitle').textContent = '✏️ Edit Item';
  el('itemSaveBtn').textContent = '💾 Update Item';
  el('itemCancelBtn').hidden = false;
  el('it_name').value = it.name||'';
  el('it_category').value = it.category||'';
  el('it_description').value = it.description||'';
  el('it_price').value = num(it.price);
  el('it_offer').value = num(it.offer_price)||'';
  el('it_cost').value = num(it.cost);
  el('it_stock').value = num(it.stock);
  el('it_low').value = num(it.low_stock)||3;
  ['it_image_preview','it_image_2_preview','it_image_3_preview'].forEach((pid,i)=>{
    const key = i===0?'image_url':(i===1?'image_url_2':'image_url_3');
    const url = it[key];
    const p = el(pid);
    if (url){ p.innerHTML = '<img src="'+esc(url)+'">'; p.dataset.url = url; }
    else { p.innerHTML = '📷 Photo '+(i+1); p.dataset.url = ''; }
  });
  window.scrollTo({top:0,behavior:'smooth'});
}
function cancelItemEdit(){
  state.editingItemId = null;
  el('itemFormTitle').textContent = '➕ Add New Item';
  el('itemSaveBtn').textContent = '💾 Save Item';
  el('itemCancelBtn').hidden = true;
  ['it_name','it_category','it_description','it_price','it_offer','it_cost','it_stock'].forEach(id=>{ if(el(id)) el(id).value=''; });
  el('it_low').value = 3;
  ['it_image_preview','it_image_2_preview','it_image_3_preview'].forEach((pid,i)=>{
    const p = el(pid); p.innerHTML = '📷 Photo '+(i+1); p.dataset.url = '';
  });
  ['it_image','it_image_2','it_image_3'].forEach(id=>{ if(el(id)) el(id).value=''; });
}
async function deleteItem(id){ if (!confirm('Delete item?')) return; setLoading(true,'Deleting...'); try { const it = state.items.find(x=>String(x.id)===String(id)); const { error } = await sb.from('items').delete().eq('id',id); if (error) throw error; await logActivity('item_delete', it?.name||id); await fetchCoreData(); populateAllSelects(); renderAdminItems(); toast('🗑 Deleted'); } catch(e){ toast(e.message,'error'); } finally{ setLoading(false); } }
function renderAdminItems(){
  const box = el('adminItemsList'); if (!box) return;
  if (!state.items.length){ box.innerHTML = '<div style="color:var(--faint);font-size:13px;padding:8px">No items</div>'; return; }
  box.innerHTML = state.items.map(i=>{
    const webPrice = num(i.price);
    const offerPrice = num(i.offer_price);
    const hasOffer = offerPrice > 0 && offerPrice < webPrice;
    const costPrice = num(i.cost);
    const profit = hasOffer ? (offerPrice - costPrice) : (webPrice - costPrice);
    const margin = webPrice > 0 ? Math.round((profit / webPrice) * 100) : 0;
    const imgHtml = i.image_url ? '<img src="'+esc(i.image_url)+'" style="width:50px;height:50px;object-fit:cover;border-radius:8px">' : '<div style="width:50px;height:50px;background:var(--soft);border-radius:8px;display:flex;align-items:center;justify-content:center">👜</div>';
    const imgCount = [i.image_url,i.image_url_2,i.image_url_3].filter(Boolean).length;
    return '<div class="list-mini-item" style="align-items:flex-start">'+imgHtml
      +'<div style="flex:1;min-width:0;margin-left:10px"><b>'+esc(i.name)+'</b>'+(imgCount>1?' <span class="badge badge-group">📷'+imgCount+'</span>':'')
      +'<div class="mini-sub">Price: '+fmtRs(webPrice)+(hasOffer?' <span style="color:var(--danger);font-weight:700">→ '+fmtRs(offerPrice)+'</span>':'')+'</div>'
      +'<div class="mini-sub"><span style="color:var(--warning)">Cost: '+fmtRs(costPrice)+'</span> • <span style="color:var(--success);font-weight:700">Profit: '+fmtRs(profit)+' ('+margin+'%)</span></div>'
      +'<div class="mini-sub">Stock: '+i.stock+'</div></div>'
      +'<div class="row-inline"><button class="mini-btn" onclick="editItem(\''+i.id+'\')">✏️</button><button class="mini-btn danger" onclick="deleteItem(\''+i.id+'\')">✕</button></div></div>';
  }).join('');
}

function renderStockList(){
  const box = el('stockList'); if (!box) return;
  state.stockEdits = {};
  if (!state.items.length){ box.innerHTML = '<div style="color:var(--faint)">No items</div>'; return; }
  box.innerHTML = state.items.map(i=>'<div class="list-mini-item"><div style="flex:1"><b>'+esc(i.name)+'</b><div class="mini-sub">Current: '+i.stock+'</div></div><input class="mini-input" type="number" value="'+i.stock+'" oninput="state.stockEdits[\''+i.id+'\']=parseInt(this.value,10)||0"></div>').join('');
}
async function saveAllStock(){
  const ids = Object.keys(state.stockEdits||{});
  if (!ids.length){ toast('No changes','error'); return; }
  setLoading(true,'Saving...');
  try { for (const id of ids) await sb.from('items').update({ stock: state.stockEdits[id] }).eq('id', id); await fetchCoreData(); populateAllSelects(); renderStockList(); renderDashboard(); toast('✅ Saved'); } catch(e){ toast(e.message,'error'); } finally{ setLoading(false); }
}

function renderRangesList(){ const box = el('adminRangesList'); if (!box) return; box.innerHTML = state.ranges.length ? state.ranges.map(r=>'<div class="list-mini-item"><div><b>'+esc(r.label)+'</b><div class="mini-sub">'+esc(r.start_code)+' → '+esc(r.end_code)+'</div></div><button class="mini-btn danger" onclick="deleteRange(\''+r.id+'\')">✕</button></div>').join('') : '<div style="color:var(--faint)">No ranges</div>'; }
async function addRange(){ const l = el('newRangeLabel').value.trim(), s = el('newRangeStart').value.trim(), e = el('newRangeEnd').value.trim(); if (!l||!s||!e){ toast('All fields required','error'); return; } try { const { error } = await sb.from('waybill_ranges').insert({ label:l, start_code:s, end_code:e }); if (error) throw error; ['newRangeLabel','newRangeStart','newRangeEnd'].forEach(id=>el(id).value=''); await fetchCoreData(); populateAllSelects(); renderRangesList(); toast('✅ Added'); } catch(e){ toast(e.message,'error'); } }
async function deleteRange(id){ if (!confirm('Delete?')) return; try { const { error } = await sb.from('waybill_ranges').delete().eq('id',id); if (error) throw error; await fetchCoreData(); populateAllSelects(); renderRangesList(); toast('🗑 Deleted'); } catch(e){ toast(e.message,'error'); } }

function renderCouriersList(){ const box = el('adminCouriersList'); if (!box) return; box.innerHTML = state.couriers.length ? state.couriers.map(c=>'<div class="list-mini-item"><div><b>'+esc(c.name)+'</b><div class="mini-sub">'+esc(c.phone||'-')+' • '+fmtRs(c.charge||0)+'</div></div><button class="mini-btn danger" onclick="deleteCourier(\''+c.id+'\')">✕</button></div>').join('') : '<div style="color:var(--faint)">No couriers</div>'; }
async function addCourier(){ const n = el('newCourierName').value.trim(); if (!n){ toast('Name required','error'); return; } try { const { error } = await sb.from('couriers').insert({ name:n, phone:el('newCourierPhone').value.trim()||null, charge:parseFloat(el('newCourierCharge').value)||0 }); if (error) throw error; ['newCourierName','newCourierPhone','newCourierCharge'].forEach(id=>el(id).value=''); await fetchCoreData(); populateAllSelects(); renderCouriersList(); toast('✅ Added'); } catch(e){ toast(e.message,'error'); } }
async function deleteCourier(id){ if (!confirm('Delete?')) return; try { const { error } = await sb.from('couriers').delete().eq('id',id); if (error) throw error; await fetchCoreData(); populateAllSelects(); renderCouriersList(); toast('🗑 Deleted'); } catch(e){ toast(e.message,'error'); } }

function renderUsersList(){
  const box = el('adminUsersList'); if (!box) return;
  box.innerHTML = state.roles.length ? state.roles.map(r=>
    '<div class="list-mini-item"><div><b>'+esc(r.username)+'</b> <span class="badge badge-'+(r.role==='admin'?'completed':'pending')+'">'+esc(r.role)+'</span><div class="mini-sub">'+esc(r.full_name||'-')+'</div></div>'
    +'<div class="row-inline"><button class="mini-btn" onclick="editUserRole(\''+esc(r.username)+'\')">✏️</button><button class="mini-btn danger" onclick="deleteUserRole(\''+esc(r.username)+'\')">✕</button></div></div>'
  ).join('') : '<div style="color:var(--faint)">No users</div>';
}
async function addUserRole(){
  const email = el('newUserEmail').value.trim();
  const pass = el('newUserPass').value.trim();
  if (!email){ toast('Email required','error'); return; }
  if (!pass || pass.length < 6){ toast('Password min 6 chars','error'); return; }
  setLoading(true,'Creating user...');
  try {
    let userId = null;
    try {
      const { data, error } = await sb.auth.signUp({ email, password: pass });
      if (!error && data?.user) userId = data.user.id;
    } catch(e){ console.log('Auth signup skipped:', e.message); }
    const { error } = await sb.from('user_roles').insert({ username: email, role: el('newUserRole').value, full_name: el('newUserFull').value.trim()||null });
    if (error) throw error;
    ['newUserEmail','newUserFull','newUserPass'].forEach(id=>el(id).value='');
    await logActivity('user_add', email);
    await loadAdminData(); renderUsersList();
    toast('✅ User added' + (userId ? ' + auth created' : ' (add to Auth manually if needed)'));
  } catch(e){ toast(e.message,'error'); }
  finally{ setLoading(false); }
}
async function editUserRole(username){
  const r = state.roles.find(x=>x.username===username); if (!r) return;
  openModal('✏️ Edit User',
    '<div class="form-group"><label class="form-label">Full Name</label><input id="eu_name" class="form-input" value="'+esc(r.full_name||'')+'"></div>'
    +'<div class="form-group"><label class="form-label">Role</label><select id="eu_role" class="form-select"><option value="user"'+(r.role==='user'?' selected':'')+'>User</option><option value="admin"'+(r.role==='admin'?' selected':'')+'>Admin</option></select></div>',
    async function(){
      const { error } = await sb.from('user_roles').update({ full_name: el('eu_name').value.trim()||null, role: el('eu_role').value }).eq('username', username);
      if (error) throw error;
      await logActivity('user_edit', username);
      await loadAdminData(); renderUsersList(); closeModal(); toast('✅ Updated');
    }, '💾 Save');
}
async function deleteUserRole(username){
  if (!confirm('Remove role for '+username+'?')) return;
  try { const { error } = await sb.from('user_roles').delete().eq('username', username); if (error) throw error; await logActivity('user_delete', username); await loadAdminData(); renderUsersList(); toast('🗑 Removed'); } catch(e){ toast(e.message,'error'); }
}

function renderCustomersList(){
  const box = el('custList'); if (!box) return;
  if (!state.customers.length){ box.innerHTML = '<div style="color:var(--faint)">No customers</div>'; return; }
  box.innerHTML = state.customers.slice(0,50).map(c=>
    '<div class="list-mini-item"><div style="flex:1;min-width:0"><b>'+esc(c.name||'-')+'</b> <span class="mini-sub">'+esc(c.phone)+'</span><div class="mini-sub" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+esc(c.address||'-')+(c.city?', '+esc(c.city):'')+'</div></div><a class="mini-btn primary" target="_blank" href="'+waLink(c.phone,'Hi '+esc(c.name||'')+', ')+'">💬</a></div>'
  ).join('');
}

function renderLogsList(){
  const box = el('logList'); if (!box) return;
  if (!state.logs.length){ box.innerHTML = '<div style="color:var(--faint)">No logs</div>'; return; }
  box.innerHTML = state.logs.slice(0,50).map(l=>'<div class="list-mini-item"><div style="flex:1;min-width:0"><b style="font-size:12px">'+esc(l.action)+'</b> <span class="mini-sub">'+fmtDateTime(l.timestamp)+'</span><div class="mini-sub">'+esc(l.username||'')+' — '+esc(l.details||'')+'</div></div></div>').join('');
}

function renderSettingsForm(){
  const ord = state.settings.order_number||{};
  if (el('set_ord_prefix')) el('set_ord_prefix').value = ord.prefix||'';
  if (el('set_ord_next')) el('set_ord_next').value = ord.next||1000;
  if (el('set_ord_preview')) el('set_ord_preview').textContent = 'Next: '+(ord.prefix||'')+(ord.next||1000);
  const sc = el('set_courier_name');
  if (sc){ const cur = state.settings.courier?.default_name||''; sc.innerHTML = '<option value="">-- None --</option>' + state.couriers.map(c=>'<option value="'+esc(c.name)+'">'+esc(c.name)+' ('+fmtRs(c.charge||0)+')</option>').join(''); sc.value = cur; }
  if (el('set_courier_charge')) el('set_courier_charge').value = state.settings.courier?.default_charge||0;
  const m = state.settings.messages||{};
  if (el('set_msg_confirm')) el('set_msg_confirm').value = m.confirm||'';
  if (el('set_msg_dispatch')) el('set_msg_dispatch').value = m.dispatch||'';
  if (el('set_msg_delivered')) el('set_msg_delivered').value = m.delivered||'';
}
async function saveOrderNumberSettings(){ try { await saveSettings('order_number', { prefix: el('set_ord_prefix').value.trim(), next: parseInt(el('set_ord_next').value,10)||1000 }); renderSettingsForm(); toast('✅ Saved'); } catch(e){ toast(e.message,'error'); } }
async function saveCourierSettings(){ try { await saveSettings('courier', { default_name: el('set_courier_name').value, default_charge: parseFloat(el('set_courier_charge').value)||0 }); toast('✅ Saved'); } catch(e){ toast(e.message,'error'); } }
async function saveMessagesSettings(){ try { await saveSettings('messages', { confirm: el('set_msg_confirm').value.trim(), dispatch: el('set_msg_dispatch').value.trim(), delivered: el('set_msg_delivered').value.trim() }); toast('✅ Saved'); } catch(e){ toast(e.message,'error'); } }

function filterForExport(){
  let list = state.orders.slice();
  const status = el('expStatus').value;
  if (status !== 'all') list = list.filter(o=>o.status===status);
  const dFrom = el('expDateFrom').value, dTo = el('expDateTo').value;
  if (dFrom){ const f = new Date(dFrom+'T00:00:00'); list = list.filter(o=>new Date(o.created_at)>=f); }
  if (dTo){ const t = new Date(dTo+'T23:59:59'); list = list.filter(o=>new Date(o.created_at)<=t); }
  return list;
}
function renderExportPreview(){
  const pc = el('previewCount'); if (!pc) return;
  const list = filterForExport();
  pc.textContent = list.length;
  const readyInFilter = list.filter(o=>o.status==='ready');
  const bulkCard = el('bulkCompleteCard');
  if (bulkCard){
    if (readyInFilter.length > 0){ bulkCard.hidden = false; el('bulkReadyInfo2').innerHTML = '✅ Ready orders: <b>'+readyInFilter.length+'</b>'; el('bulkCompleteBtn').textContent = '📦 Complete ALL '+readyInFilter.length+' Ready'; }
    else bulkCard.hidden = true;
  }
  const box = el('exportPreview'); if (!box) return;
  if (!list.length){ box.innerHTML = '<div style="text-align:center;padding:16px;color:var(--faint)">No orders</div>'; return; }
  box.innerHTML = list.slice(0,50).map(o=>'<div class="preview-order-item"><div style="flex:1;min-width:0"><div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+esc(o.receiver_name)+' ('+(o.quantity||1)+'x '+esc(o.description)+')</div><div class="mini-sub">'+esc(o.waybill_id||'No WB')+' • '+fmtDate(o.created_at)+'</div></div><div style="font-weight:700;color:var(--primary);font-size:12px">'+fmtRs(o.cod)+'</div></div>').join('');
}
function downloadCourierExcel(list, filename){
  if (!list.length){ toast('No orders','error'); return; }
  const headers = ['Waybill Id','Order Number','Receiver Name','Delivery Address','District Name','City','Receiver Phone','COD','Description','Actual Value'];
  const rows = list.map(o=>[o.waybill_id||'',o.order_number||'',o.receiver_name||'',o.delivery_address||'',o.district||'',o.city||'',formatPhoneForCourier(o.receiver_phone),num(o.cod),o.description||'',num(o.actual_value)]);
  const aoa = [headers].concat(rows);
  const ws1 = XLSX.utils.aoa_to_sheet(aoa);
  const ws2 = XLSX.utils.aoa_to_sheet(DISTRICTS.map(d=>[d]));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws1, 'Sheet1');
  XLSX.utils.book_append_sheet(wb, ws2, 'District');
  XLSX.writeFile(wb, filename);
  toast('📥 Exported '+list.length);
}
function exportFiltered(){ const list = filterForExport(); const status = el('expStatus').value; downloadCourierExcel(list, 'MS-Glowing-'+status+'-'+new Date().toISOString().slice(0,10)+'.xlsx'); }
async function bulkCompleteExported(){
  const list = filterForExport().filter(o=>o.status==='ready');
  if (!list.length){ toast('No ready orders','error'); return; }
  if (!confirm('Complete ALL '+list.length+' ready orders?')) return;
  const ids = list.map(o=>o.id);
  setLoading(true,'Completing...');
  try {
    const now = new Date().toISOString();
    for (const o of list){ if (o.item_id && !o.stock_deducted) await adjustStock(o.item_id, -num(o.quantity)); }
    const { error } = await sb.from('orders').update({ status:'completed', completed_at:now, stock_deducted:true, updated_at:now }).in('id', ids);
    if (error) throw error;
    await logActivity('bulk_complete','Completed '+ids.length);
    await fetchCoreData(); renderAll(); renderExportPreview();
    toast('✅ Completed '+ids.length);
  } catch(e){ toast(e.message,'error'); }
  finally{ setLoading(false); }
}

async function downloadBackup(){
  setLoading(true,'Preparing...');
  try {
    const [orders, items, settings, customers, couriers, ranges, roles] = await Promise.all([
      sb.from('orders').select('*').order('created_at',{ascending:false}),
      sb.from('items').select('*'), sb.from('settings').select('*'),
      sb.from('customers').select('*'), sb.from('couriers').select('*'),
      sb.from('waybill_ranges').select('*'), sb.from('user_roles').select('*')
    ]);
    const backup = { generated_at:new Date().toISOString(), app:'MS Glowing', tables:{ orders:orders.data||[], items:items.data||[], settings:settings.data||[], customers:customers.data||[], couriers:couriers.data||[], waybill_ranges:ranges.data||[], user_roles:roles.data||[] } };
    const blob = new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'ms-glowing-backup-'+new Date().toISOString().slice(0,10)+'.json'; a.click();
    URL.revokeObjectURL(url); toast('✅ Downloaded');
  } catch(e){ toast('❌ '+e.message,'error'); }
  finally{ setLoading(false); }
}
async function restoreBackup(event){
  const file = event.target.files[0]; if (!file) return; event.target.value='';
  if (!confirm('⚠️ Replace ALL data?')) return;
  setLoading(true,'Restoring...');
  try {
    const backup = JSON.parse(await file.text());
    if (!backup.tables) throw new Error('Invalid backup');
    const t = backup.tables;
    await sb.from('orders').delete().neq('id','00000000-0000-0000-0000-000000000000');
    await sb.from('items').delete().neq('id','00000000-0000-0000-0000-000000000000');
    await sb.from('customers').delete().neq('phone','___none___');
    await sb.from('couriers').delete().neq('id','00000000-0000-0000-0000-000000000000');
    await sb.from('waybill_ranges').delete().neq('id','00000000-0000-0000-0000-000000000000');
    if (t.items?.length) await sb.from('items').insert(t.items);
    if (t.orders?.length) await sb.from('orders').insert(t.orders);
    if (t.customers?.length) await sb.from('customers').insert(t.customers);
    if (t.couriers?.length) await sb.from('couriers').insert(t.couriers);
    if (t.waybill_ranges?.length) await sb.from('waybill_ranges').insert(t.waybill_ranges);
    if (t.settings?.length) await sb.from('settings').upsert(t.settings,{onConflict:'key'});
    toast('✅ Restored!'); setTimeout(()=>location.reload(),1200);
  } catch(e){ toast('❌ '+e.message,'error'); }
  finally{ setLoading(false); }
}

(async function boot(){
  if (localStorage.getItem(LS.dark)==='1') document.documentElement.setAttribute('data-theme','dark');
  updateThemeBtn();
  populateDistricts();
  try {
    const hasSession = await checkSession();
    if (hasSession) await initApp();
  } catch(e){ console.error('Boot error:', e); }
})();