/* ===================================================================
   หน้า "แจ้งชำระค่าเรียน" (payment.html) — แบบทีละขั้นตอน
   1) โอนเงิน (บัญชี + QR)  2) ข้อมูลนักเรียน + การชำระ + สลิป → ส่ง
   ข้อความ/บัญชี/QR/รายการคอร์ส/งวด/ช่องบังคับ แก้ได้ในหลังบ้าน เมนู "แจ้งชำระเงิน" (app_data key 'payment')
   บันทึก: สลิป → bucket ส่วนตัว payment-slips, ข้อมูล → submit_payment() (supabase/16-payments.sql)
   =================================================================== */
(function () {
  'use strict';

  const esc = s => String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const db = () => window.NewGenDB;
  const OTHER = '__other__';
  const LINE_URL = 'https://lin.ee/RXrzi1G';

  /* ---------- ค่าที่ใช้ (ค่าตั้งต้น + ที่แอดมินบันทึก) — courses-data.js: PAYMENT_DEFAULTS / getPaymentConfig ---------- */
  const cfg = () => db().getPaymentConfig();

  /* ---------- รายการคอร์ส: แยก "คอร์สเรียนปกติ" กับ "แพ็คคอร์ส" และจัดกลุ่มตามระดับชั้น ---------- */
  const BUNDLE_PREFIX = 'แพ็คคอร์ส: '; // ใส่หน้าชื่อแพ็คตอนส่ง → หลังบ้านแยกประเภทได้
  const shortCat = s => String(s || '').replace(/^ระดับชั้น\s*/, '').trim();
  function grouped(items, catIdOf, nameOf) {
    const cats = (db() && db().getCategories()) || [];
    const order = id => { const i = cats.findIndex(c => c.id === id); return i < 0 ? 999 : i; };
    const map = new Map();
    items.forEach(x => {
      const id = catIdOf(x) || '';
      if (!map.has(id)) map.set(id, []);
      if (!map.get(id).includes(nameOf(x))) map.get(id).push(nameOf(x));
    });
    return [...map.entries()].sort((a, b) => order(a[0]) - order(b[0]))
      .map(([id, list]) => ({ label: shortCat((cats.find(c => c.id === id) || {}).name) || 'อื่น ๆ', items: list }));
  }
  function groupsFor(type, c) {
    if (type === 'bundle') {
      if (!c.showBundles) return [];
      if (c.bundles.length) return [{ label: '', items: c.bundles }];
      if (!db()) return [];
      const list = db().getBundles().filter(b => b && b.active !== false && String(b.name || '').trim())
        .slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
      return grouped(list, b => (Array.isArray(b.categoryIds) ? b.categoryIds[0] : ''), b => String(b.name).trim());
    }
    if (c.courses.length) return [{ label: '', items: c.courses }];
    if (!db()) return [];
    return grouped(db().getCourses().filter(x => !x.isHidden && x.title), x => x.category, x => x.title);
  }
  const flat = groups => groups.reduce((a, g) => a.concat(g.items), []);
  const types = c => (flat(groupsFor('bundle', c)).length ? ['course', 'bundle'] : ['course']);
  const courseType = c => (types(c).length === 1 ? 'course' : state.values.courseType || '');
  // ชั้นที่กรอกในขั้นที่ 2 ตรงกับหมวดไหน → ขึ้นหมวดนั้นก่อน
  const gradeMatch = (label, grade) => !!grade && String(label).replace(/\(.*\)/, '').split(/\s*-\s*|\s+/).includes(grade);
  const courseValue = () => { const v = state.values; return v.course ? (v.courseType === 'bundle' ? BUNDLE_PREFIX : '') + v.course : ''; };

  const state = { step: 1, slip: null, slipName: '', values: {}, sending: false, done: null };

  /* ---------- ชิ้นส่วน ---------- */
  const val = k => esc(state.values[k] || '');

  function bankCard(c) {
    const b = c.bank;
    return `
      <div class="pm-bank pm-bank-v2">
        <div class="pm-bank-qr">
          <div class="pm-qr-box"><span class="pm-pp">Prompt<b>Pay</b></span><img src="${esc(b.qrImage)}" alt="QR Code พร้อมเพย์ สำหรับชำระค่าเรียน"></div>
          <p class="pm-qr-note"><i class="fa-solid fa-qrcode"></i> ${esc(b.qrNote).replace(/\(([^()]{1,24})\)/g, '<span class="pm-nw">($1)</span>')}</p>
          <a class="pm-qr-save" href="${esc(b.qrImage)}" download="TheNEWGEN-QR.png" target="_blank" rel="noopener"><i class="fa-solid fa-download"></i> บันทึกรูป QR</a>
        </div>
        <div class="pm-bank-info">
          <div class="pm-bank-name"><span class="pm-kb"><i class="fa-solid fa-building-columns"></i></span>${esc(b.bankName)}</div>
          <div class="pm-acc-label">ชื่อบัญชี</div>
          <div class="pm-acc-name">${esc(b.accountName)}</div>
          <div class="pm-acc-label">เลขที่บัญชี</div>
          <div class="pm-acc-row"><span class="pm-acc-no">${esc(b.accountNo)}</span>
            <button type="button" class="pm-copy" data-copy="${esc(String(b.accountNo).replace(/\D/g, ''))}"><i class="fa-regular fa-copy"></i> คัดลอก</button></div>
          <ul class="pm-tips">
            <li><i class="fa-solid fa-circle-check"></i> โอนแล้วเก็บสลิปไว้ แนบในขั้นตอนที่ 2</li>
            <li><i class="fa-solid fa-circle-check"></i> ตรวจสอบชื่อบัญชีก่อนกดยืนยันโอน</li>
          </ul>
        </div>
      </div>`;
  }

  function field(c, k, label, input, hint) {
    const star = c.required[k] !== false ? '<b class="pm-req">*</b>' : '<span class="pm-opt">(ไม่บังคับ)</span>';
    const tag = k === 'course' ? 'div' : 'label'; // ช่องคอร์สมีปุ่มเลือกประเภท → ห้ามเป็น <label> (กดหัวข้อแล้วจะไปกดปุ่มแรกแทน)
    return `<${tag} class="pm-field" data-f="${k}"><span class="pm-label">${label} ${star}</span>${input}${hint ? `<small class="pm-hint">${hint}</small>` : ''}<em class="pm-err"></em></${tag}>`;
  }
  const text = (k, ph, type = 'text', extra = '') => `<input class="pm-in" name="${k}" type="${type}" placeholder="${esc(ph)}" value="${val(k)}" ${extra}>`;
  function select(k, opts, ph) {
    const v = state.values[k] || '';
    const known = opts.includes(v);
    return `<select class="pm-in" name="${k}"><option value="">${esc(ph)}</option>${opts.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}
      <option value="${OTHER}" ${v && !known ? 'selected' : ''}>อื่น ๆ (พิมพ์เอง)</option></select>
      <input class="pm-in pm-other" name="${k}Other" placeholder="พิมพ์${esc(ph.replace(/^เลือก/, ''))}" value="${v && !known && v !== OTHER ? esc(v) : ''}" ${v && !known ? '' : 'hidden'}>`;
  }

  const secStudent = c => `
    <div class="pm-grid">
      ${field(c, 'studentName', 'ชื่อ-นามสกุลนักเรียน', text('studentName', 'เช่น ด.ช.ใจดี เรียนเก่ง', 'text', 'autocomplete="name" maxlength="120"'))}
      ${field(c, 'nickname', 'ชื่อเล่น', text('nickname', 'เช่น น้องเก่ง', 'text', 'maxlength="60"'))}
      ${field(c, 'grade', 'ชั้น', select('grade', c.grades, 'เลือกชั้น'))}
      ${field(c, 'school', 'โรงเรียน', text('school', 'เช่น โรงเรียนหาดใหญ่วิทยาลัย', 'text', 'maxlength="120"'))}
      ${field(c, 'phone', 'เบอร์โทรผู้ปกครอง', text('phone', '08x-xxx-xxxx', 'tel', 'inputmode="tel" autocomplete="tel" maxlength="20"'), 'ไว้ติดต่อกลับกรณีสลิปมีปัญหา')}
    </div>`;

  // เลือกประเภทก่อน (คอร์สปกติ / แพ็คคอร์ส) แล้วค่อยเลือกชื่อ — รายการไม่ยาวเกิน และจัดกลุ่มตามชั้น
  function coursePicker(c) {
    const ts = types(c);
    const t = courseType(c);
    const seg = ts.length < 2 ? '' : `<div class="pm-seg" role="group" aria-label="ประเภทคอร์ส">
        <button type="button" class="pm-seg-btn ${t === 'course' ? 'on' : ''}" data-ctype="course" aria-pressed="${t === 'course'}"><i class="fa-solid fa-book-open"></i><span><b>คอร์สเรียนปกติ</b><small>${flat(groupsFor('course', c)).length} คอร์ส</small></span></button>
        <button type="button" class="pm-seg-btn ${t === 'bundle' ? 'on' : ''}" data-ctype="bundle" aria-pressed="${t === 'bundle'}"><i class="fa-solid fa-boxes-stacked"></i><span><b>แพ็คคอร์ส</b><small>รวมหลายวิชา · ${flat(groupsFor('bundle', c)).length} แพ็ค</small></span></button>
      </div>`;
    if (!t) return seg + '<p class="pm-seg-hint"><i class="fa-solid fa-hand-point-up"></i> เลือกประเภทด้านบนก่อน แล้วเลือกคอร์สที่ชำระ</p>';
    const grade = state.values.grade;
    const groups = groupsFor(t, c).slice().sort((a, b) => gradeMatch(b.label, grade) - gradeMatch(a.label, grade));
    const items = flat(groups);
    const v = state.values.course || '';
    const known = items.includes(v);
    const opt = o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`;
    const body = groups.length > 1 || (groups[0] && groups[0].label)
      ? groups.map(g => `<optgroup label="${esc(g.label + (gradeMatch(g.label, grade) ? ' · ตรงกับชั้นที่เลือก' : ''))}">${g.items.map(opt).join('')}</optgroup>`).join('')
      : items.map(opt).join('');
    const ph = t === 'bundle' ? 'เลือกแพ็คคอร์ส' : 'เลือกคอร์ส';
    return `${seg}<select class="pm-in" name="course"><option value="">${ph}</option>${body}
      <option value="${OTHER}" ${v && !known ? 'selected' : ''}>อื่น ๆ (พิมพ์เอง)</option></select>
      <input class="pm-in pm-other" name="courseOther" placeholder="พิมพ์ชื่อ${t === 'bundle' ? 'แพ็คคอร์ส' : 'คอร์ส'}" value="${v && !known && v !== OTHER ? esc(v) : ''}" ${v && !known ? '' : 'hidden'}>`;
  }

  const secPay = c => `
    <div class="pm-grid">
      <div class="pm-span">${field(c, 'course', 'คอร์สที่ชำระ', coursePicker(c))}</div>
      ${field(c, 'installment', 'งวดที่ชำระ', select('installment', c.installments, 'เลือกงวด'))}
      ${field(c, 'amount', 'ยอดเงินที่โอน (บาท)', text('amount', 'เช่น 3,500', 'text', 'inputmode="decimal" maxlength="20"'))}
      ${field(c, 'paidDate', 'วันที่โอน', text('paidDate', '', 'date'))}
      ${field(c, 'paidTime', 'เวลาที่โอน (ตามสลิป)', text('paidTime', '', 'time'))}
    </div>`;

  const secSlip = c => `
    ${field(c, 'slip', 'แนบสลิปการโอน', `
      <div class="pm-drop ${state.slip ? 'has' : ''}">
        <input type="file" name="slip" accept="image/*" class="pm-file">
        ${state.slip
          ? `<img src="${state.slip}" alt="สลิปที่แนบ"><span class="pm-drop-name"><i class="fa-solid fa-circle-check"></i> ${esc(state.slipName)}</span><button type="button" class="pm-drop-x" data-clear-slip>เปลี่ยนรูป</button>`
          : `<span class="pm-drop-ic"><i class="fa-solid fa-cloud-arrow-up"></i></span><b>แตะเพื่อเลือกรูปสลิป</b><small>รองรับไฟล์รูป (JPG, PNG) ระบบย่อขนาดให้อัตโนมัติ</small>`}
      </div>`)}
    ${field(c, 'note', 'หมายเหตุ', `<textarea class="pm-in" name="note" rows="3" maxlength="600" placeholder="เช่น ชำระงวดที่ 2 คอร์ส ม.1 ของน้องเก่ง">${val('note')}</textarea>
      ${c.noteChips.length ? `<div class="pm-chips">${c.noteChips.map(x => `<button type="button" class="pm-chip" data-chip="${esc(x)}">+ ${esc(x)}</button>`).join('')}</div>` : ''}`, c.noteChips.length ? 'แตะปุ่มด้านบนเพื่อเติมข้อความได้เลย' : '')}
    <label class="pm-consent"><input type="checkbox" name="consent" ${state.values.consent ? 'checked' : ''}><span>ยินยอมให้สถาบันเก็บข้อมูลนี้เพื่อใช้ตรวจสอบการชำระเงินเท่านั้น</span></label>
    <em class="pm-err pm-err-consent"></em>`;

  const head = (n, t, sub) => `<div class="pm-sec-h"><span class="pm-num">${n}</span><div><h3>${t}</h3>${sub ? `<p>${sub}</p>` : ''}</div></div>`;

  // 2 ขั้นตอน: 1) โอนเงิน  2) กรอกข้อมูล + แนบสลิป แล้วส่ง (หน้าเดียวจบ)
  function formHtml(c) {
    const steps = ['โอนเงิน', 'แจ้งชำระ & แนบสลิป'];
    const bar = `<ol class="pm-steps pm-steps-2">${steps.map((t, i) => `<li class="${state.step === i + 1 ? 'on' : ''} ${state.step > i + 1 ? 'done' : ''}"><span>${state.step > i + 1 ? '<i class="fa-solid fa-check"></i>' : i + 1}</span>${t}</li>`).join('')}</ol>`;
    const ic = n => `<i class="fa-solid ${n}"></i>`;
    const body = state.step === 1
      ? `<div class="pm-card pm-step1">${bankCard(c)}<button type="button" class="pm-next pm-big pm-pay-cta" data-next><i class="fa-solid fa-file-invoice-dollar"></i> แจ้งชำระค่าเรียน <i class="fa-solid fa-arrow-right pm-cta-arrow"></i></button></div>`
      : `<form class="pm-card pm-form" novalidate>
          ${head(ic('fa-user-graduate'), 'ข้อมูลนักเรียน', 'กรอกให้ครบเพื่อให้เจ้าหน้าที่ตรวจสอบได้เร็ว') + secStudent(c)}
          ${head(ic('fa-receipt'), 'รายละเอียดการชำระ') + secPay(c)}
          ${head(ic('fa-image'), 'แนบสลิปและหมายเหตุ') + secSlip(c)}
          <div class="pm-send-err" hidden></div>
          <div class="pm-nav-btns"><button type="button" class="pm-back" data-back ${state.sending ? 'disabled' : ''}><i class="fa-solid fa-arrow-left"></i> ย้อนกลับ</button>
          <button type="submit" class="pm-submit" ${state.sending ? 'disabled' : ''}>${state.sending ? '<i class="fa-solid fa-spinner fa-spin"></i> กำลังส่ง...' : '<i class="fa-solid fa-paper-plane"></i> ส่งแจ้งชำระเงิน'}</button></div>
        </form>`;
    return `<div class="pm-v2">${bar}${body}</div>`;
  }

  function doneHtml(c, ref) {
    const v = state.values;
    return `
      <div class="pm-card pm-done">
        <div class="pm-done-ic"><i class="fa-solid fa-circle-check"></i></div>
        <h2>ส่งแจ้งชำระเงินเรียบร้อย</h2>
        <p class="pm-ref">เลขอ้างอิง <b>${esc(ref)}</b></p>
        <p class="pm-ref-tip">แคปหน้าจอนี้เก็บไว้ได้เลยครับ</p>
        <ul class="pm-sum">
          <li><span>นักเรียน</span><b>${esc(v.studentName)}${v.nickname ? ` (${esc(v.nickname)})` : ''}</b></li>
          ${v.course ? `<li><span>${v.courseType === 'bundle' ? 'แพ็คคอร์ส' : 'คอร์ส'}</span><b>${esc(v.course)}</b></li>` : ''}
          ${v.installment ? `<li><span>งวด</span><b>${esc(v.installment)}</b></li>` : ''}
          ${v.amount ? `<li><span>ยอดเงิน</span><b>${esc(v.amount)} บาท</b></li>` : ''}
        </ul>
        <p class="pm-done-txt">${esc(c.doneText)}</p>
        <div class="pm-done-btns"><a class="pm-line" href="${LINE_URL}" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-line"></i> ทัก LINE สถาบัน</a>
        <button type="button" class="pm-back" data-again>แจ้งชำระอีกรายการ</button></div>
      </div>`;
  }

  const closedHtml = () => `
    <div class="pm-card pm-done">
      <div class="pm-done-ic" style="color:#f59e0b"><i class="fa-solid fa-circle-pause"></i></div>
      <h2>ปิดรับแจ้งชำระผ่านเว็บชั่วคราว</h2>
      <p class="pm-done-txt">ส่งสลิปแจ้งชำระทาง LINE สถาบันได้เลยครับ</p>
      <div class="pm-done-btns"><a class="pm-line" href="${LINE_URL}" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-line"></i> ทัก LINE สถาบัน</a></div>
    </div>`;

  /* ---------- อ่าน/ตรวจค่า ---------- */
  function collect(root) {
    root.querySelectorAll('[name]').forEach(el => {
      const k = el.name;
      if (k === 'slip' || /Other$/.test(k)) return;
      if (el.type === 'checkbox') { state.values[k] = el.checked; return; }
      if (el.tagName === 'SELECT') {
        state.values[k] = el.value === OTHER ? ((root.querySelector(`[name="${k}Other"]`).value || '').trim() || OTHER) : el.value;
        return;
      }
      state.values[k] = el.value.trim();
    });
  }
  const FORM_KEYS = ['studentName', 'nickname', 'grade', 'school', 'phone', 'course', 'installment', 'amount', 'paidDate', 'paidTime', 'slip', 'note'];
  function validate(c, root, keys) {
    let ok = true;
    root.querySelectorAll('.pm-field').forEach(f => { f.classList.remove('bad'); f.querySelector('.pm-err').textContent = ''; });
    keys.forEach(k => {
      const f = root.querySelector(`.pm-field[data-f="${k}"]`);
      if (!f) return;
      const v = k === 'slip' ? state.slip : state.values[k];
      let msg = '';
      if (k === 'course' && !courseType(c) && c.required.course !== false) msg = 'กรุณาเลือกคอร์สเรียนปกติ หรือ แพ็คคอร์ส';
      else if (v === OTHER) msg = 'กรุณาพิมพ์ในช่อง "อื่น ๆ"';
      else if (c.required[k] !== false && !v) msg = 'กรุณากรอกช่องนี้';
      else if (k === 'phone' && v && String(v).replace(/\D/g, '').length < 9) msg = 'เบอร์โทรไม่ถูกต้อง';
      else if (k === 'amount' && v && !(Number(String(v).replace(/[, ]/g, '')) > 0)) msg = 'กรุณากรอกเป็นตัวเลข';
      if (msg) { ok = false; f.classList.add('bad'); f.querySelector('.pm-err').textContent = msg; }
    });
    const cEl = root.querySelector('.pm-err-consent');
    if (cEl) { cEl.textContent = ''; if (keys.includes('note') && !state.values.consent) { ok = false; cEl.textContent = 'กรุณาติ๊กยินยอมก่อนส่ง'; } }
    if (!ok) { const bad = root.querySelector('.pm-field.bad, .pm-err-consent:not(:empty)'); if (bad) bad.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    return ok;
  }

  // ย่อรูปสลิปให้ด้านยาวไม่เกิน 1600px แล้วแปลงเป็น JPEG (~200-400KB)
  function shrink(file) {
    return new Promise((res, rej) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, 1600 / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        res(cv.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('ไม่ใช่ไฟล์รูป')); };
      img.src = url;
    });
  }
  const dataUrlToBlob = d => { const [h, b] = d.split(','); const bin = atob(b); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: (h.match(/:(.*?);/) || [])[1] || 'image/jpeg' }); };
  async function sha256(blob) {
    try { const h = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()); return Array.from(new Uint8Array(h), b => b.toString(16).padStart(2, '0')).join(''); } catch (e) { return ''; }
  }

  async function send(c) {
    state.sending = true; render();
    try {
      if (!db() || typeof window.supabaseRpc !== 'function') throw new Error('NO_DB');
      const blob = dataUrlToBlob(state.slip);
      // สลิปเดิม (อัปโหลดแล้วแต่ส่งไม่ผ่าน) ใช้ซ้ำ ไม่อัปโหลดใหม่
      if (!state.slipRef) state.slipRef = await db().uploadPaymentSlip(blob);
      const v = state.values;
      const payload = {
        studentName: v.studentName, nickname: v.nickname, grade: v.grade, school: v.school, phone: v.phone,
        course: courseValue(), installment: v.installment, amount: v.amount, paidDate: v.paidDate, paidTime: v.paidTime, note: v.note,
        slip: state.slipRef, slipHash: await sha256(blob)
      };
      const r = await window.supabaseRpc('submit_payment', { p: payload });
      if (!r || !r.id) throw new Error('NO_ID');
      state.done = r.id;
      state.sending = false;
      render();
      document.getElementById('paymentRoot').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      console.warn('[payment] send failed', err);
      state.sending = false; render();
      const box = document.querySelector('#paymentRoot .pm-send-err');
      const msg = /TOO_MANY/.test(err.message) ? 'วันนี้ส่งแจ้งชำระจากเบอร์นี้หลายครั้งแล้ว กรุณาทัก LINE สถาบันแทนครับ'
        : 'ส่งไม่สำเร็จ กรุณาลองกดส่งอีกครั้ง หากยังไม่ได้ ส่งสลิปทาง LINE สถาบันได้เลยครับ';
      if (box) { box.hidden = false; box.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> ${msg} <a href="${LINE_URL}" target="_blank" rel="noopener noreferrer">ทัก LINE</a>`; box.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    }
  }

  /* ---------- วาด ---------- */
  let root = null;
  let lastSig = '';
  const sig = c => JSON.stringify([c, groupsFor('course', c), groupsFor('bundle', c)]);
  function render() {
    root = document.getElementById('paymentRoot');
    if (!root) return;
    const c = cfg();
    lastSig = sig(c);
    const desc = document.getElementById('pmDesc');
    if (desc) desc.textContent = c.desc;
    root.className = 'pm-root pm-d2';
    root.innerHTML = !c.enabled ? closedHtml() : (state.done ? doneHtml(c, state.done) : formHtml(c));
  }

  // แก้ช่องที่ขึ้นแดงแล้ว → เอาข้อความเตือนออกทันที
  function clearErr(el) {
    const f = el.closest('.pm-field.bad');
    if (f) { f.classList.remove('bad'); f.querySelector('.pm-err').textContent = ''; }
    if (el.name === 'consent' && el.checked) { const c = root.querySelector('.pm-err-consent'); if (c) c.textContent = ''; }
  }
  document.addEventListener('input', e => { if (root && root.contains(e.target)) clearErr(e.target); });

  document.addEventListener('change', async e => {
    if (!root || !root.contains(e.target)) return;
    const el = e.target;
    clearErr(el);
    if (el.tagName === 'SELECT') {
      const o = root.querySelector(`[name="${el.name}Other"]`);
      if (o) { o.hidden = el.value !== OTHER; if (!o.hidden) o.focus(); }
    }
    // เปลี่ยนชั้น (อยู่หน้าเดียวกับช่องคอร์ส) → วาดเฉพาะช่องคอร์สใหม่ ให้หมวดของชั้นนั้นขึ้นก่อน
    if ((el.name === 'grade' && el.value !== OTHER) || el.name === 'gradeOther') {
      const f = root.querySelector('.pm-field[data-f="course"]');
      if (f && root.querySelector('select[name="course"]')) {
        collect(root);
        const c = cfg(); const tmp = document.createElement('div');
        tmp.innerHTML = field(c, 'course', 'คอร์สที่ชำระ', coursePicker(c));
        f.replaceWith(tmp.firstElementChild);
      }
    }
    if (el.name === 'slip' && el.files && el.files[0]) {
      collect(root);
      try { state.slip = await shrink(el.files[0]); state.slipName = el.files[0].name; state.slipRef = null; }
      catch (err) { alert('ไฟล์นี้ไม่ใช่รูปภาพ กรุณาเลือกรูปสลิปใหม่'); return; }
      render();
    }
  });

  document.addEventListener('click', e => {
    if (!root || !root.contains(e.target)) return;
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      const done = () => { copy.innerHTML = '<i class="fa-solid fa-check"></i> คัดลอกแล้ว'; copy.classList.add('ok'); setTimeout(() => { copy.innerHTML = '<i class="fa-regular fa-copy"></i> คัดลอก'; copy.classList.remove('ok'); }, 1800); };
      if (navigator.clipboard) navigator.clipboard.writeText(copy.dataset.copy).then(done, () => prompt('คัดลอกเลขบัญชี', copy.dataset.copy)); else prompt('คัดลอกเลขบัญชี', copy.dataset.copy);
      return;
    }
    const ct = e.target.closest('[data-ctype]');
    if (ct) {
      collect(root);
      const v = state.values;
      if (v.courseType !== ct.dataset.ctype) { v.courseType = ct.dataset.ctype; if (!flat(groupsFor(v.courseType, cfg())).includes(v.course)) v.course = ''; }
      render();
      const sel = root.querySelector('select[name="course"]');
      if (sel) sel.focus();
      return;
    }
    const chip = e.target.closest('[data-chip]');
    if (chip) {
      const ta = root.querySelector('textarea[name="note"]');
      ta.value = (ta.value.trim() ? ta.value.trim() + ' · ' : '') + chip.dataset.chip; ta.focus();
      return;
    }
    if (e.target.closest('[data-clear-slip]')) { collect(root); state.slip = null; state.slipName = ''; state.slipRef = null; render(); return; }
    if (e.target.closest('[data-again]')) { state.done = null; state.slip = null; state.slipRef = null; state.values = {}; state.step = 1; render(); root.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (e.target.closest('[data-next]')) {
      collect(root);
      state.step = 2; render(); root.scrollIntoView({ behavior: 'smooth', block: 'start' }); return;
    }
    if (e.target.closest('[data-back]')) { collect(root); state.step = Math.max(1, state.step - 1); render(); }
  });

  document.addEventListener('submit', e => {
    if (!root || !root.contains(e.target)) return;
    e.preventDefault();
    if (state.sending) return;
    collect(root);
    const c = cfg();
    if (!validate(c, root, FORM_KEYS)) return;
    send(c);
  });

  // ข้อมูลจากหลังบ้านโหลดเสร็จ → วาดใหม่เฉพาะเมื่อมีอะไรเปลี่ยน (เก็บค่าที่กรอกไว้ ไม่ขัดจังหวะตอนกำลังพิมพ์)
  document.addEventListener('newgen:synced', () => {
    if (!root || state.done || state.sending || sig(cfg()) === lastSig) return;
    collect(root); render();
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render); else render();
})();
