/*
 * Edit mode for the landing page. Loaded only when the page is opened with ?edit
 * (https://guelen.github.io/shahaf-ostfeld-parenting/?edit).
 *
 * Click any text, type, then "שמירה ופרסום". The changed texts are written into a
 * fresh copy of the page source and sent to the Apps Script, which checks the edit
 * password, backs up the current page to Google Drive and saves it to GitHub (GitHub Pages).
 */
(() => {
  const ENDPOINT = document.getElementById('signup').dataset.endpoint;
  const SEL = 'h1,h2,h3,p,li,dt,dd,summary,figcaption,label,.btn,.video';

  // The same list, in the same order, for the live page and for a freshly parsed copy of the source.
  function editables(root) {
    const all = [...root.querySelectorAll(SEL)].filter(el =>
      el.closest('.hero, main, footer') && !el.closest('.shout, [aria-hidden="true"], #edit-bar') && !el.querySelector('input, select, textarea'));
    return all.filter(el => !all.some(o => o !== el && o.contains(el)));
  }

  const els = editables(document.body);
  let original = els.map(el => clean(el));

  // ---------- look ----------
  const css = document.createElement('style');
  css.textContent = `
    [data-ed]{outline:1px dashed rgba(94,122,108,.45);outline-offset:3px;border-radius:3px;cursor:text}
    [data-ed]:hover{outline-color:#5E7A6C;background:rgba(242,193,78,.12)}
    [data-ed]:focus{outline:2px solid #E5A92A;background:rgba(242,193,78,.14)}
    [data-ed].changed{outline-color:#E5A92A;outline-style:solid}
    #edit-bar{position:fixed;inset:auto 0 0 0;z-index:9999;background:#1D2740;color:#fff;font-family:inherit;
      display:flex;flex-wrap:wrap;gap:.6rem 1rem;align-items:center;justify-content:center;padding:.75rem 1rem;box-shadow:0 -4px 18px rgba(0,0,0,.2)}
    #edit-bar b{color:#F2C14E}
    #edit-bar input{font:inherit;padding:.4rem .7rem;border-radius:8px;border:0;width:11rem}
    #edit-bar button{font:inherit;font-weight:700;padding:.45rem 1.2rem;border-radius:999px;border:0;cursor:pointer;background:#F2C14E;color:#1D2740}
    #edit-bar button[disabled]{opacity:.5;cursor:default}
    #edit-bar a{color:#C9D0E2}
    #edit-status{min-width:12rem}
    body{padding-bottom:5rem}`;
  document.head.appendChild(css);

  // ---------- make texts editable ----------
  els.forEach((el, i) => {
    el.contentEditable = 'true';
    el.dataset.ed = i;
    el.addEventListener('input', () => {
      el.classList.toggle('changed', clean(el) !== original[els.indexOf(el)]);
      updateCount();
    });
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.closest && e.target.closest('[data-ed]')) e.preventDefault(); // one line per text
  });
  document.addEventListener('paste', e => {
    if (!e.target.closest || !e.target.closest('[data-ed]')) return;
    e.preventDefault();                                   // paste as plain text, no outside formatting
    document.execCommand('insertText', false, (e.clipboardData.getData('text/plain') || '').replace(/\s+/g, ' '));
  });
  // Links, buttons and FAQ headers should not navigate / submit / fold while editing.
  document.addEventListener('click', e => {
    if (e.target.closest && e.target.closest('a, button, summary') && !e.target.closest('#edit-bar')) e.preventDefault();
  }, true);
  document.getElementById('signup').addEventListener('submit', e => e.preventDefault(), true);
  document.querySelectorAll('details').forEach(d => d.open = true);         // show FAQ answers
  const thanks = document.getElementById('thanks'); if (thanks) thanks.style.display = 'block'; // show the thank-you text too

  // ---------- toolbar ----------
  const bar = document.createElement('div');
  bar.id = 'edit-bar';
  bar.setAttribute('dir', 'rtl');
  bar.innerHTML = `
    <span><b>מצב עריכה</b>: לוחצים על טקסט ומשנים.</span>
    <span id="edit-count">אין שינויים</span>
    <input id="edit-key" type="password" placeholder="סיסמת עריכה" autocomplete="current-password">
    <button id="edit-save" type="button" disabled>שמירה ופרסום</button>
    <span id="edit-status" role="status"></span>
    <a href="./">יציאה</a>`;
  document.body.appendChild(bar);
  const keyInput = bar.querySelector('#edit-key');
  const saveBtn = bar.querySelector('#edit-save');
  const status = bar.querySelector('#edit-status');
  keyInput.value = sessionStorage.getItem('editKey') || '';

  // The text as it should be saved: no edit-mode attributes, and none of the colours/sizes the browser
  // carries over when text is pasted or typed over styled text (<font>, <span style>), no runs of spaces.
  function clean(el) {
    const c = el.cloneNode(true);
    c.querySelectorAll('font, span[style]').forEach(n => n.replaceWith(...n.childNodes));
    c.querySelectorAll('[contenteditable], [data-ed]').forEach(n => { n.removeAttribute('contenteditable'); n.removeAttribute('data-ed'); });
    return c.innerHTML.replace(/<br\s*\/?>$/i, '').replace(/(?:&nbsp;| |\s){2,}/g, ' ').trim();
  }
  function changedIdx() {
    return els.map((el, i) => clean(el) !== original[i] ? i : -1).filter(i => i >= 0);
  }
  function updateCount() {
    const n = changedIdx().length;
    bar.querySelector('#edit-count').textContent = n ? (n === 1 ? 'טקסט אחד שונה' : n + ' טקסטים שונו') : 'אין שינויים';
    saveBtn.disabled = !n;
  }
  window.addEventListener('beforeunload', e => { if (changedIdx().length) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- save + publish ----------
  saveBtn.addEventListener('click', async () => {
    const key = keyInput.value.trim();
    if (!key) { status.textContent = 'צריך להקליד את סיסמת העריכה'; keyInput.focus(); return; }
    const idx = changedIdx();
    saveBtn.disabled = true;
    status.textContent = 'שומר ומפרסם…';
    try {
      // Start from the current saved source (read fresh from GitHub by the script, never a cached copy),
      // not from the edited page, which has edit-mode extras.
      const srcRes = await (await fetch(ENDPOINT + '?action=source&t=' + Date.now())).json();
      if (!srcRes.ok) throw new Error('לא הצלחתי לקרוא את הדף: ' + srcRes.error);
      const doc = new DOMParser().parseFromString(srcRes.html, 'text/html');
      // Netlify adds a comment and a script when serving; they must not be saved into the file.
      doc.querySelectorAll('script[src^="/.netlify/"]').forEach(s => s.remove());
      const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
      const drop = [];
      while (walker.nextNode()) if (/hosted on Netlify/i.test(walker.currentNode.data)) drop.push(walker.currentNode);
      drop.forEach(c => c.remove());
      // Netlify rewrites privacy.html links to /privacy; put them back.
      doc.querySelectorAll('a[href="/privacy"]').forEach(a => a.setAttribute('href', 'privacy.html'));

      const targets = editables(doc.body);
      if (targets.length !== els.length) throw new Error('הדף השתנה בינתיים. כדאי לרענן ולנסות שוב.');
      // A text emptied in edit mode is removed completely, so no empty bullet or gap stays behind.
      idx.forEach(i => {
        const h = clean(els[i]);
        if (h.replace(/&nbsp;|<br\s*\/?>/g, '').trim()) targets[i].innerHTML = h; else targets[i].remove();
      });
      const html = '<!doctype html>\n' + doc.documentElement.outerHTML + '\n';

      let out;
      try {
        const res = await fetch(ENDPOINT, { method: 'POST', body: new URLSearchParams({ action: 'publish', key, html }) });
        out = await res.json();
      } catch (netErr) {
        // No readable answer: the connection dropped or the browser blocked it. The save may still have gone through.
        throw new Error('לא התקבלה תשובה מהשרת. ייתכן שהשמירה בכל זאת עברה: חכו דקה, רעננו את הדף ובדקו לפני שמנסים שוב.');
      }
      if (!out.ok) {
        const msg = {
          'wrong password': 'הסיסמה לא נכונה',
          'busy': 'שמירה אחרת עדיין מתבצעת. נסו שוב בעוד דקה.',
          'old address': 'זו כתובת ישנה של הדף. ערכו כאן: guelen.github.io/shahaf-ostfeld-parenting/?edit',
        }[out.error];
        throw new Error(msg || 'לא פורסם: ' + out.error);
      }
      sessionStorage.setItem('editKey', key);
      // Mirror the removals here too, so a second save in this visit lines up with the new page.
      for (let i = els.length - 1; i >= 0; i--) {
        if (!clean(els[i]).replace(/&nbsp;|<br\s*\/?>/g, '').trim()) { els[i].remove(); els.splice(i, 1); }
      }
      original = els.map(el => clean(el));
      els.forEach(el => el.classList.remove('changed'));
      updateCount();
      status.textContent = 'פורסם ✓ האתר יתעדכן תוך דקה או שתיים. גיבוי של הגרסה הקודמת נשמר בדרייב.';
    } catch (err) {
      status.textContent = err instanceof TypeError   // e.g. "Failed to fetch" while reading the page
        ? 'אין חיבור לשרת כרגע. כדאי לבדוק את האינטרנט, לכבות חוסם פרסומות לדף הזה ולנסות שוב. הטקסטים שלך עדיין כאן.'
        : (err.message || 'משהו השתבש. הטקסטים שלך עדיין כאן, אפשר לנסות שוב.');
      saveBtn.disabled = false;
    }
  });
})();
