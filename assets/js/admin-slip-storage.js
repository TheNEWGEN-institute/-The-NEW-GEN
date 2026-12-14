/* ===================================================================
   หลังบ้าน เมนู "แจ้งชำระเงิน" → แท็บย่อย "พื้นที่ & ล้างสลิป"
   1) แถบพื้นที่เก็บไฟล์ของทั้งเว็บ (เทียบ 1 GB ของแพ็กเกจฟรี)
   2) ล้างรูปสลิปเก่า: เลือกระยะ → ดูรายการก่อนลบ → ดาวน์โหลด .zip เก็บไว้ → พิมพ์ "ลบ" แล้วลบ
      ลบเฉพาะรูป ข้อมูลรายการยังอยู่ครบ (รายการที่รอตรวจไม่ถูกแตะ)
   3) เตือนที่หน้า "ภาพรวม" เมื่อพื้นที่เกิน 70% หรือมีสลิปเก่าเกิน 12 เดือน
   ต้องรัน supabase/17-slip-storage.sql ก่อน
   =================================================================== */
(function () {
  'use strict';

  const esc = s => String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const db = () => window.NewGenDB;
  const toast = (m, t) => (typeof window.showToast === 'function' ? window.showToast(m, t) : alert(m));
  const rpc = (n, a) => window.supabaseRpc(n, a || {});

  const LIMIT = 1024 * 1024 * 1024;       // แพ็กเกจฟรีของ Supabase: พื้นที่เก็บไฟล์ 1 GB
  const MONTHS = [3, 6, 12, 24];
  const ALERT_MONTHS = 12;                 // หน้าภาพรวมเตือนเมื่อมีสลิปเก่ากว่านี้
  const SLIP_PREFIX = 'private:payment-slips/';
  const BUCKETS = {
    'payment-slips': ['สลิปแจ้งชำระ', '#e11d48'],
    uploads: ['รูปบนหน้าเว็บ', '#2a54d6'],
    'student-uploads': ['รูปที่นักเรียนแนบตอนสมัคร', '#f59e0b']
  };
  const STATUS_TH = { confirmed: 'ยืนยันแล้ว', rejected: 'ไม่ผ่าน', pending: 'รอตรวจ' };

  const st = { box: null, usage: null, files: null, err: '', loading: false, months: 12, withOrphans: true, busy: '', progress: '', zippedKey: '' };

  /* ---------------- ตัวช่วย ---------------- */
  const size = b => {
    b = Number(b) || 0;
    if (!b) return '0\u00a0KB';
    if (b < 1024 * 1024) return Math.max(1, Math.round(b / 1024)) + '\u00a0KB';
    if (b < LIMIT) return (b / 1048576).toFixed(b < 10 * 1048576 ? 1 : 0) + '\u00a0MB';
    return (b / LIMIT).toFixed(2) + '\u00a0GB';
  };
  const n = x => Number(x || 0).toLocaleString('th-TH');
  const sum = list => list.reduce((a, f) => a + (Number(f.bytes) || 0), 0);
  const bkkMonth = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' }).slice(0, 7);
  const thMonth = ym => new Date(ym + '-15T12:00:00+07:00').toLocaleDateString('th-TH', { month: 'long', year: 'numeric' });
  const thDay = t => new Date(t).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' });
  const missingSql = e => /PGRST202|Could not find the function|admin_storage_usage|admin_slip_files|404/i.test(String((e && e.message) || e || ''));
  const cutoff = m => { const d = new Date(); d.setMonth(d.getMonth() - m); return d; };
  const tone = pct => (pct >= 90 ? 'red' : pct >= 70 ? 'amber' : 'green');
  const payRows = () => (window.NewGenPayments && window.NewGenPayments.rows()) || [];

  /* ---------------- โหลด ---------------- */
  let usageCache = null, usageAt = 0;
  async function usageCached(force) {
    if (!force && usageCache && Date.now() - usageAt < 300000) return usageCache;
    usageCache = await rpc('admin_storage_usage', { p_months: ALERT_MONTHS });
    usageAt = Date.now();
    return usageCache;
  }

  async function load() {
    if (st.loading) return;
    st.loading = true; st.err = ''; render();
    try {
      const [u, f] = await Promise.all([usageCached(true), rpc('admin_slip_files')]);
      st.usage = u; st.files = Array.isArray(f) ? f : [];
    } catch (e) {
      st.err = missingSql(e) ? 'setup' : String(e.message || e || 'error');
    }
    st.loading = false; render();
  }

  // สลิปที่ลบได้ = ทุกรายการที่ใช้รูปนี้ตรวจเสร็จแล้ว และแจ้งก่อนวันตัด / รูปที่ไม่มีรายการผูกและเกิน 24 ชม.
  function plan() {
    const cut = cutoff(st.months).getTime();
    const dayAgo = Date.now() - 864e5;
    const old = [], orphans = [];
    (st.files || []).forEach(f => {
      const refs = Array.isArray(f.refs) ? f.refs : [];
      if (!refs.length) { if (new Date(f.created_at).getTime() < dayAgo) orphans.push(f); return; }
      if (refs.some(r => r.status === 'pending')) return;
      const last = Math.max(...refs.map(r => new Date(r.created_at).getTime()));
      if (last < cut) old.push(Object.assign({}, f, { last }));
    });
    const names = old.map(f => f.name).concat(st.withOrphans ? orphans.map(f => f.name) : []);
    return { cut, old, orphans, names, key: names.slice().sort().join('|') };
  }

  /* ---------------- วาด ---------------- */
  function usageHtml() {
    const u = st.usage || {};
    const total = Number(u.total) || 0;
    const pct = Math.min(100, Math.round((total / LIMIT) * 1000) / 10);
    const t = tone(pct);
    const msg = t === 'red' ? 'พื้นที่ใกล้เต็มแล้ว ควรล้างสลิปเก่าโดยเร็ว'
      : t === 'amber' ? 'ใช้ไปเกิน 70% แล้ว ควรล้างสลิปเก่า'
        : 'พื้นที่ยังเหลือเยอะ ใช้งานได้ตามปกติ';
    const bk = (u.buckets || []).map(b => {
      const [label, color] = BUCKETS[b.bucket] || [b.bucket, '#64748b'];
      return `<li><span class="ss-dot" style="background:${color}"></span><span class="ss-bk-name"><b>${esc(label)}</b><small>${n(b.files)} ไฟล์</small></span><em>${size(b.bytes)}</em></li>`;
    }).join('');
    const seg = (u.buckets || []).map(b => {
      const w = total ? (Number(b.bytes) / LIMIT) * 100 : 0;
      return w > 0 ? `<i style="width:${Math.max(w, 0.6).toFixed(2)}%;background:${(BUCKETS[b.bucket] || [0, '#64748b'])[1]}" title="${esc((BUCKETS[b.bucket] || [b.bucket])[0])} ${size(b.bytes)}"></i>` : '';
    }).join('');
    return `
      <div class="admin-table-card ss-card">
        <div class="ss-h"><h3><i class="fa-solid fa-hard-drive"></i> พื้นที่เก็บไฟล์ของเว็บ</h3>
          <button type="button" class="ss-refresh" data-ss-refresh ${st.loading || st.busy ? 'disabled' : ''}><i class="fa-solid fa-rotate${st.loading ? ' fa-spin' : ''}"></i> อัปเดต</button></div>
        <div class="ss-meter ss-${t}">
          <div class="ss-meter-top"><span><b>${size(total)}</b> จาก 1&nbsp;GB</span><em>${pct}%</em></div>
          <div class="ss-bar" role="img" aria-label="ใช้พื้นที่ ${pct}%">${seg}</div>
          <p class="ss-msg"><i class="fa-solid ${t === 'green' ? 'fa-circle-check' : 'fa-triangle-exclamation'}"></i> ${msg}</p>
        </div>
        ${bk ? `<ul class="ss-buckets">${bk}</ul>` : ''}
        <p class="ss-foot">นับรวมทุกไฟล์ของเว็บ · แพ็กเกจฟรีของ Supabase ให้พื้นที่เก็บไฟล์ <span class="ss-nw">1 GB</span></p>
      </div>`;
  }

  function cleanHtml() {
    const p = plan();
    const groups = new Map();
    p.old.forEach(f => {
      const k = bkkMonth(f.last);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(f);
    });
    const byId = new Map(payRows().map(r => [r.id, r]));
    const item = f => {
      const ref = f.refs[f.refs.length - 1];
      const r = byId.get(ref.id); const x = (r && r.data) || {};
      return `<li><span class="ss-ref">${esc(ref.id)}${f.refs.length > 1 ? ` <small>+${f.refs.length - 1}</small>` : ''}</span><span class="ss-who">${esc(x.studentName || '')}${x.nickname ? ` <small>(${esc(x.nickname)})</small>` : ''}</span><span class="ss-st ss-st-${esc(ref.status)}">${esc(STATUS_TH[ref.status] || ref.status)}</span><em>${size(f.bytes)}</em></li>`;
    };
    const months = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, list]) => {
      const c = s => list.filter(f => f.refs[f.refs.length - 1].status === s).length;
      return `<details class="ss-month"><summary><span class="ss-m-name">${esc(thMonth(k))}</span><span class="ss-m-cnt">${n(list.length)} ใบ <small>ยืนยันแล้ว ${c('confirmed')} · ไม่ผ่าน ${c('rejected')}</small></span><em>${size(sum(list))}</em><i class="fa-solid fa-chevron-down"></i></summary>
        <ul class="ss-items">${list.map(item).join('')}</ul></details>`;
    }).join('');
    const total = p.old.length + (st.withOrphans ? p.orphans.length : 0);
    const bytes = sum(p.old) + (st.withOrphans ? sum(p.orphans) : 0);
    const zipped = total && st.zippedKey === p.key;
    const busy = !!st.busy;
    return `
      <div class="admin-table-card ss-card ss-clean">
        <div class="ss-h"><h3><i class="fa-solid fa-broom"></i> ล้างสลิปเก่า</h3></div>
        <p class="ss-lead">ลบเฉพาะ <b>รูปสลิป</b> ของรายการที่ตรวจเสร็จแล้ว (ยืนยันแล้ว / ไม่ผ่าน) ข้อมูลรายการ เช่น ชื่อ ยอดเงิน วันที่ และสถานะ <b class="ss-nw">ยังอยู่ครบ</b> ส่วนรายการที่ยังรอตรวจจะไม่ถูกลบ</p>
        <div class="ss-step"><span class="ss-n">1</span><div class="ss-step-b">
          <b class="ss-step-t">เลือกระยะเวลา</b>
          <div class="ss-seg" role="group" aria-label="ลบรูปสลิปที่เก่ากว่า">${MONTHS.map(m => `<button type="button" data-ss-months="${m}" class="${st.months === m ? 'on' : ''}" aria-pressed="${st.months === m}" ${busy ? 'disabled' : ''}>${m} เดือน</button>`).join('')}</div>
          <small class="ss-cut">ลบรูปสลิปของรายการที่แจ้งก่อน <b>${esc(thDay(p.cut))}</b></small>
        </div></div>
        <div class="ss-step"><span class="ss-n">2</span><div class="ss-step-b">
          <b class="ss-step-t">ตรวจรายการก่อนลบ</b>
          ${p.old.length ? `<div class="ss-total"><b>${n(p.old.length)}</b> ใบ <span>· ${size(sum(p.old))}</span></div><div class="ss-months">${months}</div>`
            : `<p class="ss-none"><i class="fa-solid fa-circle-check"></i> ไม่มีสลิปที่ตรวจแล้วเก่ากว่า ${st.months} เดือน</p>`}
          ${p.orphans.length ? `<label class="ss-orphan"><input type="checkbox" data-ss-orphans ${st.withOrphans ? 'checked' : ''} ${busy ? 'disabled' : ''}><span><b>รวมรูปที่ไม่มีรายการผูกอยู่ <span class="ss-nw">${n(p.orphans.length)} ใบ · ${size(sum(p.orphans))}</span></b><small>อัปโหลดมานานกว่า 24 ชม. แต่ไม่ได้กดส่งฟอร์ม จึงไม่มีรายการแจ้งชำระที่ใช้รูปนี้</small></span></label>` : ''}
        </div></div>
        ${total ? `
        <div class="ss-step"><span class="ss-n">3</span><div class="ss-step-b">
          <b class="ss-step-t">ดาวน์โหลดเก็บไว้ก่อน <span class="ss-opt">(แนะนำ)</span></b>
          <button type="button" class="btn-secondary ss-zip ${zipped ? 'is-done' : ''}" data-ss-zip ${busy ? 'disabled' : ''}><i class="fa-solid ${zipped ? 'fa-circle-check' : 'fa-file-zipper'}"></i> ${zipped ? 'ดาวน์โหลดแล้ว · โหลดอีกครั้ง' : `ดาวน์โหลด .zip (${size(bytes)})`}</button>
          <small class="ss-hint">ได้ไฟล์ zip แยกโฟลเดอร์ตามเดือน พร้อมไฟล์รายการ <span class="ss-nw">(เปิดด้วย Excel ได้)</span></small>
        </div></div>
        <div class="ss-step ss-step-danger"><span class="ss-n">4</span><div class="ss-step-b">
          <b class="ss-step-t">ลบรูปสลิป ${n(total)} ใบ · คืนพื้นที่ ${size(bytes)}</b>
          ${zipped ? '' : '<p class="ss-warn"><i class="fa-solid fa-triangle-exclamation"></i> ยังไม่ได้ดาวน์โหลดเก็บไว้ ลบแล้วกู้คืนรูปไม่ได้</p>'}
          <div class="ss-confirm"><label><span>พิมพ์คำว่า <b>ลบ</b> เพื่อยืนยัน</span><input type="text" id="ssConfirm" autocomplete="off" placeholder="พิมพ์ตรงนี้" ${busy ? 'disabled' : ''}></label>
          <button type="button" class="ss-del" data-ss-del disabled><i class="fa-solid fa-trash-can"></i> ลบรูปสลิป</button></div>
        </div></div>` : ''}
        <div class="ss-progress" ${st.progress ? '' : 'hidden'}><i class="fa-solid fa-spinner fa-spin"></i> <span>${esc(st.progress)}</span></div>
      </div>`;
  }

  function render() {
    const box = st.box;
    if (!box) return;
    if (st.err === 'setup') {
      box.innerHTML = `<div class="pa-notice"><i class="fa-solid fa-circle-info"></i><div><b>ยังเปิดใช้ส่วนนี้ไม่ได้</b><br>
        รันไฟล์ <code>supabase/17-slip-storage.sql</code> ใน Supabase → SQL Editor ก่อน แล้วกด <b>อัปเดต</b>
        <div style="margin-top:10px"><button type="button" class="btn-secondary" data-ss-refresh><i class="fa-solid fa-rotate"></i> อัปเดต</button></div></div></div>`;
      return;
    }
    if (st.err) {
      box.innerHTML = `<div class="pa-notice pa-notice-err"><i class="fa-solid fa-triangle-exclamation"></i><div>โหลดข้อมูลพื้นที่ไม่สำเร็จ ลองกดอัปเดต หรือออกจากระบบแล้วเข้าใหม่<br><small>${esc(st.err).slice(0, 200)}</small>
        <div style="margin-top:10px"><button type="button" class="btn-secondary" data-ss-refresh><i class="fa-solid fa-rotate"></i> อัปเดต</button></div></div></div>`;
      return;
    }
    if (!st.usage || !st.files) { box.innerHTML = '<div class="pa-empty"><i class="fa-solid fa-spinner fa-spin"></i> กำลังคำนวณพื้นที่...</div>'; return; }
    box.innerHTML = `<div class="ss-wrap">${usageHtml()}${cleanHtml()}</div>`;
  }

  /* ---------------- ZIP (เก็บไฟล์ตรง ๆ ไม่บีบอัด — รูป JPG บีบไม่ลงอยู่แล้ว) ---------------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
  const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function makeZip(entries) {
    const enc = new TextEncoder(); const parts = []; const central = []; let off = 0;
    entries.forEach(e => {
      const nm = enc.encode(e.name); const crc = crc32(e.data); const d = e.date || new Date();
      const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
      const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
      const h = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, time, 2], [12, date, 2], [14, crc, 4], [18, e.data.length, 4], [22, e.data.length, 4], [26, nm.length, 2], [28, 0, 2]]
        .forEach(([o, v, s]) => (s === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true)));
      parts.push(new Uint8Array(h.buffer), nm, e.data);
      const c = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, time, 2], [14, date, 2], [16, crc, 4], [20, e.data.length, 4], [24, e.data.length, 4], [28, nm.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]]
        .forEach(([o, v, s]) => (s === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true)));
      central.push(new Uint8Array(c.buffer), nm);
      off += 30 + nm.length + e.data.length;
    });
    const cSize = central.reduce((a, x) => a + x.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, cSize, true); end.setUint32(16, off, true);
    return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), { type: 'application/zip' });
  }
  const clean = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const csvCell = v => { let s = String(v === undefined || v === null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };

  async function fetchSlip(name) {
    const url = await db().getStudentImageUrl(SLIP_PREFIX + name);
    if (!url || !url.startsWith(window.SUPABASE_CONFIG.url + '/')) throw new Error('NO_URL');
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return new Uint8Array(await res.arrayBuffer());
  }

  async function downloadZip() {
    const p = plan();
    const list = p.old.concat(st.withOrphans ? p.orphans : []);
    if (!list.length || st.busy) return;
    if (list.length > 60000) { toast('รูปเยอะเกินจะรวมเป็นไฟล์เดียว ลองเลือกระยะเวลาให้นานขึ้น', 'warning'); return; }
    st.busy = 'zip'; render();
    const byId = new Map(payRows().map(r => [r.id, r]));
    const entries = []; const index = []; let failed = 0; let done = 0; let i = 0;
    const setP = () => { st.progress = `กำลังเตรียมไฟล์ ${n(done)}/${n(list.length)}...`; const el = st.box.querySelector('.ss-progress'); if (el) { el.hidden = false; el.querySelector('span').textContent = st.progress; } };
    setP();
    const worker = async () => {
      while (i < list.length) {
        const f = list[i++];
        const ext = (f.name.match(/\.(\w+)$/) || [, 'jpg'])[1];
        const refs = Array.isArray(f.refs) ? f.refs : [];
        let path;
        if (refs.length) {
          const ref = refs[refs.length - 1]; const r = byId.get(ref.id); const x = (r && r.data) || {};
          const who = clean(x.nickname || x.studentName);
          path = `${bkkMonth(ref.created_at)}/${ref.id}${who ? '_' + who : ''}.${ext}`;
          index.push([path, refs.map(z => z.id).join(' '), x.studentName, x.nickname, x.course, x.installment, x.amount, x.paidDate, x.paidTime, STATUS_TH[ref.status] || ref.status, new Date(ref.created_at).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })]);
        } else {
          path = `ไม่มีรายการผูก/${f.name}`;
          index.push([path, '', '', '', '', '', '', '', '', 'ไม่มีรายการผูก', new Date(f.created_at).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })]);
        }
        try { entries.push({ name: path, data: await fetchSlip(f.name), date: new Date(f.created_at) }); }
        catch (e) { failed++; index[index.length - 1][9] += ' (ดาวน์โหลดรูปไม่ได้)'; }
        done++; setP();
      }
    };
    try {
      await Promise.all([worker(), worker(), worker(), worker()]);
      const head = ['ไฟล์ใน zip', 'เลขอ้างอิง', 'ชื่อ-นามสกุล', 'ชื่อเล่น', 'คอร์ส', 'งวด', 'ยอดเงิน', 'วันที่โอน', 'เวลาโอน', 'สถานะ', 'แจ้งเมื่อ'];
      const csv = '﻿' + [head].concat(index.sort((a, b) => a[0].localeCompare(b[0]))).map(r => r.map(csvCell).join(',')).join('\r\n');
      entries.sort((a, b) => a.name.localeCompare(b.name));
      entries.unshift({ name: 'รายการสลิป.csv', data: new TextEncoder().encode(csv) });
      const blob = makeZip(entries);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `สลิป-TheNEWGEN-ก่อน-${new Date(p.cut).toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' })}.zip`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      if (failed) toast(`⚠️ ดาวน์โหลดได้ ${n(list.length - failed)}/${n(list.length)} รูป — ลองกดดาวน์โหลดอีกครั้งก่อนลบ`, 'warning');
      else { st.zippedKey = p.key; toast(`✅ ดาวน์โหลด ${n(list.length)} รูปแล้ว เก็บไฟล์ zip ไว้ในคอมได้เลย`, 'success'); }
    } catch (e) {
      toast('⚠️ ดาวน์โหลดไม่สำเร็จ: ' + String(e.message || e).slice(0, 100), 'error');
    }
    st.busy = ''; st.progress = ''; render();
  }

  async function doDelete() {
    if (st.busy) return;
    const inp = document.getElementById('ssConfirm');
    if (!inp || inp.value.trim() !== 'ลบ') return;
    const seen = plan();
    st.busy = 'del'; st.progress = 'กำลังตรวจข้อมูลล่าสุด...'; render();
    try {
      // โหลดใหม่ก่อนลบ — ถ้ารายการเปลี่ยน (เช่น มีคนกดกลับเป็นรอตรวจ) ให้ตรวจอีกครั้ง
      const f = await rpc('admin_slip_files');
      st.files = Array.isArray(f) ? f : [];
      const p = plan();
      if (p.key !== seen.key) { st.busy = ''; st.progress = ''; render(); toast('ข้อมูลเปลี่ยนไประหว่างนี้ กรุณาตรวจรายการอีกครั้งแล้วค่อยลบ', 'warning'); return; }
      st.progress = `กำลังลบ ${n(p.names.length)} รูป...`; render();
      const out = await db().deleteStorageFiles('payment-slips', p.names);
      let marked = 0;
      const oldNames = p.old.map(x => x.name);
      for (let i = 0; i < oldNames.length; i += 1000) marked += Number(await rpc('admin_mark_slips_removed', { p_names: oldNames.slice(i, i + 1000) })) || 0;
      const bytes = sum(p.old) + (st.withOrphans ? sum(p.orphans) : 0);
      if (out.errors.length) {
        console.warn('[slip-storage] delete', out.errors);
        toast(`⚠️ ลบได้ ${n(out.deleted)}/${n(p.names.length)} รูป ลองกดลบอีกครั้ง`, 'warning');
      } else {
        toast(`🗑️ ลบรูปสลิปแล้ว ${n(out.deleted)} รูป · คืนพื้นที่ประมาณ ${size(bytes)} (บันทึกในรายการ ${n(marked)} รายการ)`, 'success');
      }
    } catch (e) {
      toast('⚠️ ลบไม่สำเร็จ: ' + String(e.message || e).slice(0, 120), 'error');
    }
    st.busy = ''; st.progress = ''; st.zippedKey = '';
    await load();
    if (window.NewGenPayments) window.NewGenPayments.reload();
  }

  /* ---------------- เหตุการณ์ ---------------- */
  document.addEventListener('click', e => {
    const t = e.target.closest ? e.target.closest('[data-ss-refresh], [data-ss-months], [data-ss-zip], [data-ss-del], [data-ss-go]') : null;
    if (!t) return;
    if (t.hasAttribute('data-ss-go')) { goStorage(); return; }
    if (!st.box || !st.box.contains(t)) return;
    if (t.hasAttribute('data-ss-refresh')) { load(); return; }
    if (t.dataset.ssMonths) { st.months = Number(t.dataset.ssMonths); render(); return; }
    if (t.hasAttribute('data-ss-zip')) { downloadZip(); return; }
    if (t.hasAttribute('data-ss-del')) doDelete();
  });
  document.addEventListener('change', e => {
    if (e.target.matches && e.target.matches('[data-ss-orphans]') && st.box && st.box.contains(e.target)) { st.withOrphans = e.target.checked; render(); }
  });
  document.addEventListener('input', e => {
    if (e.target.id !== 'ssConfirm') return;
    const b = st.box && st.box.querySelector('[data-ss-del]');
    if (b) b.disabled = e.target.value.trim() !== 'ลบ' || !!st.busy;
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.id === 'ssConfirm') { e.preventDefault(); doDelete(); }
  });

  function goStorage() {
    if (typeof window.switchAdminTab === 'function') window.switchAdminTab('payments');
    if (window.NewGenPayments) window.NewGenPayments.openStorage();
    scrollTo(0, 0);
  }

  /* ---------------- ใช้จากไฟล์อื่น ---------------- */
  window.NewGenSlipStorage = {
    open(box) {
      st.box = box;
      if (!st.usage || !st.files || Date.now() - usageAt > 300000) load(); else render();
    },
    // หน้า "ภาพรวม": แสดงแถบเตือนเฉพาะเมื่อมีเรื่องต้องทำ
    async alert(el) {
      if (!el || typeof window.supabaseRpc !== 'function') return;
      try {
        const u = await usageCached();
        if (!el.isConnected) return;
        const pct = Math.round(((Number(u.total) || 0) / LIMIT) * 100);
        const s = u.slips || {};
        let cls = '', html = '';
        if (pct >= 70) {
          cls = pct >= 90 ? 'red' : 'amber';
          html = `<b>พื้นที่เก็บไฟล์ใช้ไป&nbsp;${pct}%</b> (${size(u.total)} จาก 1&nbsp;GB)${s.oldFiles ? ` · มีสลิปเก่าเกิน ${ALERT_MONTHS}&nbsp;เดือน ${n(s.oldFiles)}&nbsp;ใบ ล้างได้ ${size(s.oldBytes)}` : ''}`;
        } else if (Number(s.oldFiles) > 0) {
          cls = 'blue';
          html = `<b>มีสลิปเก่าเกิน ${ALERT_MONTHS}&nbsp;เดือน ${n(s.oldFiles)}&nbsp;ใบ</b> (${size(s.oldBytes)}) ดาวน์โหลดเก็บแล้วล้างเพื่อคืนพื้นที่ได้`;
        }
        el.className = 'adm-storage-alert' + (cls ? ' is-' + cls : '');
        el.innerHTML = html ? `<i class="fa-solid ${cls === 'blue' ? 'fa-box-archive' : 'fa-triangle-exclamation'}"></i><span>${html}</span><button type="button" data-ss-go>จัดการพื้นที่ <i class="fa-solid fa-arrow-right"></i></button>` : '';
      } catch (e) { el.innerHTML = ''; el.className = 'adm-storage-alert'; }
    },
    _st: st
  };
})();
