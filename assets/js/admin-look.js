/* ===================================================================
   หน้าตาหลังบ้าน "กรมท่าคลาสสิก" (เจ้าของเลือก 2026-12-12) — คู่กับ assets/css/admin-look.css
   เมนูจัดเป็น 5 หมวด พับได้ + ค้นหาเมนู + หน้า "ภาพรวม" + มือถือ/iPad ใช้เมนูเลื่อนจากด้านซ้าย
   ใช้ปุ่มเมนูเดิมทั้งหมด (ย้ายตำแหน่งเท่านั้น) → ทุกเมนูกดใช้งานได้จริงเหมือนเดิม
   =================================================================== */
(function () {
  'use strict';
  const mode = 1;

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
      ['analytics', 'สถิติการสมัคร & รายได้', 'fa-chart-column']]],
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

  const groupOf = key => (GROUPS.find(g => g[3].some(i => i[0] === key)) || GROUPS[0]);
  const itemOf = key => { for (const g of GROUPS) for (const i of g[3]) if (i[0] === key) return i; return null; };

  const OPEN_KEY = 'ng_adm_groups';
  let open = {};
  try { open = JSON.parse(localStorage.getItem(OPEN_KEY) || '{}') || {}; } catch (e) { open = {}; }
  const saveOpen = () => { try { localStorage.setItem(OPEN_KEY, JSON.stringify(open)); } catch (e) {} };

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
    // ฟอร์มค้นหาแยกของตัวเอง → Chrome ไม่มองว่าเป็นช่องอีเมลล็อกอิน (เคยเติมอีเมลแอดมินให้เอง)
    const search = `<form class="adm-search" role="search" autocomplete="off" onsubmit="return false"><i class="fa-solid fa-magnifying-glass"></i><input type="search" id="admSearch" name="adm-menu-q" placeholder="ค้นหาเมนู เช่น สลิป, ตาราง" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="ค้นหาเมนู" data-lpignore="true" data-1p-ignore></form>`;
    nav.innerHTML = search + GROUPS.map(([k, t, ic]) => {
      const isOpen = k === 'overview' || open[k] !== false;
      return `<div class="adm-group ${isOpen ? 'open' : ''} ${k === 'overview' ? 'adm-solo' : ''}" data-group="${k}">
        ${k === 'overview' ? '' : `<button type="button" class="adm-group-h" data-toggle="${k}" aria-expanded="${isOpen}"><i class="fa-solid ${ic}"></i><span>${esc(t)}</span><i class="fa-solid fa-chevron-down adm-chev"></i></button>`}
        <div class="adm-items" data-items="${k}"></div></div>`;
    }).join('');
    GROUPS.forEach(([k, , , items]) => {
      const box = nav.querySelector(`[data-items="${k}"]`);
      items.forEach(([key]) => box.appendChild(buttons[key]));
    });
    // ผู้ดูแลระบบ (ล่างสุด)
    const foot = document.createElement('div');
    foot.className = 'adm-foot';
    foot.innerHTML = `<span class="adm-ava"><i class="fa-solid fa-user-shield"></i></span><div><b>ผู้ดูแลระบบ</b><small><i class="fa-solid fa-circle"></i> ออนไลน์</small></div>
      <button type="button" class="adm-foot-out" onclick="logoutAdmin()" title="ออกจากระบบ"><i class="fa-solid fa-right-from-bracket"></i></button>`;
    nav.appendChild(foot);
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
    if (grp && !grp.classList.contains('open')) { grp.classList.add('open'); open[g[0]] = true; saveOpen(); }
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
      <div id="admStorageAlert" class="adm-storage-alert"></div>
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
            ${quick('payments', 'fa-receipt', 'ตรวจสลิป')}
            ${quick('courses', 'fa-plus', 'เพิ่ม / แก้คอร์ส')}
            ${quick('schedule', 'fa-calendar-days', 'แก้ตารางเรียน')}
            ${quick('home', 'fa-bullhorn', 'แคมเปญหน้าแรก')}

            ${quick('', 'fa-globe', 'ดูหน้าเว็บจริง', 'index.html')}
          </div>
        </div>
      </div>`;
    if (window.NewGenSlipStorage) window.NewGenSlipStorage.alert($('admStorageAlert'));
  }

  /* ---------- เหตุการณ์ ---------- */
  const closeDrawer = () => document.body.classList.remove('adm-drawer-open');
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-toggle], [data-go], [data-adm-burger], [data-adm-close], .adm-nav .admin-nav-item');
    if (!t) return;
    if (t.dataset.toggle) {
      const g = t.closest('.adm-group'); const isOpen = g.classList.toggle('open');
      t.setAttribute('aria-expanded', isOpen); open[t.dataset.toggle] = isOpen; saveOpen(); return;
    }
    if (t.dataset.go) { window.switchAdminTab(t.dataset.go); return; }

    if (t.hasAttribute('data-adm-burger')) { document.body.classList.toggle('adm-drawer-open'); return; }
    if (t.hasAttribute('data-adm-close')) { closeDrawer(); return; }
    if (t.classList.contains('admin-nav-item')) closeDrawer(); // เลือกเมนูบนมือถือ → ปิดเมนู
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });
  // กันเบราว์เซอร์เติมอีเมลลงช่องค้นหาเอง: ถ้ามีค่าโผล่มาโดยไม่ได้พิมพ์/วาง → ล้างทิ้ง
  let searchTyped = false;
  const isAutoFill = el => !searchTyped && /@/.test(el.value);
  document.addEventListener('keydown', e => { if (e.target.id === 'admSearch') searchTyped = true; }, true);
  document.addEventListener('paste', e => { if (e.target.id === 'admSearch') searchTyped = true; }, true);
  const wipeAutoFill = () => { const el = $('admSearch'); if (el && el.value && isAutoFill(el)) el.value = ''; };
  [300, 1000, 2500].forEach(ms => setTimeout(wipeAutoFill, ms));
  document.addEventListener('input', e => {
    if (e.target.id !== 'admSearch') return;
    if (isAutoFill(e.target)) { e.target.value = ''; }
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

  /* ---------- ตาราง → การ์ดบน iPad/มือถือ + กันบรรทัดตก ----------
     ใส่ data-role / data-l ให้ช่องตาราง (CSS ใช้แสดงเป็นการ์ดเมื่อจอแคบ) และให้ป้ายสั้น ๆ อยู่บรรทัดเดียว */
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const roleOf = s => (/^(#|ลำดับ|เรียง|เลื่อนตำแหน่ง)$/.test(s) ? 'order' : /^(รูป|ภาพ)/.test(s) ? 'thumb' : /จัดการ/.test(s) ? 'actions' : 'field');
  function prepTable(table) {
    const ths = [...table.querySelectorAll('thead th')];
    if (!ths.length || !table.tBodies[0]) return;
    table.classList.add('adm-cardify');
    const labels = ths.map(th => clean(th.textContent));
    const roles = labels.map(roleOf);
    const ti = labels.findIndex((l, i) => roles[i] === 'field' && /ชื่อ|ข้อมูลนักเรียน|หัวข้อ/.test(l));
    if (ti >= 0) roles[ti] = 'title';
    [...table.tBodies[0].rows].forEach(tr => {
      let col = 0;
      [...tr.cells].forEach(td => {
        if (td.colSpan > 1 || tr.cells.length === 1) { td.dataset.role = 'full'; col += td.colSpan; return; }
        td.dataset.role = roles[col] || 'field';
        td.dataset.l = labels[col] || '';
        col++;
      });
    });
  }
  const RANGE = /([ปม])\.\s?(\d+)\s*-\s*([ปม])\.\s?(\d+)/g; // "ป.4 - ป.5" → ไม่ตัดกลางวงเล็บ
  const HAS_RANGE = /([ปม])\.\s?(\d+)\s*-\s*([ปม])\.\s?(\d+)/;
  function polish(scope) {
    scope.querySelectorAll('.admin-tab-pane:not(#tab-payments) .admin-data-table').forEach(prepTable);
    scope.querySelectorAll('.admin-data-table td *, .cap-percent-pill, .admin-subtab-btn, .badge, .enroll-stat-label').forEach(el => {
      if (el.classList.contains('adm-nw') || el.children.length > 3) return;
      const s = clean(el.textContent);
      if (s && s.length <= 24) el.classList.add('adm-nw');
    });
    const tw = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, { acceptNode: n => (HAS_RANGE.test(n.nodeValue) && !n.parentElement.closest('select, option, textarea, script, style, input') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
    const hits = []; let n;
    while ((n = tw.nextNode())) hits.push(n);
    hits.forEach(x => { x.nodeValue = x.nodeValue.replace(RANGE, '$1.$2 - $3.$4'); });
  }
  // การ์ด: ชื่ออยู่แถวเดียวกับลำดับ/รูป ส่วนข้อมูลอื่นขึ้นแถวถัดไป → วัดความกว้างช่องหน้าชื่อจริง
  const cardMq = window.matchMedia('(max-width: 1100px)');
  function sizeCards(scope) {
    if (!cardMq.matches) return;
    scope.querySelectorAll('.admin-tab-pane.active table.adm-cardify').forEach(table => {
      const tr = [...table.tBodies[0].rows].find(r => r.offsetParent && r.querySelector('td[data-role="title"]'));
      if (!tr) return;
      const tdT = tr.querySelector('td[data-role="title"]');
      let w = 0;
      for (const td of tr.cells) { if (td === tdT) break; w += td.getBoundingClientRect().width + 22; }
      // ช่องหน้าชื่อกว้างเกินครึ่งการ์ด (เช่น ติวเตอร์บนมือถือ) → ให้ชื่อขึ้นบรรทัดใหม่เต็มแถว
      table.style.setProperty('--lead', (w > tr.clientWidth * 0.45 ? 0 : Math.ceil(w)) + 'px');
    });
  }
  function watchContent() {
    const main = document.querySelector('.admin-main-area');
    if (!main) return;
    let t = null;
    const run = () => { clearTimeout(t); t = setTimeout(() => { polish(main); sizeCards(main); }, 120); };
    new MutationObserver(run).observe(main, { childList: true, subtree: true });
    window.addEventListener('resize', run);
    document.addEventListener('click', e => { if (e.target.closest('.adm-nav, .admin-subtab-btn')) setTimeout(run, 60); });
    polish(main);
    sizeCards(main);
  }

  /* ---------- แถบบันทึกติดล่างจอ + เตือน "ยังไม่ได้บันทึก" (หน้าที่ปุ่มบันทึกอยู่บนสุด) ---------- */
  const SAVEBARS = [
    ['#subtabHomeGeneral', '#tab-home > .admin-pane-header .btn-primary', 'บันทึกข้อความหน้าแรก'],
    ['#tab-about', '#tab-about > .admin-pane-header .btn-primary', 'บันทึกข้อมูลเกี่ยวกับเรา'],
    ['#tab-contact', '#tab-contact > .admin-pane-header .btn-primary', 'บันทึกข้อมูลติดต่อ']
  ];
  let unsaved = false;
  function buildSaveBars() {
    SAVEBARS.forEach(([hostSel, btnSel, label]) => {
      const host = document.querySelector(hostSel);
      const orig = document.querySelector(btnSel);
      if (!host || !orig) return;
      orig.classList.add('adm-moved-save');
      const old = host.querySelector('.admin-contact-editor-grid > div[style*="grid-column"]'); // ปุ่มบันทึกล่างเดิมของหน้าติดต่อ
      if (old) old.remove();
      const bar = document.createElement('div');
      bar.className = 'faq-admin-savebar adm-savebar';
      bar.innerHTML = `<span class="faq-admin-dirty" hidden><i class="fa-solid fa-circle-exclamation"></i> มีการแก้ไขที่ยังไม่ได้บันทึก</span>
        <button type="button" class="btn-primary"><i class="fa-solid fa-floppy-disk"></i> ${esc(label)}</button>`;
      host.appendChild(bar);
      const note = bar.querySelector('.faq-admin-dirty');
      const mark = e => { if (e.target.closest('.adm-savebar')) return; note.hidden = false; unsaved = true; };
      host.addEventListener('input', mark);
      host.addEventListener('change', mark);
      bar.querySelector('button').addEventListener('click', () => { orig.click(); note.hidden = true; unsaved = !!document.querySelector('.adm-savebar .faq-admin-dirty:not([hidden])'); });
    });
    window.addEventListener('beforeunload', e => { if (unsaved) { e.preventDefault(); e.returnValue = ''; } });
  }

  /* ---------- เริ่ม ---------- */
  function start() {
    if (typeof window.switchAdminTab !== 'function') return;
    collectButtons();
    if (!buildShell()) return;
    buildOverview();
    renderNav();
    buildSaveBars();
    watchContent();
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
