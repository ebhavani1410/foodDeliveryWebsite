const dishes = [
  {id:'classic-burger',name:'Sunday Smash Burger',category:'Burgers',price:249,rating:'4.9',description:'Double smash patty, cheddar, house sauce',image:'photo-1568901346375-23c9450c58cd',badge:'BESTSELLER',veg:false},
  {id:'burrata-pasta',name:'Creamy Pesto Pasta',category:'Mains',price:289,rating:'4.8',description:'Basil pesto, burrata, toasted pine nuts',image:'photo-1473093295043-cdd812d0e601',badge:'HOUSE FAVOURITE',veg:true},
  {id:'margherita',name:'Garden Margherita',category:'Pizza',price:319,rating:'4.9',description:'San Marzano tomato, basil, fresh mozzarella',image:'photo-1579751626657-72bc17010498',badge:'WOOD FIRED',veg:true},
  {id:'crispy-fries',name:'Truffle Parmesan Fries',category:'Sides',price:149,rating:'4.7',description:'Crispy fries, truffle oil, aged parmesan',image:'photo-1573080496219-bb080dd4f877',badge:'A LITTLE EXTRA',veg:true},
  {id:'grain-bowl',name:'The Green Goddess Bowl',category:'Bowls',price:269,rating:'4.8',description:'Avocado, greens, grains, lemon tahini',image:'photo-1512621776951-a57141f2eefd',badge:'FEEL GOOD',veg:true},
  {id:'brownie',name:'Warm Fudge Brownie',category:'Desserts',price:129,rating:'4.9',description:'Dark chocolate, vanilla bean ice cream',image:'photo-1606313564200-e75d5e30476c',badge:'SWEET THING',veg:true},
  {id:'chicken-wrap',name:'Crispy Chicken Wrap',category:'Mains',price:229,rating:'4.7',description:'Buttermilk chicken, slaw, smoky mayo',image:'photo-1626700051175-6818013e1d4f',badge:'CROWD PLEASER',veg:false},
  {id:'lemonade',name:'Pink Citrus Cooler',category:'Drinks',price:99,rating:'4.6',description:'Fresh lemon, pink grapefruit, mint',image:'photo-1513558161293-cdaf765edfd7',badge:'MADE FRESH',veg:true},
  {id:'tacos',name:'Crispy Cauliflower Tacos',category:'Mains',price:219,rating:'4.8',description:'Chipotle crema, pickled onion, lime',image:'photo-1551504734-5ee1c4a1479b',badge:'PLANT POWER',veg:true}
];
const currency = value => `₹${value}`;
const imageUrl = (id,width=600) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&q=80`;
let cart = {};
let orders = [];
let activeCategory = 'All';
let activeView = 'menu';
let authMode = 'login';
let activeEmail = null;
let scrollSaveTimer;

const $ = selector => document.querySelector(selector);
const categoryList = $('#categoryList');
const menuGrid = $('#menuGrid');
function accountKey(type){return `sunday-${type}:${encodeURIComponent((activeEmail||'').toLowerCase())}`}
function saveCart(){if(activeEmail)localStorage.setItem(accountKey('cart'),JSON.stringify(cart));renderCart()}
function saveAppState(){if(!activeEmail)return;localStorage.setItem(accountKey('state'),JSON.stringify({view:activeView,scrollY:window.scrollY,category:activeCategory,search:$('#searchInput').value,cartOpen:$('#cartDrawer').classList.contains('open')}))}
function restoreAppState(){let state={};try{state=JSON.parse(localStorage.getItem(accountKey('state'))||'{}')}catch{}activeCategory=state.category&&['All',...new Set(dishes.map(d=>d.category))].includes(state.category)?state.category:'All';$('#searchInput').value=state.search||'';renderCategories();renderMenu();setView(state.view==='orders'?'orders':'menu',false);if(state.cartOpen&&cartEntries().length)openCart();requestAnimationFrame(()=>window.scrollTo(0,Math.max(0,Number(state.scrollY)||0)))}
function renderCategories(){
  const categories=['All',...new Set(dishes.map(d=>d.category))];
  categoryList.innerHTML=categories.map(category=>`<button class="category-chip ${category===activeCategory?'active':''}" data-category="${category}">${category==='All'?'✳  All':category}</button>`).join('');
}
function renderMenu(){
  const query=$('#searchInput').value.trim().toLowerCase();
  const filtered=dishes.filter(d=>(activeCategory==='All'||d.category===activeCategory)&&(!query||(d.name+' '+d.description+' '+d.category).toLowerCase().includes(query)));
  menuGrid.innerHTML=filtered.length?filtered.map(d=>`<article class="food-card"><div class="food-photo"><img src="${imageUrl(d.image)}" alt="${d.name}" loading="lazy"><span class="food-badge">${d.veg?'<i class="veg-dot"></i>':''}${d.badge}</span></div><div class="food-content"><div class="food-meta"><h3>${d.name}</h3><span class="rating">★ ${d.rating}</span></div><p class="food-description">${d.description}</p><div class="food-bottom"><span class="food-price">${currency(d.price)}</span><button class="add-button" data-add="${d.id}">+ Add</button></div></div></article>`).join(''):'<p class="no-results">No dishes found. Try another search.</p>';
}
function cartEntries(){return Object.entries(cart).filter(([,qty])=>qty>0).map(([id,qty])=>({dish:dishes.find(d=>d.id===id),qty})).filter(x=>x.dish)}
function renderCart(){
  const entries=cartEntries(), count=entries.reduce((n,x)=>n+x.qty,0), total=entries.reduce((n,x)=>n+x.dish.price*x.qty,0);
  $('#cartCount').textContent=count;$('#drawerCount').textContent=count?`(${count})`:'';$('#fabTotal').textContent=currency(total);$('#subtotalValue').textContent=currency(total);$('#totalValue').textContent=currency(total);
  $('#cartItems').innerHTML=entries.map(({dish,qty})=>`<div class="cart-item"><img src="${imageUrl(dish.image,160)}" alt=""><div class="cart-item-info"><strong>${dish.name}</strong><small>${currency(dish.price)} each</small></div><div class="quantity-control"><button data-qty="${dish.id}" data-delta="-1" aria-label="Remove one ${dish.name}">−</button><span>${qty}</span><button data-qty="${dish.id}" data-delta="1" aria-label="Add one ${dish.name}">+</button></div></div>`).join('');
  $('#cartEmpty').classList.toggle('visible',count===0);$('#cartCheckout').classList.toggle('hidden',count===0);
}
async function renderOrders(){
  const target=$('#ordersList');
  target.innerHTML='<div class="empty-orders"><p>Loading your orders…</p></div>';
  try{const response=await fetch('/api/orders',{credentials:'same-origin'});const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not load your orders.');orders=data.orders||[];}catch(error){target.innerHTML=`<div class="empty-orders"><h2>We couldn’t load your orders.</h2><p>${error.message}</p></div>`;return}
  if(!orders.length){target.innerHTML='<div class="empty-orders"><span>✳</span><h2>Your order story starts here.</h2><p>When you find something delicious, it’ll show up right here.</p><button data-view="menu">Explore the menu →</button></div>';return}
  target.innerHTML=orders.map(order=>`<article class="order-card"><div><div class="order-top"><span class="order-status">${order.status}</span><h3>Sunday order · ${order.id}</h3></div><div class="order-items">${order.items.map(item=>`${item.qty} × ${item.name}`).join(' · ')}</div><div class="order-date">${new Date(order.createdAt).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})} · Cash on delivery</div></div><div class="order-price">${currency(order.total)}<small>Pay on delivery</small></div></article>`).join('');
}
function setView(view,resetScroll=true){activeView=view;$('#menuPage').classList.toggle('hidden',view!=='menu');$('#ordersPage').classList.toggle('hidden',view!=='orders');document.querySelectorAll('.nav-link').forEach(b=>b.classList.toggle('active',b.dataset.view===view));if(view==='orders')renderOrders();if(resetScroll)window.scrollTo({top:0,behavior:'smooth'});saveAppState()}
function openCart(){ $('#cartDrawer').classList.add('open');$('#drawerBackdrop').classList.add('open');document.body.style.overflow='hidden';saveAppState()}
function closeCart(){ $('#cartDrawer').classList.remove('open');$('#drawerBackdrop').classList.remove('open');document.body.style.overflow='';saveAppState()}
function toast(message){const node=$('#toast');node.textContent=message;node.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>node.classList.remove('show'),2200)}
function enterApp(name,email){const first=name.trim().split(/\s+/)[0]||'friend';activeEmail=email;try{cart=JSON.parse(localStorage.getItem(accountKey('cart'))||'{}')}catch{cart={}}$('#authView').classList.add('hidden');$('#appView').classList.remove('hidden');$('#welcomeName').textContent=first;$('#userFirstName').textContent=first;renderCategories();renderMenu();renderCart();restoreAppState()}

categoryList.addEventListener('click',event=>{const button=event.target.closest('[data-category]');if(!button)return;activeCategory=button.dataset.category;renderCategories();renderMenu();saveAppState()});
menuGrid.addEventListener('click',event=>{const button=event.target.closest('[data-add]');if(!button)return;cart[button.dataset.add]=(cart[button.dataset.add]||0)+1;saveCart();toast('Added to your bag ✳')});
$('#searchInput').addEventListener('input',()=>{renderMenu();saveAppState()});
$('#cartFab').addEventListener('click',openCart);$('#closeCart').addEventListener('click',closeCart);$('#drawerBackdrop').addEventListener('click',closeCart);$('#browseButton').addEventListener('click',closeCart);
$('#cartItems').addEventListener('click',event=>{const button=event.target.closest('[data-qty]');if(!button)return;const id=button.dataset.qty;cart[id]=(cart[id]||0)+Number(button.dataset.delta);if(cart[id]<=0)delete cart[id];saveCart()});
document.body.addEventListener('click',event=>{const link=event.target.closest('[data-view]');if(link){event.preventDefault();setView(link.dataset.view)}});
$('#checkoutButton').addEventListener('click',async()=>{const entries=cartEntries();if(!entries.length)return;const button=$('#checkoutButton');button.disabled=true;button.querySelector('span').textContent='Placing…';try{const response=await fetch('/api/orders',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:entries.map(({dish,qty})=>({dishId:dish.id,quantity:qty}))})});const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not place your order.');cart={};saveCart();closeCart();setView('orders');toast(`Order #${data.orderId} placed! Pay cash on delivery ✳`)}catch(error){toast(error.message)}finally{button.disabled=false;button.querySelector('span').textContent='→'}});
document.querySelectorAll('[data-auth-tab]').forEach(button=>button.addEventListener('click',()=>{authMode=button.dataset.authTab;document.querySelectorAll('[data-auth-tab]').forEach(tab=>tab.classList.toggle('active',tab===button));const signup=authMode==='signup';$('#nameField').classList.toggle('hidden',!signup);$('#authName').required=signup;$('#authName').pattern=signup?'[a-z]+(?:[A-Z][a-z]*)*':'';$('#authName').title='Use lower camelCase letters only, for example alexMorgan.';$('#authEmail').pattern=signup?'[A-Za-z0-9._%+-]+@gmail\\.com':'';$('#authEmail').title=signup?'Use an @gmail.com address.':'';$('#authPassword').autocomplete=signup?'new-password':'current-password';$('#authSubmitText').textContent=signup?'Create account':'Log in';$('#authMessage').textContent=signup?'Use a name like alexMorgan and a Gmail address.':'Your next favourite meal is just a few clicks away.';$('#authMessage').classList.remove('error')}));
$('#authForm').addEventListener('submit',async event=>{event.preventDefault();const submit=$('.auth-submit');submit.disabled=true;$('#authMessage').textContent='Connecting securely…';$('#authMessage').classList.remove('error');try{const response=await fetch(authMode==='signup'?'/api/signup':'/api/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:$('#authName').value,email:$('#authEmail').value,password:$('#authPassword').value})});const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not sign in.');enterApp(data.user.name,data.user.email)}catch(error){$('#authMessage').textContent=error.message;$('#authMessage').classList.add('error')}finally{submit.disabled=false}});
$('#logoutButton').addEventListener('click',async()=>{saveAppState();await fetch('/api/logout',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});activeEmail=null;cart={};renderCart();$('#appView').classList.add('hidden');$('#authView').classList.remove('hidden');$('#authPassword').value='';$('#authMessage').textContent='You’ve been logged out.'});
window.addEventListener('scroll',()=>{clearTimeout(scrollSaveTimer);scrollSaveTimer=setTimeout(saveAppState,150)});
async function restoreSession(){try{const response=await fetch('/api/me',{credentials:'same-origin'});const data=await response.json();if(!data.user){renderCart();return}enterApp(data.user.name,data.user.email)}catch(error){renderCart();console.error('Could not restore the saved session:',error)}}
restoreSession();
