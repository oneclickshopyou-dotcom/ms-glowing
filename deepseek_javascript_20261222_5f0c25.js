// ========== SUPABASE CONFIG ==========
const SUPABASE_URL = 'https://ytihobstbiztqrxhpmhe.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_pGOd1W4iSCR8Vk7fPT3BFw_oMoz8jwO';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const OWNER_WHATSAPP = '94741107917';
const DISTRICTS = ['Ampara','Anuradhapura','Badulla','Batticaloa','Colombo','Galle','Gampaha','Hambantota','Jaffna','Kalutara','Kandy','Kegalle','Kilinochchi','Kurunegala','Mannar','Matale','Matara','Monaragala','Mullaitivu','Nuwara Eliya','Polonnaruwa','Puttalam','Ratnapura','Trincomalee','Vavuniya'];

let allItems = [];
let filteredItems = [];
let activeCategory = 'all';
let currentProduct = null;
let currentQty = 1;
let cart = JSON.parse(localStorage.getItem('ms_cart') || '[]');
let lastOrderRef = '';
let lastOrderItems = [];

const el = id => document.getElementById(id);
const esc = s => String(s==null?'':s).replace(/[&<>"']/g, m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const num = n => Number(n)||0;
const fmtRs = n => 'Rs ' + num(n).toLocaleString('en-US');

function toast(msg, type){ const t=el('toast'); t.textContent=msg; t.className='toast show '+(type||''); clearTimeout(t._t); t._t=setTimeout(()=>t.className='toast', 2800); }

function getProductPrice(p){
  const webPrice = num(p.price);
  if (p.offer_price && p.offer_price > 0 && p.offer_price < webPrice) return p.offer_price;
  return webPrice;
}
function getProductImages(p){
  return [p.image_url, p.image_url_2, p.image_url_3].filter(Boolean);
}

async function loadProducts(){
  try {
    const { data, error } = await sb.from('items').select('*').eq('active', true).order('name');
    if (error) throw error;
    allItems = data || [];
    buildCategories();
    applyFilter();
  } catch(e){
    console.error(e);
    el('emptyProducts').hidden = false;
  }
}

function buildCategories(){
  const cats = ['all', ...new Set(allItems.map(i=>i.category).filter(Boolean))];
  const box = el('categoryFilter');
  box.innerHTML = cats.map(c =>
    '<button class="cat-chip'+(c===activeCategory?' active':'')+'" data-cat="'+esc(c)+'">'+(c==='all'?'🛍️ All':esc(c))+'</button>'
  ).join('');
  box.querySelectorAll('.cat-chip').forEach(btn => {
    btn.addEventListener('click', () => { activeCategory = btn.dataset.cat; buildCategories(); applyFilter(); });
  });
}

function applyFilter(){
  filteredItems = activeCategory === 'all' ? allItems : allItems.filter(i => i.category === activeCategory);
  renderProducts();
}

function renderProducts(){
  const grid = el('productGrid');
  const empty = el('emptyProducts');
  if (!filteredItems.length){ grid.innerHTML = ''; empty.hidden = false; return; }
  empty.hidden = true;
  grid.innerHTML = filteredItems.map(item => {
    const hasOffer = item.offer_price && item.offer_price > 0 && item.offer_price < item.price;
    const priceNow = getProductPrice(item);
    const outOfStock = (item.stock || 0) <= 0;
    const imgs = getProductImages(item);
    const imgHtml = imgs.length ? '<img class="product-img" src="'+esc(imgs[0])+'" alt="'+esc(item.name)+'" loading="lazy">' : '<div class="product-placeholder">👜</div>';
    const photosBadge = imgs.length > 1 ? '<div class="badge-photos">📷 '+imgs.length+'</div>' : '';
    return `
      <div class="product" onclick="openProduct('${item.id}')">
        <div class="product-img-wrap">
          ${imgHtml}
          ${hasOffer ? '<div class="badge-offer">SALE</div>' : ''}
          ${outOfStock ? '<div class="badge-out">OUT OF STOCK</div>' : ''}
          ${photosBadge}
        </div>
        <div class="product-body">
          ${item.category ? '<div class="product-cat">'+esc(item.category)+'</div>' : ''}
          <div class="product-name">${esc(item.name)}</div>
          <div class="product-price">
            <span class="price-now">${fmtRs(priceNow)}</span>
            ${hasOffer ? '<span class="price-old">'+fmtRs(item.price)+'</span>' : ''}
          </div>
          <button class="product-btn" ${outOfStock?'disabled':''} onclick="event.stopPropagation(); openProduct('${item.id}')">
            ${outOfStock ? 'Out of Stock' : 'View & Order'}
          </button>
        </div>
      </div>`;
  }).join('');
}

function openProduct(id){
  const item = allItems.find(i => String(i.id) === String(id));
  if (!item) return;
  currentProduct = item;
  currentQty = 1;
  const hasOffer = item.offer_price && item.offer_price > 0 && item.offer_price < item.price;
  const priceNow = getProductPrice(item);
  const outOfStock = (item.stock || 0) <= 0;
  const imgs = getProductImages(item);
  let mainImg = imgs.length ? '<img id="mainProductImg" src="'+esc(imgs[0])+'" alt="">' : '<div class="product-placeholder" style="font-size:80px">👜</div>';
  let thumbs = '';
  if (imgs.length > 1){
    thumbs = '<div class="modal-thumbs">' + imgs.map((u, idx) =>
      '<div class="thumb'+(idx===0?' active':'')+'" onclick="switchProductImg('+idx+', this)"><img src="'+esc(u)+'"></div>'
    ).join('') + '</div>';
  }
  el('productModalContent').innerHTML = `
    <div class="modal-img" id="modalImgWrap">${mainImg}${thumbs}</div>
    <div class="modal-body">
      ${item.category ? '<div class="modal-cat">'+esc(item.category)+'</div>' : ''}
      <h2>${esc(item.name)}</h2>
      ${item.description ? '<div class="modal-desc">'+esc(item.description)+'</div>' : '<div class="modal-desc" style="color:var(--faint)">No description</div>'}
      <div class="modal-price">
        <span class="now">${fmtRs(priceNow)}</span>
        ${hasOffer ? '<span class="old">'+fmtRs(item.price)+'</span>' : ''}
      </div>
      ${outOfStock ? '<p style="color:var(--danger);font-weight:600;margin-bottom:14px;">⚠️ Out of stock</p>' : `
        <div class="qty-row">
          <span style="font-size:13px;font-weight:600;color:var(--muted)">Qty:</span>
          <div class="qty-ctrl">
            <button class="qty-btn" onclick="changeQty(-1)">−</button>
            <div class="qty-val" id="qtyDisplay">1</div>
            <button class="qty-btn" onclick="changeQty(1)">+</button>
          </div>
        </div>
        <div class="modal-actions">
          <button class="modal-btn primary" onclick="addToCartAndClose()">🛒 Add to Cart</button>
          <button class="modal-btn wa" onclick="orderProductWhatsApp()">💬 Order via WhatsApp</button>
        </div>`}
    </div>`;
  window._currentImages = imgs;
  el('productModal').classList.add('show');
  document.body.style.overflow = 'hidden';
}

function switchProductImg(idx, thumbEl){
  const imgs = window._currentImages || [];
  if (!imgs[idx]) return;
  const main = el('mainProductImg');
  if (main) main.src = imgs[idx];
  document.querySelectorAll('.modal-thumbs .thumb').forEach(t => t.classList.remove('active'));
  if (thumbEl) thumbEl.classList.add('active');
}

function closeProductModal(){ el('productModal').classList.remove('show'); document.body.style.overflow = ''; }
function changeQty(d){ currentQty = Math.max(1, currentQty + d); const q = el('qtyDisplay'); if (q) q.textContent = currentQty; }

function addToCartAndClose(){
  if (!currentProduct) return;
  const existing = cart.find(c => String(c.id) === String(currentProduct.id));
  const maxStock = currentProduct.stock || 0;
  if (existing){
    const newQty = existing.qty + currentQty;
    if (newQty > maxStock){ toast('⚠️ Only ' + maxStock + ' in stock', 'error'); return; }
    existing.qty = newQty;
  } else {
    if (currentQty > maxStock){ toast('⚠️ Only ' + maxStock + ' in stock', 'error'); return; }
    cart.push({ id: currentProduct.id, name: currentProduct.name, price: getProductPrice(currentProduct), image: getProductImages(currentProduct)[0] || '', qty: currentQty });
  }
  saveCart();
  closeProductModal();
  toast('✅ Added to cart');
}

function orderProductWhatsApp(){
  if (!currentProduct) return;
  const priceNow = getProductPrice(currentProduct);
  const msg = 'Hi MS Glowing! I want to order:\n\n' +
    'Item: ' + currentProduct.name + '\n' +
    'Qty: ' + currentQty + '\n' +
    'Price: Rs ' + (priceNow * currentQty).toLocaleString() + '\n\n' +
    'Please confirm availability.';
  window.open('https://wa.me/' + OWNER_WHATSAPP + '?text=' + encodeURIComponent(msg), '_blank');
}

function saveCart(){ localStorage.setItem('ms_cart', JSON.stringify(cart)); updateCartCount(); }
function updateCartCount(){ el('cartCount').textContent = cart.reduce((s, c) => s + c.qty, 0); }

function openCart(){
  closeProductModal();
  renderCart();
  el('cartModal').classList.add('show');
  document.body.style.overflow = 'hidden';
}
function closeCart(){ el('cartModal').classList.remove('show'); document.body.style.overflow = ''; }

function renderCart(){
  const box = el('cartBody');
  if (!cart.length){
    box.innerHTML = `<h2>🛒 Your Cart</h2><div class="empty" style="padding:30px 0"><div class="empty-icon">🛒</div><p>Your cart is empty</p><button class="modal-btn primary" style="width:100%;margin-top:14px" onclick="closeCart()">Browse Products</button></div>`;
    return;
  }
  const total = cart.reduce((s, c) => s + c.price * c.qty, 0);
  const districtOpts = '<option value="">-- Select District --</option>' + DISTRICTS.map(d=>'<option value="'+d+'">'+d+'</option>').join('');
  box.innerHTML = `
    <h2>🛒 Your Cart (${cart.reduce((s,c)=>s+c.qty,0)} items)</h2>
    ${cart.map((c, i) => `
      <div class="cart-item">
        ${c.image ? '<img src="'+esc(c.image)+'">' : '<div class="ph">👜</div>'}
        <div class="cart-item-info">
          <div class="cart-item-name">${esc(c.name)}</div>
          <div class="cart-item-meta">${c.qty} × ${fmtRs(c.price)}</div>
        </div>
        <div class="cart-item-right">
          <div style="font-weight:700">${fmtRs(c.price * c.qty)}</div>
          <button class="cart-remove" onclick="removeCartItem(${i})">Remove</button>
        </div>
      </div>`).join('')}
    <div class="cart-total-row"><span>Total</span><span>${fmtRs(total)}</span></div>
    <h3 style="font-size:15px;font-weight:700;margin:16px 0 10px">Delivery Details</h3>
    <div class="form-grp"><label class="form-lbl">Your Name <span class="req">*</span></label><input id="co_name" class="form-inp" placeholder="e.g. Nimal Perera"></div>
    <div class="form-grp"><label class="form-lbl">Phone <span class="req">*</span></label><input id="co_phone" class="form-inp" type="tel" placeholder="07XXXXXXXX"></div>
    <div class="form-grp"><label class="form-lbl">Address <span class="req">*</span></label><textarea id="co_address" class="form-txt" placeholder="No, Street, Town"></textarea></div>
    <div class="form-row">
      <div class="form-grp"><label class="form-lbl">District</label><select id="co_district" class="form-sel">${districtOpts}</select></div>
      <div class="form-grp"><label class="form-lbl">City</label><input id="co_city" class="form-inp" placeholder="e.g. Maharagama"></div>
    </div>
    <div class="form-grp"><label class="form-lbl">Note (optional)</label><input id="co_note" class="form-inp" placeholder="Color, size, special request..."></div>
    <button class="modal-btn primary" style="width:100%;margin-top:14px" onclick="submitOrder()">📤 Place Order (${cart.length} item${cart.length>1?'s':''})</button>
  `;
}

function removeCartItem(i){
  cart.splice(i, 1);
  saveCart();
  renderCart();
}

async function submitOrder(){
  if (!cart.length){ toast('Cart is empty','error'); return; }
  const name = el('co_name').value.trim();
  const phone = el('co_phone').value.trim();
  const address = el('co_address').value.trim();
  const district = el('co_district').value;
  const city = el('co_city').value.trim();
  const note = el('co_note').value.trim();

  if (!name || !phone || !address){
    toast('⚠️ Name, phone & address required','error'); return;
  }

  const cartSnapshot = cart.slice();
  const btn = document.querySelector('#cartBody .modal-btn.primary');
  if (btn){ btn.disabled = true; btn.textContent = 'Placing order...'; }

  try {
    const combinedDescription = cartSnapshot.map(c =>
      (c.qty > 1 ? c.qty + 'x ' : '') + c.name
    ).join(', ');
    const totalQty = cartSnapshot.reduce((s, c) => s + num(c.qty), 0);
    const totalCod = cartSnapshot.reduce((s, c) => s + num(c.price) * num(c.qty), 0);

    const { data, error } = await sb.rpc('create_order', {
      p_receiver_name: name,
      p_receiver_phone: phone,
      p_delivery_address: address,
      p_district: district || null,
      p_city: city || null,
      p_postal_code: null,
      p_description: combinedDescription,
      p_quantity: totalQty,
      p_actual_value: totalCod,
      p_cod: totalCod,
      p_courier: null,
      p_courier_charge: 0,
      p_item_id: null,
      p_cost_price: 0,
      p_notes: note || null,
      p_status: 'customer_order',
      p_source: 'customer',
      p_waybill_id: null
    });

    if (error) throw error;
    if (!data) throw new Error('Order creation returned no data');

    const orderNum = data.order_number;

    try {
      await sb.from('customers').upsert({
        phone: phone, name: name, address: address,
        district: district || '', city: city || '',
        updated_at: new Date().toISOString()
      }, { onConflict: 'phone' });
    } catch(e){ console.log('Customer upsert skipped:', e.message); }

    lastOrderRef = orderNum;
    lastOrderItems = cartSnapshot;

    cart = [];
    saveCart();
    closeCart();
    showSuccessScreen();
  } catch(e){
    console.error(e);
    toast('❌ ' + (e.message || 'Order failed'), 'error');
  } finally {
    if (btn){ btn.disabled = false; btn.textContent = '📤 Place Order'; }
  }
}

function showSuccessScreen(){
  el('successRef').textContent = lastOrderRef + (lastOrderItems.length > 1 ? ' · ' + lastOrderItems.length + ' items' : '');
  el('successItems').innerHTML = lastOrderItems.map(c =>
    '<div class="si"><span>'+esc(c.name)+' × '+c.qty+'</span><span><b>'+fmtRs(c.price * c.qty)+'</b></span></div>'
  ).join('') + '<div class="si" style="border-top:1px dashed #ccc;margin-top:6px;padding-top:6px;font-weight:700"><span>Total COD</span><span>'+fmtRs(lastOrderItems.reduce((s,c)=>s+c.price*c.qty,0))+'</span></div>';
  el('successModal').classList.add('show');
  document.body.style.overflow = 'hidden';
}

function closeSuccessModal(){
  el('successModal').classList.remove('show');
  document.body.style.overflow = '';
}

el('year').textContent = new Date().getFullYear();
updateCartCount();
loadProducts();