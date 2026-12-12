/* ===================================================================
   DEMO หน้าตาหลังบ้านใหม่ — เปิดด้วย admin.html?adm=1 | 2 | 3  (ไม่ใส่ = หน้าตาเดิม ไม่เปลี่ยนอะไร)
   1 = กรมท่าคลาสสิก  2 = ขาวมินิมอล  3 = แถบไอคอน
   เมนูจัดเป็น 5 หมวด พับได้ + ค้นหาเมนู + หน้า "ภาพรวม" + มือถือ/iPad ใช้เมนูเลื่อนจากด้านข้าง
   ใช้ปุ่มเมนูเดิมทั้งหมด (ย้ายตำแหน่งเท่านั้น) → ทุกเมนูกดใช้งานได้จริงเหมือนเดิม
   =================================================================== */
(function () {
  'use strict';
  const MODES = { 1: 'กรมท่าคลาสสิก', 2: 'ขาวมินิมอล', 3: 'แถบไอคอน' };
  const urlMode = new URLSearchParams(location.search).get('adm');
  let mode = MODES[urlMode] ? Number(urlMode) : 0;
  if (!mode) return;

  const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  document.documentElement.setAttribute('data-adm', mode);

  // ฟอนต์อ่านง่ายสำหรับข้อมูลเยอะ (หัวข้อยังเป็น Prompt เหมือนหน้าเว็บ)
  const font = document.createElement('link');
  font.rel = 'stylesheet';
  font.href = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai:wght@400;500;600;700&display=swap';
  document.head.appendChild(font);

  // หมวดเมนู: [key, ชื่อหมวด, ไอคอน, [[tabKey, ชื่อเมนู, ไอคอน], ...]]
  const GROUPS = [
    ['overview', 'ภาพรวม', 'fa-gauge-high', [['overview', 'ภาพรวมวันนี้', 'fa-gauge-high']]],
    ['money', 'นักเรียน & การเงิน', 'fa-user-graduate', [
      ['enrollments', 'ผู้สมัครเรียน', 'fa-users-rectangle'],
      ['payments', 'แจ้งชำระเงิน', 'fa-wallet'],
      ['analytics', 'สถิติการสมัคร & รายได้', 'fa-chart-column'],
      ['people', 'นักเรียน & ติวเตอร์ (เช็คชื่อ)', 'fa-id-card-clip']]],
    ['course', 'คอร์ส & ตารางเรียน', 'fa-book-open', [
      ['courses', 'คอร์สเรียน', 'fa-graduation-cap'],
      ['bundles', 'แพ็คคอร์สเรียน', 'fa-boxes-stacked'],
      ['schedule', 'ตารางเรียน', 'fa-calendar-days']]],
    ['content', 'เนื้อหาหน้าเว็บ', 'fa-pen-ruler', [
      ['home', 'หน้าแรก & แคมเปญ', 'fa-house'],
      ['tutors', 'ทีมติวเตอร์', 'fa-user-tie'],
      ['about', 'เกี่ยวกับเรา', 'fa-heart-pulse'],
      ['reviews', 'รีวิว & ผลงานรุ่นพี่', 'fa-comments'],
      ['videos', 'วิดีโอทดลองเรียนฟรี', 'fa-circle-play'],
      ['contact', 'ข้อมูลติดต่อ & แผนที่', 'fa-address-book'],
      ['faq', 'คำถามที่พบบ่อย (FAQ)', 'fa-circle-question']]],
    ['system', 'ระบบ', 'fa-sliders', [
      ['system', 'ตั้งค่า & สำรองข้อมูล', 'fa-sliders'],
      ['security', 'เปลี่ยนรหัสผ่าน', 'fa-key']]]
  ];
  const RAIL = { overview: 'ภาพรวม', money: 'นักเรียน', course: 'คอร์ส', content: 'หน้าเว็บ', system: 'ระบบ' }; // ชื่อสั้นบนแถบไอคอน (แบบ 3)
  const groupOf = key => (GROUPS.find(g => g[3].some(i => i[0] === key)) || GROUPS[0]);
  const itemOf = key => { for (const g of GROUPS) for (const i of g[3]) if (i[0] === key) return i; return null; };

  const OPEN_KEY = 'ng_adm_groups';
  let open = {};
  try { open = JSON.parse(localStorage.getItem(OPEN_KEY) || '{}') || {}; } catch (e) { open = {}; }
  const saveOpen = () => { try { localStorage.setItem(OPEN_KEY, JSON.stringify(open)); } catch (e) {} };
  let railGroup = 'overview'; // แบบ 3: หมวดที่เลือกอยู่
  let currentTab = 'overview';
  let buttons = {};           // tabKey → ปุ่มเมนู (ปุ่มเดิมของหน้า + ปุ่มที่สร้างใหม่)

  /* ---------- ปุ่มเมนู: ใช้ปุ่มเดิม (onclick/badge/id เดิม) แค่เปลี่ยนข้อความ ---------- */
  function collectButtons() {
    document.querySelectorAll('.admin-nav-menu .admin-nav-item, .adm-nav .admin-nav-item').forEach(b => {
      const m = (b.getAttribute('onclick') || '').match(/switchAdminTab\('([a-z]+)'/);
      if (m) buttons[m[1]] = b;
    });
    GROUPS.forEach(g => g[3].forEach(([key, label, icon]) => {
      let b = buttons[key];
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.className = 'admin-nav-item';
        b.setAttribute('onclick', `switchAdminTab('${key}', this)`);
        buttons[key] = b;
      }
      if (b.dataset.admDone) return;
      const badge = b.querySelector('.badge');
      b.innerHTML = `<i class="fa-solid ${icon}"></i><span class="adm-lbl">${esc(label)}</span>`;
      if (badge) { badge.removeAttribute('style'); badge.classList.add('adm-badge'); if (badge.id === 'navPayCountBadge' && !(Number(badge.textContent) > 0)) badge.hidden = true; b.appendChild(badge); }
      b.dataset.admDone = '1';
      b.dataset.tab = key;
      b.title = label;
    }));
  }

  /* ---------- โครงหน้า: เมนูซ้ายเต็มความสูง + คอลัมน์เนื้อหา (แถบบน + สถิติ + เนื้อหา) ---------- */
  function buildShell() {
    const layout = document.querySelector('.admin-layout');
    const aside = document.querySelector('.admin-sidebar');
    const main = document.querySelector('.admin-main-area');
    const top = document.querySelector('.admin-topbar');
    if (!layout || !aside || !main || !top) return false;
    const col = document.createElement('div');
    col.className = 'adm-col';
    layout.insertBefore(col, main);
    col.appendChild(top);
    ['siteStatsStrip', 'siteStatsPanel'].forEach(id => { const el = $(id); if (el) col.appendChild(el); });
    col.appendChild(main);

    // แถบบน: ปุ่มเมนู (มือถือ) + ชื่อหน้าปัจจุบัน
    const left = top.querySelector('.admin-topbar-left');
    const brand = left.cloneNode(true);
    brand.className = 'adm-brand';
    left.innerHTML = `<button type="button" class="adm-burger" data-adm-burger aria-label="เปิดเมนู"><i class="fa-solid fa-bars"></i></button>
      <div class="adm-crumb"><span id="admCrumbGroup">ภาพรวม</span><b id="admCrumbTitle">ภาพรวมวันนี้</b></div>`;
    const status = $('supabaseStatusBadge');
    if (status) status.title = (status.title || '') + ' (คลิกเพื่อทดสอบ)';

    aside.innerHTML = '';
    aside.appendChild(brand);
    const nav = document.createElement('nav');
    nav.className = 'adm-nav';
    aside.appendChild(nav);
    const backdrop = document.createElement('div');
    backdrop.className = 'adm-backdrop';
    backdrop.setAttribute('data-adm-close', '');
    document.body.appendChild(backdrop);
    return true;
  }

  function renderNav() {
    const nav = document.querySelector('.adm-nav');
    if (!nav) return;
    // ย้ายปุ่มออกมาพักก่อน (กันหายตอนล้าง)
    const park = document.createDocumentFragment();
    Object.values(buttons).forEach(b => park.appendChild(b));
    const search = `<label class="adm-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" id="admSearch" placeholder="ค้นหาเมนู เช่น สลิป, ตาราง" autocomplete="off"></label>`;
    if (mode === 3) {
      nav.innerHTML = `<div class="adm-rail">${GROUPS.map(([k, t, ic]) => `<button type="button" class="adm-rail-btn ${railGroup === k ? 'on' : ''}" data-rail="${k}" title="${esc(t)}"><i class="fa-solid ${ic}"></i><span>${esc(RAIL[k] || t)}</span></button>`).join('')}</div>
        <div class="adm-panel">${search}${GROUPS.map(([k, t]) => `<div class="adm-group ${railGroup === k ? 'open' : ''}" data-group="${k}"><div class="adm-panel-title">${esc(t)}</div><div class="adm-items" data-items="${k}"></div></div>`).join('')}</div>`;
    } else {
      nav.innerHTML = search + GROUPS.map(([k, t, ic]) => {
        const isOpen = k === 'overview' || open[k] !== false;
        return `<div class="adm-group ${isOpen ? 'open' : ''} ${k === 'overview' ? 'adm-solo' : ''}" data-group="${k}">
          ${k === 'overview' ? '' : `<button type="button" class="adm-group-h" data-toggle="${k}" aria-expanded="${isOpen}"><i class="fa-solid ${ic}"></i><span>${esc(t)}</span><i class="fa-solid fa-chevron-down adm-chev"></i></button>`}
          <div class="adm-items" data-items="${k}"></div></div>`;
      }).join('');
    }
    GROUPS.forEach(([k, , , items]) => {
      const box = nav.querySelector(`[data-items="${k}"]`);
      items.forEach(([key]) => box.appendChild(buttons[key]));
    });
    // ผู้ดูแลระบบ (ล่างสุด)
    const foot = document.createElement('div');
    foot.className = 'adm-foot';
    foot.innerHTML = `<span class="adm-ava"><i class="fa-solid fa-user-shield"></i></span><div><b>ผู้ดูแลระบบ</b><small><i class="fa-solid fa-circle"></i> ออนไลน์</small></div>
      <button type="button" class="adm-foot-out" onclick="logoutAdmin()" title="ออกจากระบบ"><i class="fa-solid fa-right-from-bracket"></i></button>`;
    (mode === 3 ? nav.querySelector('.adm-panel') : nav).appendChild(foot);
    markActive(currentTab);
  }

  function markActive(key) {
    currentTab = key;
    const k = key === 'security' ? 'system' : key;
    Object.entries(buttons).forEach(([t, b]) => b.classList.toggle('active', t === k));
    const g = groupOf(k);
    const it = itemOf(k);
    if ($('admCrumbGroup')) { $('admCrumbGroup').textContent = g[1]; $('admCrumbTitle').textContent = it ? it[1] : ''; }
    const grp = document.querySelector(`.adm-group[data-group="${g[0]}"]`);
    if (mode === 3) {
      if (railGroup !== g[0]) { railGroup = g[0]; document.querySelectorAll('.adm-rail-btn').forEach(b => b.classList.toggle('on', b.dataset.rail === railGroup)); document.querySelectorAll('.adm-panel .adm-group').forEach(x => x.classList.toggle('open', x.dataset.group === railGroup)); }
    } else if (grp && !grp.classList.contains('open')) { grp.classList.add('open'); open[g[0]] = true; saveOpen(); }
  }

  /* ---------- หน้า "ภาพรวม" ---------- */
  function buildOverview() {
    const main = document.querySelector('.admin-main-area');
    const sec = document.createElement('section');
    sec.id = 'tab-overview';
    sec.className = 'admin-tab-pane';
    main.insertBefore(sec, main.firstChild);
  }
  // ตัวอักษรแรกของชื่อเล่น/ชื่อ (ข้าม "น้อง", คำนำหน้า และสระหน้า เช่น เ แ โ)
  const initial = e => {
    const s = String(e.nickname || '').replace(/^น้อง/, '') || String(e.studentName || '').replace(/^(ด\.ช\.|ด\.ญ\.|เด็กชาย|เด็กหญิง|นางสาว|นาย|นาง|น\.ส\.)\s*/, '');
    return (s.match(/[ก-ฮA-Za-z0-9]/) || ['?'])[0];
  };
  const num = id => { const el = $(id); const n = el ? Number(String(el.textContent).replace(/\D/g, '')) : 0; return isFinite(n) ? n : 0; };
  function renderOverview() {
    const sec = $('tab-overview');
    if (!sec) return;
    const db = window.NewGenDB;
    const courses = db ? db.getCourses().filter(c => !c.isHidden) : [];
    const ens = db ? db.getEnrollments().slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))) : [];
    const active = ens.filter(e => e.status !== 'cancelled');
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
    const newToday = active.filter(e => e.createdAt && new Date(e.createdAt).toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' }) === today).length;
    const pay = num('navPayCountBadge');
    const dateTh = new Date().toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const card = (tab, icon, tone, n, label, sub) => `<button type="button" class="adm-kpi adm-kpi-${tone}" data-go="${tab}"><span class="adm-kpi-ic"><i class="fa-solid ${icon}"></i></span><span class="adm-kpi-txt"><b>${n}</b>${label}<small>${sub}</small></span><i class="fa-solid fa-arrow-right adm-kpi-go"></i></button>`;
    const quick = (tab, icon, label, href) => href
      ? `<a class="adm-quick" href="${href}" target="_blank" rel="noopener"><i class="fa-solid ${icon}"></i>${label}</a>`
      : `<button type="button" class="adm-quick" data-go="${tab}"><i class="fa-solid ${icon}"></i>${label}</button>`;
    const dt = t => (t ? new Date(t).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
    sec.innerHTML = `
      <div class="admin-pane-header adm-hello"><div><h2>สวัสดีครับ แอดมิน 👋</h2><p>${esc(dateTh)} · สรุปงานที่ต้องดูวันนี้</p></div></div>
      <div class="adm-kpis">
        ${card('payments', 'fa-wallet', 'pink', pay, 'สลิปรอตรวจ', pay ? 'กดเพื่อตรวจสลิป' : 'ไม่มีค้างตรวจ')}
        ${card('enrollments', 'fa-user-plus', 'blue', newToday, 'สมัครใหม่วันนี้', `ทั้งหมด ${active.length} รายการ`)}
        ${card('courses', 'fa-graduation-cap', 'navy', courses.length, 'คอร์สที่เปิดอยู่', 'บนหน้าเว็บ')}
        ${card('bundles', 'fa-boxes-stacked', 'amber', num('navBundlesCountBadge'), 'แพ็คคอร์สเรียน', 'โปรโมชันรวมคอร์ส')}
      </div>
      <div class="adm-ov-grid">
        <div class="admin-table-card adm-ov-card">
          <h3><i class="fa-solid fa-clock-rotate-left"></i> ผู้สมัครล่าสุด <button type="button" class="adm-link" data-go="enrollments">ดูทั้งหมด</button></h3>
          ${ens.length ? `<ul class="adm-recent">${ens.slice(0, 6).map(e => `<li><span class="adm-ava-s">${esc(initial(e))}</span>
              <div><b>${esc(e.studentName || '-')}${e.nickname ? ` <small>(${esc(e.nickname)})</small>` : ''}</b><small>${esc(e.courseTitle || '')}</small></div>
              <time>${esc(dt(e.createdAt))}</time></li>`).join('')}</ul>`
            : '<p class="adm-empty"><i class="fa-regular fa-folder-open"></i> ยังไม่มีผู้สมัคร</p>'}
        </div>
        <div class="admin-table-card adm-ov-card">
          <h3><i class="fa-solid fa-bolt"></i> ทางลัด</h3>
          <div class="adm-quicks">
            ${quick('payments', 'fa-receipt', 'ตรวจสลิปแจ้งชำระ')}
            ${quick('courses', 'fa-plus', 'เพิ่ม / แก้คอร์ส')}
            ${quick('schedule', 'fa-calendar-days', 'แก้ตารางเรียน')}
            ${quick('home', 'fa-bullhorn', 'แคมเปญหน้าแรก')}
            ${quick('', 'fa-user-check', 'หน้าเช็คชื่อติวเตอร์', 'staff.html')}
            ${quick('', 'fa-globe', 'ดูหน้าเว็บจริง', 'index.html')}
          </div>
        </div>
      </div>`;
  }

  /* ---------- แถบเลือก demo (ลอยมุมล่าง) ---------- */
  function buildSwitcher() {
    const bar = document.createElement('div');
    bar.className = 'adm-demo-bar';
    bar.innerHTML = `<span><i class="fa-solid fa-palette"></i> Demo หลังบ้าน</span>${Object.entries(MODES).map(([k, t]) => `<button type="button" data-mode="${k}" class="${Number(k) === mode ? 'on' : ''}">${k}. ${t}</button>`).join('')}<a href="admin.html" title="กลับไปหน้าตาเดิม">แบบเดิม</a>`;
    document.body.appendChild(bar);
  }
  function setMode(m) {
    mode = m;
    document.documentElement.setAttribute('data-adm', m);
    const u = new URL(location.href); u.searchParams.set('adm', m); history.replaceState(null, '', u);
    document.querySelectorAll('.adm-demo-bar [data-mode]').forEach(b => b.classList.toggle('on', Number(b.dataset.mode) === m));
    railGroup = groupOf(currentTab)[0];
    renderNav();
  }

  /* ---------- เหตุการณ์ ---------- */
  const closeDrawer = () => document.body.classList.remove('adm-drawer-open');
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-toggle], [data-rail], [data-go], [data-mode], [data-adm-burger], [data-adm-close], .adm-nav .admin-nav-item');
    if (!t) return;
    if (t.dataset.toggle) {
      const g = t.closest('.adm-group'); const isOpen = g.classList.toggle('open');
      t.setAttribute('aria-expanded', isOpen); open[t.dataset.toggle] = isOpen; saveOpen(); return;
    }
    if (t.dataset.rail) {
      railGroup = t.dataset.rail;
      document.querySelectorAll('.adm-rail-btn').forEach(b => b.classList.toggle('on', b.dataset.rail === railGroup));
      document.querySelectorAll('.adm-panel .adm-group').forEach(x => x.classList.toggle('open', x.dataset.group === railGroup));
      const items = GROUPS.find(g => g[0] === railGroup)[3];
      if (items.length === 1) window.switchAdminTab(items[0][0], buttons[items[0][0]]);
      return;
    }
    if (t.dataset.go) { window.switchAdminTab(t.dataset.go); return; }
    if (t.dataset.mode) { setMode(Number(t.dataset.mode)); return; }
    if (t.hasAttribute('data-adm-burger')) { document.body.classList.toggle('adm-drawer-open'); return; }
    if (t.hasAttribute('data-adm-close')) { closeDrawer(); return; }
    if (t.classList.contains('admin-nav-item')) closeDrawer(); // เลือกเมนูบนมือถือ → ปิดเมนู
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });
  document.addEventListener('input', e => {
    if (e.target.id !== 'admSearch') return;
    const q = e.target.value.trim().toLowerCase();
    const nav = document.querySelector('.adm-nav');
    nav.classList.toggle('is-search', !!q);
    Object.entries(buttons).forEach(([key, b]) => {
      const g = groupOf(key);
      const hit = !q || (b.textContent + ' ' + g[1] + ' ' + key).toLowerCase().includes(q)
        || (q.includes('สลิป') && key === 'payments') || (q.includes('เงิน') && (key === 'payments' || key === 'analytics')) || (q.includes('รหัส') && key === 'security');
      b.classList.toggle('adm-hide', !hit);
    });
    nav.querySelectorAll('.adm-group').forEach(g => g.classList.toggle('adm-nohit', !!q && !g.querySelector('.admin-nav-item:not(.adm-hide)')));
  });

  /* ---------- เริ่ม ---------- */
  function start() {
    if (typeof window.switchAdminTab !== 'function') return;
    collectButtons();
    if (!buildShell()) return;
    buildOverview();
    renderNav();
    buildSwitcher();
    // ทุกครั้งที่เปลี่ยนเมนู → อัปเดตแถบบน/เมนูที่เลือก
    const orig = window.switchAdminTab;
    window.switchAdminTab = function (key, btn) {
      const r = orig.call(this, key, btn);
      markActive(key);
      if (key === 'overview') renderOverview();
      if (window.innerWidth > 900) window.scrollTo({ top: 0, behavior: 'instant' });
      return r;
    };
    window.switchAdminTab('overview');
    // ตัวเลขบนการ์ดภาพรวม ตามข้อมูลที่โหลดเสร็จทีหลัง
    let t = null;
    const refresh = () => { clearTimeout(t); t = setTimeout(() => { if ($('tab-overview').classList.contains('active')) renderOverview(); }, 250); };
    document.addEventListener('newgen:synced', refresh);
    ['navPayCountBadge', 'navEnrollCountBadge', 'navBundlesCountBadge'].forEach(id => {
      const el = $(id);
      if (el) new MutationObserver(() => { if (id === 'navPayCountBadge') el.hidden = !(Number(el.textContent) > 0); refresh(); }).observe(el, { childList: true, characterData: true, subtree: true });
    });
    setTimeout(refresh, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
