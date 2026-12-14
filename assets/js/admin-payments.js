/* ===================================================================
   หลังบ้าน เมนู "2.2 แจ้งชำระเงิน"
   - รายการแจ้งชำระ (ตาราง payments) : ตัวกรอง, ดูสลิป, ยืนยัน/ไม่ผ่าน, โน้ต, ลบ, ส่งออก CSV
   - ตั้งค่าหน้า payment.html (app_data key 'payment') : บัญชี/QR, รายการคอร์ส-งวด-ชั้น-ปุ่มหมายเหตุ, ช่องบังคับ
   ต้องรัน supabase/16-payments.sql ก่อน (ตาราง + bucket ส่วนตัว payment-slips)
   =================================================================== */
(function () {
  'use strict';

  const esc = s => String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const $ = id => document.getElementById(id);
  const db = () => window.NewGenDB;
  const toast = (m, t) => (typeof window.showToast === 'function' ? window.showToast(m, t) : alert(m));
  const SLIP_RE = /^private:payment-slips\/(slip-[0-9]+-[a-f0-9]{24}\.(?:jpg|jpeg|png|webp))$/;

  const STATUS = {
    pending: { t: 'รอตรวจสอบ', i: 'fa-hourglass-half' },
    confirmed: { t: 'ยืนยันแล้ว', i: 'fa-circle-check' },
    rejected: { t: 'ไม่ผ่าน', i: 'fa-circle-xmark' }
  };
  // ช่องในฟอร์มหน้าเว็บ (ลำดับเดียวกับหน้า payment.html) — lock = บังคับเสมอ
  const FIELDS = [
    ['studentName', 'ชื่อ-นามสกุลนักเรียน', true], ['nickname', 'ชื่อเล่น'], ['grade', 'ชั้น'], ['school', 'โรงเรียน'],
    ['phone', 'เบอร์โทรผู้ปกครอง'], ['course', 'คอร์สที่ชำระ'], ['installment', 'งวดที่ชำระ'], ['amount', 'ยอดเงินที่โอน'],
    ['paidDate', 'วันที่โอน'], ['paidTime', 'เวลาที่โอน'], ['slip', 'สลิปการโอน', true], ['note', 'หมายเหตุ']
  ];
  const LISTS = [
    ['courses', 'คอร์สเรียนปกติ', 'fa-book-open', 'เช่น คอร์ส ม.1 เทอม 2'],
    ['bundles', 'แพ็คคอร์ส', 'fa-boxes-stacked', 'เช่น แพ็ค ม.4 ฟิสิกส์-เคมี'],
    ['installments', 'งวดที่ชำระ', 'fa-layer-group', 'เช่น งวดที่ 4'],
    ['grades', 'ชั้นเรียน', 'fa-user-graduate', 'เช่น ม.6 (Dek70)'],
    ['noteChips', 'ปุ่มช่วยเขียนหมายเหตุ', 'fa-tags', 'เช่น ชำระค่าหนังสือ']
  ];

  let rows = null;          // null = ยังไม่โหลด
  let loadErr = '';
  let loading = false;
  let sub = 'list';
  let shellReady = false;
  const flt = { q: '', status: '', dateBy: 'created', from: '', to: '', course: '', installment: '', grade: '' };
  let draft = null;         // ค่าตั้งค่าที่กำลังแก้
  let dirty = false;
  let openId = null;        // รายการที่เปิดดูอยู่

  /* ---------------- ตัวช่วย ---------------- */
  const bkkDate = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' }); // YYYY-MM-DD
  const thDateTime = t => new Date(t).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  const thDate = d => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? new Date(d + 'T12:00:00+07:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : (d || ''));
  const num = a => { const n = Number(String(a || '').replace(/[^\d.]/g, '')); return isFinite(n) ? n : 0; };
  const baht = n => n.toLocaleString('th-TH', { maximumFractionDigits: 2 });
  const d = r => r.data || {};
  const BUNDLE_PREFIX = 'แพ็คคอร์ส: '; // payment.js ใส่หน้าชื่อแพ็คตอนส่ง
  const isBundle = s => String(s || '').indexOf(BUNDLE_PREFIX) === 0;
  const missingTable = msg => /PGRST205|PGRST202|does not exist|Could not find the table|relation .*payments|404/i.test(String(msg || ''));

  /* ---------------- โหลดข้อมูล ---------------- */
  async function loadRows() {
    if (loading) return;
    loading = true;
    renderList();
    try {
      rows = await window.supabaseTable('GET', 'payments?select=*&order=created_at.desc&limit=5000');
      loadErr = '';
    } catch (err) {
      loadErr = missingTable(err.message) ? 'setup' : (err.message || 'error');
      if (!rows) rows = null;
    }
    loading = false;
    updateBadge();
    renderFilterOptions();
    renderList();
  }

  function updateBadge(pendingCount) {
    const b = $('navPayCountBadge');
    if (!b) return;
    const n = pendingCount !== undefined ? pendingCount : (rows ? rows.filter(r => r.status === 'pending').length : 0);
    b.textContent = n;
    b.style.display = n > 0 ? '' : 'none';
  }

  // ตัวเลขรอตรวจบนเมนู (เรียกตอนเปิดหลังบ้าน — โหลดแค่ id)
  let badgeAt = 0;
  async function loadPaymentBadge() {
    if (Date.now() - badgeAt < 30000 || typeof window.supabaseTable !== 'function') return;
    badgeAt = Date.now();
    try {
      const r = await window.supabaseTable('GET', 'payments?select=id&status=eq.pending&limit=1000');
      if (!rows) updateBadge(Array.isArray(r) ? r.length : 0);
    } catch (e) { /* ยังไม่ได้รัน SQL — ไม่ต้องแสดงอะไร */ }
  }

  /* ---------------- โครงหน้า ---------------- */
  function shell() {
    const root = $('payAdminRoot');
    if (!root) return false;
    if (shellReady) return true;
    root.innerHTML = `
      <div class="admin-enroll-subtabs pa-subtabs">
        <button type="button" class="admin-subtab-btn active" data-pa-sub="list"><i class="fa-solid fa-receipt"></i> รายการแจ้งชำระ</button>
        <button type="button" class="admin-subtab-btn" data-pa-sub="settings"><i class="fa-solid fa-gear"></i> ตั้งค่าหน้าแจ้งชำระ</button>
        <button type="button" class="admin-subtab-btn" data-pa-sub="storage"><i class="fa-solid fa-hard-drive"></i> พื้นที่ & ล้างสลิป</button>
      </div>
      <div id="paSubList">
        <div class="pa-stats" id="paStats"></div>
        <div class="pa-filters">
          <label class="pa-f pa-f-q"><span>ค้นหา</span><input type="search" data-flt="q" placeholder="ชื่อ / ชื่อเล่น / โรงเรียน / เบอร์ / เลขอ้างอิง"></label>
          <label class="pa-f"><span>สถานะ</span><select data-flt="status"><option value="">ทุกสถานะ</option><option value="pending">รอตรวจสอบ</option><option value="confirmed">ยืนยันแล้ว</option><option value="rejected">ไม่ผ่าน</option></select></label>
          <label class="pa-f"><span>กรองวันที่จาก</span><select data-flt="dateBy"><option value="created">วันที่แจ้ง</option><option value="paid">วันที่โอน (ตามสลิป)</option></select></label>
          <label class="pa-f"><span>ตั้งแต่</span><input type="date" data-flt="from"></label>
          <label class="pa-f"><span>ถึง</span><input type="date" data-flt="to"></label>
          <label class="pa-f pa-f-wide"><span>คอร์ส</span><select data-flt="course" id="paFltCourse"></select></label>
          <label class="pa-f"><span>งวด</span><select data-flt="installment" id="paFltInst"></select></label>
          <label class="pa-f"><span>ชั้น</span><select data-flt="grade" id="paFltGrade"></select></label>
          <div class="pa-f pa-f-btns">
            <div class="pa-quick"><button type="button" data-quick="today">วันนี้</button><button type="button" data-quick="7">7 วัน</button><button type="button" data-quick="month">เดือนนี้</button></div>
            <button type="button" class="pa-clear" data-clear-flt><i class="fa-solid fa-eraser"></i> ล้างตัวกรอง</button>
          </div>
        </div>
        <div class="pa-result-bar" id="paResultBar"></div>
        <div id="paList"></div>
      </div>
      <div id="paSubSettings" hidden></div>
      <div id="paSubStorage" hidden></div>`;
    shellReady = true;
    renderFilterOptions();
    return true;
  }

  function switchSub(s) {
    sub = s;
    document.querySelectorAll('[data-pa-sub]').forEach(b => b.classList.toggle('active', b.dataset.paSub === s));
    $('paSubList').hidden = s !== 'list';
    $('paSubSettings').hidden = s !== 'settings';
    $('paSubStorage').hidden = s !== 'storage';
    if (s === 'settings') { if (!dirty || !draft) draft = makeDraft(); renderSettings(); }
    if (s === 'storage' && window.NewGenSlipStorage) window.NewGenSlipStorage.open($('paSubStorage'));
  }

  function renderFilterOptions() {
    if (!shellReady) return;
    const all = rows || [];
    const c = db() ? db().getPaymentConfig() : window.PAYMENT_DEFAULTS;
    const uniq = (arr) => [...new Set(arr.map(x => String(x || '').trim()).filter(Boolean))];
    const fill = (id, label, values, key) => {
      const el = $(id);
      if (!el) return;
      el.innerHTML = `<option value="">${label}</option>` + values.map(v => `<option ${flt[key] === v ? 'selected' : ''}>${esc(v)}</option>`).join('');
    };
    const cs = uniq(all.map(r => d(r).course)).sort((a, b) => a.localeCompare(b, 'th'));
    const cel = $('paFltCourse');
    if (cel) {
      const o = v => `<option value="${esc(v)}" ${flt.course === v ? 'selected' : ''}>${esc(isBundle(v) ? v.slice(BUNDLE_PREFIX.length) : v)}</option>`;
      const nb = cs.filter(v => !isBundle(v)), bb = cs.filter(isBundle);
      cel.innerHTML = '<option value="">ทุกคอร์ส</option>'
        + (bb.length ? `<option value="__course__" ${flt.course === '__course__' ? 'selected' : ''}>เฉพาะคอร์สเรียนปกติ</option><option value="__bundle__" ${flt.course === '__bundle__' ? 'selected' : ''}>เฉพาะแพ็คคอร์ส</option>` : '')
        + (nb.length ? `<optgroup label="${bb.length ? 'คอร์สเรียนปกติ' : 'คอร์ส'}">${nb.map(o).join('')}</optgroup>` : '')
        + (bb.length ? `<optgroup label="แพ็คคอร์ส">${bb.map(o).join('')}</optgroup>` : '');
    }
    fill('paFltInst', 'ทุกงวด', uniq([...(c.installments || []), ...all.map(r => d(r).installment)]), 'installment');
    fill('paFltGrade', 'ทุกชั้น', uniq([...(c.grades || []), ...all.map(r => d(r).grade)]), 'grade');
  }

  /* ---------------- รายการ ---------------- */
  function filtered() {
    const q = flt.q.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return (rows || []).filter(r => {
      const x = d(r);
      if (flt.status && r.status !== flt.status) return false;
      if (flt.course === '__bundle__') { if (!isBundle(x.course)) return false; }
      else if (flt.course === '__course__') { if (isBundle(x.course)) return false; }
      else if (flt.course && x.course !== flt.course) return false;
      if (flt.installment && x.installment !== flt.installment) return false;
      if (flt.grade && x.grade !== flt.grade) return false;
      if (flt.from || flt.to) {
        const day = flt.dateBy === 'paid' ? (x.paidDate || '') : (r.day || bkkDate(r.created_at));
        if (!day) return false;
        if (flt.from && day < flt.from) return false;
        if (flt.to && day > flt.to) return false;
      }
      if (q) {
        const hay = [r.id, x.studentName, x.nickname, x.school, x.course, x.note, r.admin_note].join(' ').toLowerCase();
        const phoneHit = qDigits.length >= 3 && String(x.phone || '').replace(/\D/g, '').includes(qDigits);
        if (!hay.includes(q) && !phoneHit) return false;
      }
      return true;
    });
  }

  function statusPill(s) {
    const st = STATUS[s] || STATUS.pending;
    return `<span class="pa-st pa-st-${esc(s)}"><i class="fa-solid ${st.i}"></i> ${st.t}</span>`;
  }

  function renderStats(list) {
    const el = $('paStats');
    if (!el) return;
    const all = rows || [];
    const cnt = s => all.filter(r => r.status === s).length;
    const card = (key, label, n, icon) => `<button type="button" class="pa-stat pa-stat-${key} ${flt.status === key ? 'on' : ''}" data-stat="${key}">
        <i class="fa-solid ${icon}"></i><span><b>${n}</b>${label}</span></button>`;
    el.innerHTML = card('', 'ทั้งหมด', all.length, 'fa-receipt')
      + card('pending', 'รอตรวจสอบ', cnt('pending'), 'fa-hourglass-half')
      + card('confirmed', 'ยืนยันแล้ว', cnt('confirmed'), 'fa-circle-check')
      + card('rejected', 'ไม่ผ่าน', cnt('rejected'), 'fa-circle-xmark');
    const sum = s => list.filter(r => !s || r.status === s).reduce((a, r) => a + num(d(r).amount), 0);
    const bar = $('paResultBar');
    if (bar) bar.innerHTML = rows
      ? `<span>แสดง <b>${list.length}</b> จาก ${all.length} รายการ</span><span>ยอดรวมที่แสดง <b>${baht(sum())}</b> บาท</span><span class="pa-sum-ok">ยืนยันแล้ว <b>${baht(sum('confirmed'))}</b> บาท</span><span class="pa-sum-wait">รอตรวจ <b>${baht(sum('pending'))}</b> บาท</span>`
      : '';
  }

  function renderList() {
    const box = $('paList');
    if (!box) return;
    if (loadErr === 'setup') {
      renderStats([]);
      box.innerHTML = `<div class="pa-notice"><i class="fa-solid fa-circle-info"></i><div><b>ระบบแจ้งชำระเงินยังไม่เปิดใช้</b><br>
        รันไฟล์ <code>supabase/16-payments.sql</code> ใน Supabase → SQL Editor ก่อน แล้วกด <b>โหลดใหม่</b>
        (หน้าเว็บส่งแจ้งชำระได้หลังรันไฟล์นี้)</div></div>`;
      return;
    }
    if (loadErr) {
      renderStats([]);
      box.innerHTML = `<div class="pa-notice pa-notice-err"><i class="fa-solid fa-triangle-exclamation"></i><div>โหลดรายการไม่สำเร็จ ลองกดโหลดใหม่ หรือออกจากระบบแล้วเข้าใหม่<br><small>${esc(loadErr).slice(0, 200)}</small></div></div>`;
      return;
    }
    if (!rows) { box.innerHTML = '<div class="pa-empty"><i class="fa-solid fa-spinner fa-spin"></i> กำลังโหลด...</div>'; return; }
    const list = filtered();
    renderStats(list);
    if (!list.length) {
      box.innerHTML = `<div class="pa-empty"><i class="fa-regular fa-folder-open"></i> ${rows.length ? 'ไม่พบรายการตามตัวกรอง' : 'ยังไม่มีผู้แจ้งชำระเงิน'}</div>`;
      return;
    }
    box.innerHTML = `<div class="admin-table-card pa-table-card"><table class="pa-table">
      <thead><tr><th>แจ้งเมื่อ</th><th>นักเรียน</th><th>คอร์ส / งวด</th><th class="pa-r">ยอดเงิน</th><th>โอนเมื่อ</th><th>สถานะ</th><th></th></tr></thead>
      <tbody>${list.map(r => {
        const x = d(r);
        return `<tr class="pa-tr pa-tr-${esc(r.status)}" data-open="${esc(r.id)}">
          <td data-l="แจ้งเมื่อ"><div class="pa-when">${esc(thDateTime(r.created_at))}</div><div class="pa-ref">${esc(r.id)}${x.duplicateOf ? ' <span class="pa-dup" title="สลิปเดียวกับ ' + esc(x.duplicateOf) + '"><i class="fa-solid fa-clone"></i> สลิปซ้ำ</span>' : ''}${!r.slip && x.slipRemovedAt ? ' <span class="pa-gone" title="ล้างสลิปเก่าแล้ว ข้อมูลรายการยังอยู่"><i class="fa-solid fa-box-archive"></i> ลบรูปแล้ว</span>' : ''}</div></td>
          <td data-l="นักเรียน"><div class="pa-name">${esc(x.studentName)}${x.nickname ? ` <span>(${esc(x.nickname)})</span>` : ''}</div><div class="pa-sub">${[x.grade, x.school].filter(Boolean).map(esc).join(' · ')}</div>${x.phone ? `<div class="pa-sub"><i class="fa-solid fa-phone"></i> ${esc(x.phone)}</div>` : ''}</td>
          <td data-l="คอร์ส / งวด"><div>${isBundle(x.course) ? '<span class="pa-pack">แพ็ค</span> ' + esc(x.course.slice(BUNDLE_PREFIX.length)) : esc(x.course || '-')}</div><div class="pa-sub">${esc(x.installment || '')}</div></td>
          <td data-l="ยอดเงิน" class="pa-r pa-amt">${x.amount ? esc(num(x.amount) > 0 ? baht(num(x.amount)) : x.amount) + ' ฿' : '-'}</td>
          <td data-l="โอนเมื่อ"><div class="pa-when">${esc(thDate(x.paidDate)) || '-'}</div>${x.paidTime ? `<div class="pa-sub">${esc(x.paidTime)} น.</div>` : ''}</td>
          <td data-l="สถานะ">${statusPill(r.status)}</td>
          <td class="pa-act"><button type="button" class="pa-open-btn" data-open="${esc(r.id)}"><i class="fa-solid fa-magnifying-glass"></i> ตรวจสลิป</button></td>
        </tr>`;
      }).join('')}</tbody></table></div>`;
  }

  /* ---------------- รายละเอียด + สลิป ---------------- */
  function modal() {
    let m = $('paModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'paModal';
    m.className = 'pa-modal';
    m.hidden = true;
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.innerHTML = '<div class="pa-modal-box" id="paModalBox"></div>';
    document.body.appendChild(m);
    m.addEventListener('click', e => { if (e.target === m) closeDetail(); });
    document.addEventListener('keydown', e => {
      if (m.hidden) return;
      if (e.key === 'Escape') closeDetail();
      if (e.target.closest && e.target.closest('textarea, input, select')) return;
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    });
    return m;
  }

  function closeDetail() { const m = $('paModal'); if (m) m.hidden = true; document.body.classList.remove('pa-lock'); openId = null; }

  function step(dir) {
    const list = filtered();
    const i = list.findIndex(r => r.id === openId);
    const n = list[i + dir];
    if (n) openDetail(n.id);
  }

  async function openDetail(id) {
    const r = (rows || []).find(x => x.id === id);
    if (!r) return;
    openId = id;
    const m = modal();
    const x = d(r);
    const list = filtered();
    const idx = list.findIndex(z => z.id === id);
    const row = (label, v) => v ? `<div class="pa-dl-row"><dt>${label}</dt><dd>${v}</dd></div>` : '';
    $('paModalBox').innerHTML = `
      <div class="pa-m-head">
        <div><div class="pa-m-ref">${esc(r.id)} ${statusPill(r.status)}</div><div class="pa-m-when">แจ้งเมื่อ ${esc(thDateTime(r.created_at))}${r.reviewed_at ? ` · ตรวจเมื่อ ${esc(thDateTime(r.reviewed_at))}` : ''}</div></div>
        <div class="pa-m-nav">
          <button type="button" data-step="-1" ${idx <= 0 ? 'disabled' : ''} title="รายการก่อนหน้า"><i class="fa-solid fa-chevron-left"></i></button>
          <span>${idx + 1}/${list.length}</span>
          <button type="button" data-step="1" ${idx < 0 || idx >= list.length - 1 ? 'disabled' : ''} title="รายการถัดไป"><i class="fa-solid fa-chevron-right"></i></button>
          <button type="button" class="pa-m-x" data-close title="ปิด"><i class="fa-solid fa-xmark"></i></button>
        </div>
      </div>
      <div class="pa-m-body">
        <div class="pa-slip" id="paSlip"><div class="pa-slip-load"><i class="fa-solid fa-spinner fa-spin"></i> กำลังโหลดสลิป...</div></div>
        <div class="pa-m-info">
          ${x.duplicateOf ? `<div class="pa-warn"><i class="fa-solid fa-clone"></i><div><b>สลิปนี้เคยถูกส่งมาแล้ว</b> ในรายการ <button type="button" class="pa-link" data-open="${esc(x.duplicateOf)}">${esc(x.duplicateOf)}</button> — ตรวจให้แน่ใจว่าไม่ใช่การแจ้งซ้ำ</div></div>` : ''}
          <dl class="pa-dl">
            ${row('นักเรียน', `<b>${esc(x.studentName)}</b>${x.nickname ? ` (${esc(x.nickname)})` : ''}`)}
            ${row('ชั้น', esc(x.grade))}
            ${row('โรงเรียน', esc(x.school))}
            ${row('เบอร์ผู้ปกครอง', x.phone ? `<a href="tel:${esc(String(x.phone).replace(/[^\d+]/g, ''))}">${esc(x.phone)}</a>` : '')}
            ${row(isBundle(x.course) ? 'แพ็คคอร์ส' : 'คอร์ส', esc(isBundle(x.course) ? x.course.slice(BUNDLE_PREFIX.length) : x.course))}
            ${row('งวด', esc(x.installment))}
            ${row('ยอดเงิน', x.amount ? `<b class="pa-amt">${esc(x.amount)} บาท</b>` : '')}
            ${row('วัน-เวลาโอน', [thDate(x.paidDate), x.paidTime ? x.paidTime + ' น.' : ''].filter(Boolean).map(esc).join(' '))}
            ${row('หมายเหตุ', esc(x.note).replace(/\n/g, '<br>'))}
          </dl>
          <label class="pa-note"><span>โน้ตของแอดมิน (ผู้ปกครองไม่เห็น)</span>
            <textarea id="paAdminNote" rows="2" maxlength="500" placeholder="เช่น ยอดไม่ครบ ขาด 500 บาท / โทรแจ้งแล้ว">${esc(r.admin_note || '')}</textarea></label>
          <div class="pa-m-actions">
            ${r.status !== 'confirmed' ? '<button type="button" class="pa-btn pa-btn-ok" data-status="confirmed"><i class="fa-solid fa-circle-check"></i> ยืนยันการชำระ</button>' : ''}
            ${r.status !== 'rejected' ? '<button type="button" class="pa-btn pa-btn-no" data-status="rejected"><i class="fa-solid fa-circle-xmark"></i> ไม่ผ่าน</button>' : ''}
            ${r.status !== 'pending' ? '<button type="button" class="pa-btn pa-btn-wait" data-status="pending"><i class="fa-solid fa-rotate-left"></i> กลับเป็นรอตรวจ</button>' : ''}
            <button type="button" class="pa-btn pa-btn-note" data-save-note><i class="fa-solid fa-floppy-disk"></i> บันทึกโน้ต</button>
          </div>
          <div class="pa-m-foot"><button type="button" class="pa-del" data-del><i class="fa-solid fa-trash-can"></i> ลบรายการนี้</button></div>
        </div>
      </div>`;
    m.hidden = false;
    document.body.classList.add('pa-lock');

    // สลิป: ลิงก์ชั่วคราว 1 ชม. (แอดมินเท่านั้น)
    const slipBox = $('paSlip');
    if (!r.slip && x.slipRemovedAt) {
      slipBox.innerHTML = `<div class="pa-slip-load pa-slip-gone"><i class="fa-solid fa-box-archive"></i> ลบรูปสลิปแล้ว<br><small>ล้างสลิปเก่าเมื่อ ${esc(thDateTime(x.slipRemovedAt))}<br>ข้อมูลรายการยังอยู่ครบ</small></div>`;
      return;
    }
    let url = '';
    if (SLIP_RE.test(r.slip || '') && db()) url = await db().getStudentImageUrl(r.slip);
    if (openId !== id || !slipBox.isConnected) return;
    if (url && url.startsWith(window.SUPABASE_CONFIG.url + '/')) {
      slipBox.innerHTML = `<a href="${esc(url)}" target="_blank" rel="noopener" title="เปิดรูปเต็ม"><img src="${esc(url)}" alt="สลิปการโอน ${esc(r.id)}"></a>
        <a class="pa-slip-full" href="${esc(url)}" target="_blank" rel="noopener"><i class="fa-solid fa-up-right-from-square"></i> เปิดรูปเต็ม / ซูม</a>`;
    } else {
      slipBox.innerHTML = '<div class="pa-slip-load pa-slip-bad"><i class="fa-solid fa-image"></i> เปิดสลิปไม่สำเร็จ<br><small>ลองโหลดใหม่ หรือออกจากระบบแล้วเข้าใหม่</small></div>';
    }
  }

  async function patchRow(id, body, okMsg) {
    const btns = document.querySelectorAll('#paModalBox button');
    btns.forEach(b => { b.disabled = true; });
    try {
      const res = await window.supabaseTable('PATCH', `payments?id=eq.${encodeURIComponent(id)}`, body);
      const updated = Array.isArray(res) && res[0] ? res[0] : null;
      if (!updated) throw new Error('ไม่มีสิทธิ์แก้ไข หรือไม่พบรายการ');
      const i = rows.findIndex(r => r.id === id);
      if (i >= 0) rows[i] = updated;
      updateBadge();
      renderList();
      toast(okMsg, 'success');
      if (openId === id) openDetail(id);
    } catch (err) {
      toast('⚠️ บันทึกไม่สำเร็จ: ' + String(err.message || '').slice(0, 120), 'error');
      btns.forEach(b => { b.disabled = false; });
    }
  }

  function setStatus(id, status) {
    const note = ($('paAdminNote') ? $('paAdminNote').value : '').trim().slice(0, 500);
    const body = { status, admin_note: note, reviewed_at: status === 'pending' ? null : new Date().toISOString() };
    const msg = status === 'confirmed' ? '✅ ยืนยันการชำระแล้ว' : (status === 'rejected' ? 'บันทึกว่า "ไม่ผ่าน" แล้ว' : 'กลับเป็น "รอตรวจสอบ" แล้ว');
    return patchRow(id, body, msg);
  }

  async function deleteRow(id) {
    const r = rows.find(x => x.id === id);
    if (!r) return;
    if (!confirm(`ลบรายการ ${id} (${d(r).studentName || ''}) และรูปสลิป?\n\nลบแล้วกู้คืนไม่ได้`)) return;
    try {
      const res = await window.supabaseTable('DELETE', `payments?id=eq.${encodeURIComponent(id)}`);
      if (!Array.isArray(res) || !res.length) throw new Error('ไม่มีสิทธิ์ลบ หรือไม่พบรายการ');
      const m = String(r.slip || '').match(SLIP_RE);
      const stillUsed = rows.some(x => x.id !== id && x.slip === r.slip);
      if (m && !stillUsed) {
        const out = await db().deleteStorageFiles('payment-slips', [m[1]]);
        if (out.errors.length) console.warn('[payments] slip delete', out.errors);
      }
      rows = rows.filter(x => x.id !== id);
      closeDetail();
      updateBadge();
      renderList();
      toast('🗑️ ลบรายการแล้ว', 'success');
    } catch (err) {
      toast('⚠️ ลบไม่สำเร็จ: ' + String(err.message || '').slice(0, 120), 'error');
    }
  }

  /* ---------------- ส่งออก CSV ---------------- */
  function exportCsv() {
    if (!rows || !rows.length) { toast('ยังไม่มีรายการให้ส่งออก', 'warning'); return; }
    const list = filtered();
    // กันสูตร Excel ที่แฝงมากับข้อมูลจากหน้าเว็บ (=, +, -, @)
    const cell = v => { let s = String(v === undefined || v === null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const head = ['เลขอ้างอิง', 'แจ้งเมื่อ', 'สถานะ', 'ชื่อ-นามสกุล', 'ชื่อเล่น', 'ชั้น', 'โรงเรียน', 'เบอร์ผู้ปกครอง', 'คอร์ส', 'งวด', 'ยอดเงิน', 'วันที่โอน', 'เวลาโอน', 'หมายเหตุ', 'โน้ตแอดมิน', 'สลิปซ้ำกับ'];
    const lines = list.map(r => {
      const x = d(r);
      return [r.id, thDateTime(r.created_at), (STATUS[r.status] || {}).t || r.status, x.studentName, x.nickname, x.grade, x.school, x.phone,
        x.course, x.installment, num(x.amount) || x.amount, x.paidDate, x.paidTime, x.note, r.admin_note, x.duplicateOf].map(cell).join(',');
    });
    const blob = new Blob(['﻿' + [head.map(cell).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `แจ้งชำระเงิน-${bkkDate(Date.now())}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(`ส่งออก ${list.length} รายการแล้ว`, 'success');
  }

  /* ---------------- ตั้งค่าหน้าแจ้งชำระ ---------------- */
  const siteCourses = () => (db() ? db().getCourses().filter(c => !c.isHidden).map(c => c.title).filter(Boolean) : []);
  const siteBundles = () => (db() ? db().getBundles().filter(b => b && b.active !== false).slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0)).map(b => String(b.name || '').trim()).filter(Boolean) : []);
  const SITE = { courses: siteCourses, bundles: siteBundles };
  const MODE = { courses: 'courseMode', bundles: 'bundleMode' };

  function makeDraft() {
    const raw = db().getPaymentSettings();
    const c = JSON.parse(JSON.stringify(db().getPaymentConfig()));
    c.courseMode = Array.isArray(raw.courses) && raw.courses.length ? 'custom' : 'auto';
    if (c.courseMode === 'auto') c.courses = [];
    c.bundleMode = Array.isArray(raw.bundles) && raw.bundles.length ? 'custom' : 'auto';
    if (c.bundleMode === 'auto') c.bundles = [];
    return c;
  }

  function setDirty(v) {
    dirty = v;
    const n = $('paDirty');
    if (n) n.style.display = v ? '' : 'none';
  }

  function listEditor(key, title, icon, ph) {
    const auto = !!MODE[key] && draft[MODE[key]] === 'auto';
    const items = auto ? SITE[key]() : draft[key];
    const off = key === 'bundles' && !draft.showBundles;
    const rname = key === 'bundles' ? 'paBundleMode' : 'paCourseMode';
    return `<div class="pa-set-card pa-list-card ${off ? 'is-off' : ''}" data-list="${key}">
      <h4><i class="fa-solid ${icon}"></i> ${title} <small>${off ? 'ปิดอยู่' : items.length + ' รายการ'}</small></h4>
      ${key === 'bundles' ? `<label class="pa-switch pa-switch-sm"><input type="checkbox" data-set="showBundles" ${draft.showBundles ? 'checked' : ''}><span class="pa-switch-ui"></span><span>ให้ผู้ปกครองเลือก "แพ็คคอร์ส" ได้</span></label>` : ''}
      ${MODE[key] ? `<div class="pa-mode">
          <label><input type="radio" name="${rname}" value="auto" ${auto ? 'checked' : ''}> ${key === 'bundles' ? 'ใช้แพ็คคอร์สที่เปิดขายบนเว็บ' : 'ใช้รายชื่อคอร์สบนเว็บ'}อัตโนมัติ <small>(${key === 'bundles' ? 'สร้าง/ปิดขายที่เมนูแพ็คคอร์สเรียน' : 'เพิ่ม/ซ่อนคอร์สที่เมนูคอร์สเรียน'} แล้วตามให้เอง · หน้าเว็บจัดกลุ่มตามระดับชั้นให้)</small></label>
          <label><input type="radio" name="${rname}" value="custom" ${auto ? '' : 'checked'}> กำหนดรายการเอง <small>(เพิ่ม-ลบ-เรียงได้)</small></label>
        </div>` : ''}
      <ol class="pa-li-list ${auto ? 'is-auto' : ''}">${items.map((v, i) => auto
        ? `<li><span class="pa-li-auto">${esc(v)}</span></li>`
        : `<li><input type="text" value="${esc(v)}" data-li="${i}" maxlength="120">
            <button type="button" data-mv="-1" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="ขึ้น"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" data-mv="1" data-i="${i}" ${i === items.length - 1 ? 'disabled' : ''} title="ลง"><i class="fa-solid fa-arrow-down"></i></button>
            <button type="button" class="pa-li-del" data-rm="${i}" title="ลบ"><i class="fa-solid fa-trash-can"></i></button></li>`).join('')}</ol>
      ${auto ? '' : `<div class="pa-li-add"><input type="text" placeholder="${esc(ph)}" data-add-input maxlength="120"><button type="button" data-add><i class="fa-solid fa-plus"></i> เพิ่ม</button></div>
        ${MODE[key] ? `<button type="button" class="pa-li-pull" data-pull-courses><i class="fa-solid fa-cloud-arrow-down"></i> ดึง${key === 'bundles' ? 'แพ็คคอร์ส' : 'คอร์ส'}ที่ยังไม่มีจากเว็บ</button>` : ''}`}
      <p class="pa-li-tip">ผู้ปกครองเลือก "อื่น ๆ (พิมพ์เอง)" ได้เสมอ${key === 'noteChips' ? ' · ลบหมด = ไม่แสดงปุ่ม' : ''}</p>
    </div>`;
  }

  function renderSettings() {
    const box = $('paSubSettings');
    if (!box || !draft) return;
    const b = draft.bank;
    const inp = (path, label, val, extra = '') => `<label class="pa-in"><span>${label}</span><input type="text" data-set="${path}" value="${esc(val)}" ${extra}></label>`;
    box.innerHTML = `
      <div class="pa-set-grid">
        <div class="pa-set-card">
          <h4><i class="fa-solid fa-power-off"></i> หน้าแจ้งชำระเงิน <a href="payment.html" target="_blank" rel="noopener" class="pa-open-page">เปิดดูหน้าเว็บ <i class="fa-solid fa-arrow-up-right-from-square"></i></a></h4>
          <label class="pa-switch"><input type="checkbox" data-set="enabled" ${draft.enabled ? 'checked' : ''}><span class="pa-switch-ui"></span>
            <span>${draft.enabled ? '<b class="pa-on">เปิดรับแจ้งชำระผ่านเว็บ</b>' : '<b class="pa-off">ปิดชั่วคราว</b> (หน้าเว็บจะให้ส่งสลิปทาง LINE แทน)'}</span></label>
          <label class="pa-in"><span>ข้อความใต้หัวข้อหน้าเว็บ</span><textarea rows="2" data-set="desc" maxlength="300">${esc(draft.desc)}</textarea></label>
          <label class="pa-in"><span>ข้อความหลังส่งสำเร็จ</span><textarea rows="2" data-set="doneText" maxlength="300">${esc(draft.doneText)}</textarea></label>
        </div>

        <div class="pa-set-card pa-bank-card">
          <h4><i class="fa-solid fa-building-columns"></i> บัญชีรับโอน &amp; QR Code</h4>
          <div class="pa-bank-flex">
            <div class="pa-qr-edit">
              <div class="pa-qr-prev"><img src="${esc(b.qrImage)}" alt="QR ปัจจุบัน" id="paQrPrev"></div>
              <label class="pa-qr-up"><input type="file" accept="image/png,image/jpeg,image/webp" data-qr-file hidden><i class="fa-solid fa-upload"></i> อัปโหลด QR ใหม่</label>
              ${b.qrImage !== window.PAYMENT_DEFAULTS.bank.qrImage ? '<button type="button" class="pa-qr-reset" data-qr-reset>ใช้ QR เดิมของสถาบัน</button>' : ''}
              <small>ใช้รูป QR ที่ครอปเฉพาะตัว QR ชัด ๆ · ลองสแกนจากหน้าเว็บด้วยมือถือทุกครั้งหลังเปลี่ยน</small>
            </div>
            <div class="pa-bank-fields">
              ${inp('bank.bankName', 'ธนาคาร', b.bankName, 'maxlength="60"')}
              ${inp('bank.accountName', 'ชื่อบัญชี', b.accountName, 'maxlength="80"')}
              ${inp('bank.accountNo', 'เลขที่บัญชี', b.accountNo, 'maxlength="30"')}
              ${inp('bank.qrNote', 'ข้อความใต้ QR', b.qrNote, 'maxlength="120"')}
            </div>
          </div>
        </div>
      </div>

      <h3 class="pa-set-h"><i class="fa-solid fa-list-check"></i> ตัวเลือกในฟอร์ม</h3>
      <div class="pa-set-grid pa-set-grid-4">${LISTS.map(l => listEditor(...l)).join('')}</div>

      <h3 class="pa-set-h"><i class="fa-solid fa-asterisk"></i> ช่องที่บังคับกรอก</h3>
      <div class="pa-set-card">
        <div class="pa-req-grid">${FIELDS.map(([k, label, lock]) => `<label class="pa-req ${lock ? 'is-lock' : ''}">
          <input type="checkbox" data-req="${k}" ${lock || draft.required[k] !== false ? 'checked' : ''} ${lock ? 'disabled' : ''}>
          <span>${label}${lock ? ' <small>(บังคับเสมอ)</small>' : ''}</span></label>`).join('')}</div>
        <p class="pa-li-tip">ช่องที่ไม่ติ๊ก หน้าเว็บจะขึ้นว่า "(ไม่บังคับ)" · ช่องยินยอมเก็บข้อมูล (PDPA) บังคับเสมอ</p>
      </div>

      <div class="faq-admin-savebar pa-savebar">
        <span class="faq-admin-dirty" id="paDirty" style="${dirty ? '' : 'display:none'}"><i class="fa-solid fa-circle-exclamation"></i> มีการแก้ไขที่ยังไม่ได้บันทึก</span>
        <div style="display:flex; gap:8px; margin-left:auto; flex-wrap:wrap;">
          <button type="button" class="btn-secondary" data-set-reset><i class="fa-solid fa-rotate-left"></i> คืนค่าตั้งต้น</button>
          <button type="button" class="btn-primary" data-set-save id="paSaveBtn"><i class="fa-solid fa-floppy-disk"></i> บันทึกการตั้งค่า</button>
        </div>
      </div>`;
  }

  function setPath(path, v) {
    const [a, b] = path.split('.');
    if (b) draft[a][b] = v; else draft[a] = v;
  }

  async function saveSettings() {
    const btn = $('paSaveBtn');
    const clean = arr => arr.map(x => String(x || '').trim()).filter(Boolean);
    const out = {
      enabled: !!draft.enabled,
      desc: String(draft.desc || '').trim(),
      doneText: String(draft.doneText || '').trim(),
      bank: Object.fromEntries(Object.entries(draft.bank).map(([k, v]) => [k, String(v || '').trim()])),
      courses: draft.courseMode === 'custom' ? clean(draft.courses) : [],
      bundles: draft.bundleMode === 'custom' ? clean(draft.bundles) : [],
      showBundles: !!draft.showBundles,
      grades: clean(draft.grades),
      installments: clean(draft.installments),
      noteChips: clean(draft.noteChips),
      required: Object.fromEntries(FIELDS.map(([k, , lock]) => [k, lock ? true : draft.required[k] !== false]))
    };
    if (!out.bank.accountNo || !out.bank.accountName) { toast('⚠️ กรุณากรอกชื่อบัญชีและเลขที่บัญชี', 'warning'); return; }
    if (draft.showBundles && draft.bundleMode === 'custom' && !out.bundles.length) { toast('⚠️ รายการแพ็คคอร์สว่าง — เพิ่มอย่างน้อย 1 แพ็ค หรือเลือก "ใช้แพ็คคอร์สที่เปิดขายบนเว็บอัตโนมัติ"', 'warning'); return; }
    if (draft.courseMode === 'custom' && !out.courses.length) { toast('⚠️ รายการคอร์สว่าง — เพิ่มอย่างน้อย 1 คอร์ส หรือเลือก "ใช้รายชื่อคอร์สบนเว็บอัตโนมัติ"', 'warning'); return; }
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> กำลังบันทึก...'; }
    const res = await db().savePaymentSettings(out);
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> บันทึกการตั้งค่า'; }
    if (res && res.success) {
      setDirty(false);
      draft = makeDraft();
      renderSettings();
      renderFilterOptions();
      toast('✅ บันทึกการตั้งค่าหน้าแจ้งชำระแล้ว', 'success');
    } else {
      toast('⚠️ บันทึกไม่สำเร็จ: ' + ((res && res.error) || 'ลองใหม่อีกครั้ง'), 'error');
    }
  }

  async function uploadQr(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast('⚠️ กรุณาเลือกไฟล์รูป PNG / JPG', 'warning'); return; }
    if (file.size > 3 * 1024 * 1024) { toast('⚠️ รูปใหญ่เกิน 3 MB กรุณาครอปเฉพาะตัว QR', 'warning'); return; }
    toast('กำลังอัปโหลด QR...', 'success');
    // ไม่บีบอัดรูป QR (กันสแกนไม่ติด) — อัปโหลดไฟล์เดิมตรง ๆ
    const url = await db().uploadImageToSupabase(file, 'payment-qr.' + (file.type === 'image/png' ? 'png' : (file.type === 'image/webp' ? 'webp' : 'jpg')));
    if (!url) { toast('⚠️ อัปโหลดไม่สำเร็จ ลองใหม่อีกครั้ง', 'error'); return; }
    draft.bank.qrImage = url;
    setDirty(true);
    renderSettings();
    toast('อัปโหลดแล้ว — ตรวจรูปแล้วกด "บันทึกการตั้งค่า"', 'success');
  }

  /* ---------------- เหตุการณ์ ---------------- */
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.matches && t.matches('#payAdminRoot [data-flt="q"]')) { flt.q = t.value; renderList(); return; }
    if (!draft || !t.closest || !t.closest('#paSubSettings')) return;
    if (t.dataset.set && t.type !== 'checkbox') { setPath(t.dataset.set, t.value); setDirty(true); return; }
    if (t.dataset.li !== undefined) {
      const key = t.closest('[data-list]').dataset.list;
      draft[key][Number(t.dataset.li)] = t.value;
      setDirty(true);
    }
  });

  document.addEventListener('change', e => {
    const t = e.target;
    if (!t.closest) return;
    if (t.closest('#paSubList') && t.dataset.flt && t.dataset.flt !== 'q') { flt[t.dataset.flt] = t.value; renderList(); return; }
    if (!t.closest('#paSubSettings') || !draft) return;
    if (t.dataset.set === 'enabled') { draft.enabled = t.checked; setDirty(true); renderSettings(); return; }
    if (t.dataset.set === 'showBundles') { draft.showBundles = t.checked; setDirty(true); renderSettings(); return; }
    if (t.dataset.req) { draft.required[t.dataset.req] = t.checked; setDirty(true); return; }
    if (t.name === 'paCourseMode' || t.name === 'paBundleMode') {
      const key = t.name === 'paBundleMode' ? 'bundles' : 'courses';
      draft[MODE[key]] = t.value;
      if (t.value === 'custom' && !draft[key].filter(Boolean).length) draft[key] = SITE[key]();
      setDirty(true); renderSettings(); return;
    }
    if (t.matches('[data-qr-file]') && t.files && t.files[0]) { uploadQr(t.files[0]); t.value = ''; }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches && e.target.matches('#paSubSettings [data-add-input]')) {
      e.preventDefault();
      e.target.closest('[data-list]').querySelector('[data-add]').click();
    }
  });

  document.addEventListener('click', e => {
    const t = e.target.closest ? e.target.closest('button, [data-open], [data-stat]') : null;
    if (!t) return;
    const inRoot = t.closest('#payAdminRoot');
    const inModal = t.closest('#paModal');
    if (!inRoot && !inModal) return;

    if (t.dataset.paSub) { switchSub(t.dataset.paSub); return; }
    if (t.dataset.stat !== undefined) {
      flt.status = t.dataset.stat;
      const sel = document.querySelector('#payAdminRoot [data-flt="status"]');
      if (sel) sel.value = flt.status;
      renderList(); return;
    }
    if (t.dataset.quick) {
      const today = bkkDate(Date.now());
      flt.dateBy = 'created';
      flt.to = today;
      flt.from = t.dataset.quick === 'today' ? today
        : t.dataset.quick === '7' ? bkkDate(Date.now() - 6 * 864e5)
          : today.slice(0, 8) + '01';
      document.querySelectorAll('#payAdminRoot [data-flt]').forEach(el => { if (flt[el.dataset.flt] !== undefined && el.dataset.flt !== 'q') el.value = flt[el.dataset.flt]; });
      renderList(); return;
    }
    if (t.hasAttribute('data-clear-flt')) {
      Object.assign(flt, { q: '', status: '', dateBy: 'created', from: '', to: '', course: '', installment: '', grade: '' });
      document.querySelectorAll('#payAdminRoot [data-flt]').forEach(el => { el.value = flt[el.dataset.flt]; });
      renderList(); return;
    }
    if (t.dataset.open) { openDetail(t.dataset.open); return; }
    if (inModal) {
      if (t.hasAttribute('data-close')) { closeDetail(); return; }
      if (t.dataset.step) { step(Number(t.dataset.step)); return; }
      if (t.dataset.status && openId) { setStatus(openId, t.dataset.status); return; }
      if (t.hasAttribute('data-save-note') && openId) { patchRow(openId, { admin_note: ($('paAdminNote').value || '').trim().slice(0, 500) }, 'บันทึกโน้ตแล้ว'); return; }
      if (t.hasAttribute('data-del') && openId) { deleteRow(openId); return; }
      return;
    }
    // ตั้งค่า
    const card = t.closest('[data-list]');
    if (card && draft) {
      const key = card.dataset.list;
      const arr = draft[key];
      if (t.dataset.rm !== undefined) { arr.splice(Number(t.dataset.rm), 1); }
      else if (t.dataset.mv) { const i = Number(t.dataset.i), j = i + Number(t.dataset.mv); if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; }
      else if (t.hasAttribute('data-add')) {
        const inp = card.querySelector('[data-add-input]');
        const v = (inp.value || '').trim();
        if (!v) { inp.focus(); return; }
        if (arr.includes(v)) { toast('มีรายการนี้อยู่แล้ว', 'warning'); return; }
        arr.push(v);
      } else if (t.hasAttribute('data-pull-courses')) {
        const add = SITE[key]().filter(x => !arr.includes(x));
        if (!add.length) { toast('มีครบทุกรายการบนเว็บแล้ว', 'success'); return; }
        arr.push(...add);
        toast(`เพิ่ม ${add.length} รายการจากเว็บ`, 'success');
      } else return;
      setDirty(true);
      renderSettings();
      if (t.hasAttribute('data-add')) { const n = document.querySelector(`#paSubSettings [data-list="${key}"] [data-add-input]`); if (n) n.focus(); }
      return;
    }
    if (t.hasAttribute('data-qr-reset') && draft) { draft.bank.qrImage = window.PAYMENT_DEFAULTS.bank.qrImage; setDirty(true); renderSettings(); return; }
    if (t.hasAttribute('data-set-reset') && draft) {
      if (!confirm('คืนค่าตั้งต้นทั้งหมด (บัญชี, QR, รายการ, ช่องบังคับ)?\nยังไม่บันทึกจนกว่าจะกด "บันทึกการตั้งค่า"')) return;
      draft = JSON.parse(JSON.stringify(window.PAYMENT_DEFAULTS));
      draft.courseMode = 'auto';
      draft.bundleMode = 'auto';
      setDirty(true); renderSettings(); return;
    }
    if (t.hasAttribute('data-set-save') && draft) { saveSettings(); }
  });

  // ข้อมูลเว็บโหลดใหม่ → อัปเดตตั้งค่า (ถ้ายังไม่ได้แก้ค้างไว้)
  document.addEventListener('newgen:synced', () => {
    renderFilterOptions();
    if (sub === 'settings' && !dirty && shellReady) { draft = makeDraft(); renderSettings(); }
  });

  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------------- เปิดใช้จาก admin.js ---------------- */
  window.loadAdminPayments = function (force) {
    if (!shell()) return;
    if (!rows || force) loadRows(); else { renderFilterOptions(); renderList(); }
    if (sub === 'settings' && (!dirty || !draft)) { draft = makeDraft(); renderSettings(); }
  };
  window.loadPaymentBadge = loadPaymentBadge;
  window.exportPaymentsCsv = exportCsv;
  // ให้ส่วน "พื้นที่ & ล้างสลิป" (admin-slip-storage.js) ใช้ข้อมูลรายการ/เปิดแท็บย่อยได้
  window.NewGenPayments = {
    rows: () => rows,
    reload: () => loadRows(),
    openStorage: () => { if (shell()) { if (!rows) loadRows(); switchSub('storage'); } }
  };
})();
